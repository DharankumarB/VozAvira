import { bearerHasPermission, ERROR_CODES, type Permission } from '@vozavira/shared';
import type { NextFunction, Request, Response } from 'express';
import type { VozAviraRepository, UserProfileAggregate } from '../repositories/types.js';
import {
  AuthTokenError,
  type AuthVerifier,
  type VerifiedIdentity,
} from '../services/authVerifier.js';
import {
  AppError,
  forbidden,
  serviceUnavailable,
  tokenExpired,
  tokenInvalid,
  tokenRevoked,
  unauthorized,
} from '../utils/errors.js';
import { asyncHandler } from './asyncHandler.js';

export interface AuthenticatedUser {
  identity: VerifiedIdentity;
  userId: string;
  aggregate: UserProfileAggregate;
}

async function verifyBearerToken(
  req: Request,
  authVerifier: AuthVerifier,
): Promise<VerifiedIdentity> {
  const header = req.headers.authorization;
  if (!header || !/^Bearer\s+\S+$/i.test(header)) {
    throw unauthorized('A valid bearer token is required.');
  }
  const token = header.replace(/^Bearer\s+/i, '');
  try {
    return await authVerifier.verifyIdToken(token);
  } catch (error) {
    if (error instanceof AuthTokenError) {
      switch (error.kind) {
        case 'expired':
          throw tokenExpired();
        case 'revoked':
          throw tokenRevoked();
        case 'disabled':
          throw new AppError(403, ERROR_CODES.ACCOUNT_DISABLED, 'This account has been disabled.');
        case 'unavailable':
          throw serviceUnavailable('Authentication service is not configured.');
        default:
          throw tokenInvalid();
      }
    }
    throw tokenInvalid();
  }
}

/** Verifies the token only (no database user required yet) — used by POST /auth/sync. */
export function verifyIdentityToken(authVerifier: AuthVerifier) {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    req.verifiedIdentity = await verifyBearerToken(req, authVerifier);
    next();
  });
}

/**
 * Verifies the Firebase ID token, then resolves the internal user and their
 * CURRENT database roles/memberships. Authorization data always comes from
 * the database — never from token claims the client could influence beyond
 * identity, and never from request bodies/headers.
 */
export function authenticate(authVerifier: AuthVerifier, repo: VozAviraRepository) {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    const identity = await verifyBearerToken(req, authVerifier);
    req.verifiedIdentity = identity;

    const user = await repo.findUserByFirebaseUid(identity.firebaseUid);
    if (!user) {
      throw new AppError(
        401,
        ERROR_CODES.USER_NOT_SYNCED,
        'No VozAvira account exists for this identity yet. Complete sign-in provisioning first.',
      );
    }
    const aggregate = await repo.getUserAggregate(user.id);
    if (!aggregate) {
      throw new AppError(
        401,
        ERROR_CODES.USER_NOT_SYNCED,
        'Account record is incomplete. Please sign in again.',
      );
    }

    req.authUser = { identity, userId: user.id, aggregate };
    next();
  });
}

export function requireAuthUser(req: Request): AuthenticatedUser {
  if (!req.authUser) throw unauthorized();
  return req.authUser;
}

/**
 * Account-status gate. DISABLED accounts may only call GET /auth/me (so the
 * app can show the branded disabled page and sign out cleanly). SUSPENDED
 * accounts keep personal profile/preferences access but lose hospital and
 * platform capabilities (allowSuspended=true is used for profile routes).
 */
export function requireAccountActive(options: { allowSuspended?: boolean } = {}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const actor = req.authUser;
    if (!actor) return next(unauthorized());
    const status = actor.aggregate.user.accountStatus;
    if (status === 'DISABLED') {
      return next(
        new AppError(
          403,
          ERROR_CODES.ACCOUNT_DISABLED,
          'This account has been disabled. Contact support if you believe this is an error.',
        ),
      );
    }
    if (status === 'SUSPENDED' && !options.allowSuspended) {
      return next(
        new AppError(
          403,
          ERROR_CODES.ACCOUNT_SUSPENDED,
          'This account is suspended. Contact support for assistance.',
        ),
      );
    }
    next();
  };
}

/**
 * Email-verification gate for privileged surfaces. Unverified users may
 * still sync, view/update their own basic profile and preferences (needed to
 * receive and act on verification email), but cannot exercise any hospital
 * or platform capability.
 */
export function requireVerifiedEmail() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const actor = req.authUser;
    if (!actor) return next(unauthorized());
    if (!actor.identity.emailVerified) {
      return next(
        new AppError(
          403,
          ERROR_CODES.EMAIL_NOT_VERIFIED,
          'Verify your email address to access this area.',
        ),
      );
    }
    next();
  };
}

/** Passes when the caller holds ANY of the listed permissions in CURRENT database roles. */
export function requireAnyPermission(permissions: readonly Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const actor = req.authUser;
    if (!actor) return next(unauthorized());
    const bearer = {
      platformRoles: actor.aggregate.platformRoles,
      membershipRoles: actor.aggregate.memberships
        .filter((m) => m.status === 'ACTIVE')
        .map((m) => m.role),
    };
    if (!permissions.some((permission) => bearerHasPermission(bearer, permission))) {
      return next(forbidden());
    }
    next();
  };
}

/** Least-privilege permission check against CURRENT database roles. */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const actor = req.authUser;
    if (!actor) return next(unauthorized());
    const bearer = {
      platformRoles: actor.aggregate.platformRoles,
      membershipRoles: actor.aggregate.memberships
        .filter((m) => m.status === 'ACTIVE')
        .map((m) => m.role),
    };
    if (!bearerHasPermission(bearer, permission)) {
      return next(forbidden());
    }
    next();
  };
}

export function isPlatformAdmin(req: Request): boolean {
  return req.authUser?.aggregate.platformRoles.includes('PLATFORM_ADMIN') ?? false;
}
