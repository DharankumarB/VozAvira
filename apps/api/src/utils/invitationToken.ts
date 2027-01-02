import { createHash, randomBytes } from 'node:crypto';

/**
 * Staff invitation tokens (Phase 2.2).
 *
 * The raw token is 32 bytes (256 bits) from the CSPRNG, base64url-encoded
 * (43 chars, URL-safe). Only its SHA-256 digest is ever persisted; the raw
 * token exists in memory inside the creating/rotating request and travels
 * to the invitee exclusively in the `/staff/invitation#token=…` fragment.
 * With 256 bits of entropy a SHA-256 digest is not a credential oracle:
 * preimage search is infeasible, so digest-only storage is sufficient and
 * avoids any encryption-key management surface.
 */
export function generateInvitationToken(): { rawToken: string; tokenDigest: Buffer } {
  const rawToken = randomBytes(32).toString('base64url');
  return { rawToken, tokenDigest: digestInvitationToken(rawToken) };
}

export function digestInvitationToken(rawToken: string): Buffer {
  return createHash('sha256').update(rawToken, 'utf8').digest();
}

/** Stable uniqueness value for the "one pending invitation per hospital+email+role" invariant. */
export function pendingKeyFor(hospitalId: string, normalizedEmail: string, role: string): string {
  return `${hospitalId}|${normalizedEmail}|${role}`;
}
