import { readFileSync } from 'node:fs';
import { cert, initializeApp, getApps, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { AppConfig } from './env.js';
import type { Logger } from '../utils/logger.js';
import {
  AuthTokenError,
  UnconfiguredAuthVerifier,
  type AuthVerifier,
  type VerifiedIdentity,
} from '../services/authVerifier.js';

/**
 * Builds the production Firebase Admin verifier.
 *
 * Server-only credentials (service-account path OR project/client-email/
 * private-key env vars) are read here and NEVER leave the process. When
 * FIREBASE_AUTH_EMULATOR_HOST is set the Admin SDK targets the local Auth
 * emulator; that mode is for development/testing only and is reported as a
 * distinct provider kind in system health so it can never be mistaken for
 * live verification.
 */
export function createFirebaseAuthVerifier(config: AppConfig, logger: Logger): AuthVerifier {
  const firebase = config.firebase;
  const isEmulator = Boolean(firebase.emulatorHost);

  if (isEmulator) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST = firebase.emulatorHost;
  }

  let app: App | null = null;
  try {
    if (getApps().length === 0) {
      if (firebase.serviceAccountPath) {
        const raw = readFileSync(firebase.serviceAccountPath, 'utf8');
        const serviceAccount = JSON.parse(raw) as {
          project_id?: string;
          client_email?: string;
          private_key?: string;
        };
        app = initializeApp({
          credential: cert({
            ...((serviceAccount.project_id ?? firebase.projectId)
              ? { projectId: serviceAccount.project_id ?? firebase.projectId }
              : {}),
            ...((serviceAccount.client_email ?? firebase.clientEmail)
              ? { clientEmail: serviceAccount.client_email ?? firebase.clientEmail }
              : {}),
            ...(serviceAccount.private_key ? { privateKey: serviceAccount.private_key } : {}),
          }),
        });
      } else if (firebase.projectId && firebase.clientEmail && firebase.privateKey) {
        app = initializeApp({
          credential: cert({
            projectId: firebase.projectId,
            clientEmail: firebase.clientEmail,
            privateKey: firebase.privateKey.replace(/\\n/g, '\n'),
          }),
        });
      } else if (isEmulator) {
        // The Auth emulator verifies tokens without signing credentials.
        app = initializeApp({ projectId: firebase.projectId ?? 'vozavira-emulator' });
      } else if (firebase.projectId) {
        // Application-default-credential environments (managed hosting).
        app = initializeApp({ projectId: firebase.projectId });
      }
    } else {
      app = getApps()[0] ?? null;
    }
  } catch (error) {
    logger.error({ err: error }, 'Failed to initialise Firebase Admin SDK; auth will fail closed');
    return new UnconfiguredAuthVerifier();
  }

  if (!app) {
    logger.warn(
      'Firebase Admin credentials are not configured; authentication will fail closed (503). See docs/AUTHENTICATION.md',
    );
    return new UnconfiguredAuthVerifier();
  }

  const auth = getAuth(app);
  return {
    providerKind: isEmulator ? 'firebase-emulator' : 'firebase',
    async verifyIdToken(idToken: string): Promise<VerifiedIdentity> {
      try {
        // checkRevoked=true so revoked sessions are rejected promptly.
        const decoded = await auth.verifyIdToken(idToken, true);
        const email = typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '';
        if (!email) {
          throw new AuthTokenError('invalid', 'Token does not contain an email claim.');
        }
        const locale = typeof decoded.locale === 'string' ? decoded.locale : null;
        return {
          firebaseUid: decoded.uid,
          email,
          emailVerified: decoded.email_verified === true,
          fullName:
            typeof decoded.name === 'string' && decoded.name.trim()
              ? decoded.name.trim()
              : (email.split('@')[0] ?? email),
          profileImageUrl: typeof decoded.picture === 'string' ? decoded.picture : null,
          preferredLanguage: locale && /^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ? locale : null,
        };
      } catch (error) {
        if (error instanceof AuthTokenError) throw error;
        const code = (error as { code?: string }).code ?? '';
        if (code === 'auth/id-token-expired')
          throw new AuthTokenError('expired', 'ID token expired.');
        if (code === 'auth/id-token-revoked')
          throw new AuthTokenError('revoked', 'ID token revoked.');
        if (code === 'auth/user-disabled')
          throw new AuthTokenError('disabled', 'Firebase user is disabled.');
        if (code === 'auth/argument-error' || code === 'auth/invalid-id-token') {
          throw new AuthTokenError('invalid', 'ID token is malformed.');
        }
        logger.warn({ code }, 'Firebase ID-token verification failed');
        throw new AuthTokenError('invalid', 'ID token verification failed.');
      }
    },
  };
}
