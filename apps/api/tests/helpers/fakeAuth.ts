import {
  AuthTokenError,
  type AuthVerifier,
  type VerifiedIdentity,
} from '../../src/services/authVerifier.js';

export interface FakeTokenPayload {
  uid: string;
  email: string;
  verified?: boolean;
  name?: string;
  picture?: string | null;
  locale?: string | null;
  /** Test control: make the verifier reject as expired/revoked/disabled. */
  failure?: 'expired' | 'revoked' | 'disabled';
}

/**
 * Deterministic AuthVerifier test double. It implements the same contract
 * as the Firebase Admin verifier (including failure kinds) but performs no
 * cryptographic verification — it only parses tokens minted by `tokenFor`.
 * Tests using it prove middleware/service behaviour; they do NOT prove the
 * live Firebase provider (see docs/TESTING.md for the emulator/live split).
 */
export class FakeAuthVerifier implements AuthVerifier {
  readonly providerKind = 'firebase-emulator' as const;

  async verifyIdToken(idToken: string): Promise<VerifiedIdentity> {
    if (!idToken.startsWith('fake.')) {
      throw new AuthTokenError('invalid', 'Unknown test token format.');
    }
    let payload: FakeTokenPayload;
    try {
      const json = Buffer.from(idToken.slice('fake.'.length), 'base64url').toString('utf8');
      payload = JSON.parse(json) as FakeTokenPayload;
    } catch {
      throw new AuthTokenError('invalid', 'Malformed test token.');
    }
    if (payload.failure === 'expired') throw new AuthTokenError('expired', 'expired');
    if (payload.failure === 'revoked') throw new AuthTokenError('revoked', 'revoked');
    if (payload.failure === 'disabled') throw new AuthTokenError('disabled', 'disabled');
    if (!payload.uid || !payload.email) throw new AuthTokenError('invalid', 'Missing claims.');
    return {
      firebaseUid: payload.uid,
      email: payload.email.toLowerCase(),
      emailVerified: payload.verified ?? false,
      fullName: payload.name ?? payload.email.split('@')[0] ?? payload.email,
      profileImageUrl: payload.picture ?? null,
      preferredLanguage: payload.locale ?? null,
    };
  }
}

export function tokenFor(payload: FakeTokenPayload): string {
  return `fake.${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')}`;
}
