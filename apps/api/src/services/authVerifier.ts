/**
 * Authentication boundary. The rest of the API depends only on this
 * interface, which lets tests inject a deterministic verifier — production
 * always uses the Firebase Admin-backed implementation (real tokens, real
 * revocation checks). There is deliberately NO development bypass that
 * accepts forged identities: an unconfigured deployment fails closed (503).
 */
export interface VerifiedIdentity {
  firebaseUid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  profileImageUrl: string | null;
  preferredLanguage: string | null;
}

export type AuthProviderKind = 'firebase' | 'firebase-emulator' | 'unconfigured';

export type AuthFailureKind = 'expired' | 'invalid' | 'revoked' | 'disabled' | 'unavailable';

export class AuthTokenError extends Error {
  readonly kind: AuthFailureKind;
  constructor(kind: AuthFailureKind, message: string) {
    super(message);
    this.name = 'AuthTokenError';
    this.kind = kind;
  }
}

export interface AuthVerifier {
  readonly providerKind: AuthProviderKind;
  verifyIdToken(idToken: string): Promise<VerifiedIdentity>;
}

export class UnconfiguredAuthVerifier implements AuthVerifier {
  readonly providerKind = 'unconfigured' as const;
  async verifyIdToken(): Promise<never> {
    throw new AuthTokenError('unavailable', 'Identity provider is not configured on the server.');
  }
}
