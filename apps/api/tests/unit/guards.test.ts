import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  requireAccountActive,
  requirePermission,
  requireVerifiedEmail,
} from '../../src/middleware/authenticate.js';
import type { UserProfileAggregate } from '../../src/repositories/types.js';
import type { AuthenticatedUser } from '../../src/middleware/authenticate.js';

function aggregateWith(overrides: {
  accountStatus?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  platformRoles?: Array<'PLATFORM_ADMIN'>;
  membershipRoles?: Array<'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN'>;
}): UserProfileAggregate {
  const now = new Date();
  return {
    user: {
      id: 'user-1',
      firebaseUid: 'uid-1',
      email: 'u@test.io',
      fullName: 'U',
      profileImageUrl: null,
      accountStatus: overrides.accountStatus ?? 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    },
    patientProfile: { userId: 'user-1', phone: null, preferredLanguage: 'en' },
    preferences: {
      userId: 'user-1',
      preferredLanguage: 'en',
      theme: 'SYSTEM',
      emailNotifications: true,
      inAppNotifications: true,
      updatedAt: now,
    },
    platformRoles: overrides.platformRoles ?? [],
    memberships: (overrides.membershipRoles ?? []).map((role, i) => ({
      id: `m-${i}`,
      userId: 'user-1',
      hospitalId: `h-${i}`,
      role,
      status: 'ACTIVE' as const,
      createdAt: now,
      updatedAt: now,
      hospital: {
        id: `h-${i}`,
        name: 'H',
        slug: `h-${i}`,
        contactEmail: 'h@test.io',
        contactPhone: null,
        address: null,
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE' as const,
        createdAt: now,
        updatedAt: now,
      },
    })),
    doctorProfiles: [],
  };
}

function actorWith(args: {
  accountStatus?: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  verified?: boolean;
  platformRoles?: Array<'PLATFORM_ADMIN'>;
  membershipRoles?: Array<'DOCTOR' | 'RECEPTIONIST' | 'HOSPITAL_ADMIN'>;
}): AuthenticatedUser {
  return {
    userId: 'user-1',
    identity: {
      firebaseUid: 'uid-1',
      email: 'u@test.io',
      emailVerified: args.verified ?? true,
      fullName: 'U',
      profileImageUrl: null,
      preferredLanguage: null,
    },
    aggregate: aggregateWith(args),
  };
}

function run(
  middleware: (req: Request, res: Response, next: (err?: unknown) => void) => void,
  actor: AuthenticatedUser | undefined,
) {
  const req = { authUser: actor } as unknown as Request;
  const next = vi.fn();
  middleware(req, {} as Response, next);
  return next;
}

function errorOf(next: ReturnType<typeof vi.fn>): { status: number; code: string } | null {
  const arg = next.mock.calls[0]?.[0] as { status?: number; code?: string } | undefined;
  return arg ? { status: arg.status ?? -1, code: arg.code ?? '' } : null;
}

describe('account-status guard', () => {
  it('allows ACTIVE accounts', () => {
    const next = run(requireAccountActive(), actorWith({}));
    expect(errorOf(next)).toBeNull();
  });

  it('rejects DISABLED accounts with ACCOUNT_DISABLED even when suspended access is allowed', () => {
    const next = run(
      requireAccountActive({ allowSuspended: true }),
      actorWith({ accountStatus: 'DISABLED' }),
    );
    expect(errorOf(next)).toEqual({ status: 403, code: 'ACCOUNT_DISABLED' });
  });

  it('rejects SUSPENDED accounts for privileged surfaces but allows them when allowSuspended is set', () => {
    expect(errorOf(run(requireAccountActive(), actorWith({ accountStatus: 'SUSPENDED' })))).toEqual(
      {
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
      },
    );
    expect(
      errorOf(
        run(
          requireAccountActive({ allowSuspended: true }),
          actorWith({ accountStatus: 'SUSPENDED' }),
        ),
      ),
    ).toBeNull();
  });

  it('rejects unauthenticated requests', () => {
    expect(errorOf(run(requireAccountActive(), undefined))?.status).toBe(401);
  });
});

describe('email verification guard', () => {
  it('allows verified users and rejects unverified users with EMAIL_NOT_VERIFIED', () => {
    expect(errorOf(run(requireVerifiedEmail(), actorWith({ verified: true })))).toBeNull();
    expect(errorOf(run(requireVerifiedEmail(), actorWith({ verified: false })))).toEqual({
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
    });
  });
});

describe('permission guard (server-side, from current DB roles)', () => {
  it('denies a patient platform permissions', () => {
    expect(errorOf(run(requirePermission('platform.users.read'), actorWith({})))?.status).toBe(403);
  });

  it('allows a platform admin', () => {
    expect(
      errorOf(
        run(
          requirePermission('platform.users.read'),
          actorWith({ platformRoles: ['PLATFORM_ADMIN'] }),
        ),
      ),
    ).toBeNull();
  });

  it('allows a hospital admin own-hospital permissions but not platform ones', () => {
    const actor = actorWith({ membershipRoles: ['HOSPITAL_ADMIN'] });
    expect(errorOf(run(requirePermission('hospital.update.own'), actor))).toBeNull();
    expect(errorOf(run(requirePermission('platform.overview.read'), actor))?.status).toBe(403);
  });

  it('ignores revoked/suspended memberships when evaluating permissions', () => {
    const actor = actorWith({ membershipRoles: ['HOSPITAL_ADMIN'] });
    actor.aggregate.memberships[0]!.status = 'REVOKED';
    expect(errorOf(run(requirePermission('hospital.update.own'), actor))?.status).toBe(403);
  });
});
