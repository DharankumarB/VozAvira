/* eslint-disable @typescript-eslint/no-namespace -- Express global augmentation is the intended pattern here. */
import type { HospitalRecord, MembershipRecord } from './domain.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';
import type { VerifiedIdentity } from '../services/authVerifier.js';

declare global {
  namespace Express {
    interface Request {
      correlationId?: string;
      verifiedIdentity?: VerifiedIdentity;
      authUser?: AuthenticatedUser;
      validated?: { params: unknown; query: unknown; body: unknown };
      hospitalContext?: { hospital: HospitalRecord; membership: MembershipRecord | null };
    }
  }
}

export {};
