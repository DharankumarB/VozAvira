import type { AuthProfile } from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import type { VerifiedIdentity } from './authVerifier.js';
import { toAuthProfile } from './serializers.js';
import { writeAudit } from './audit.js';
import { conflict, isUniqueViolation } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';

const LANGUAGE_RE = /^[a-z]{2}(-[A-Z]{2})?$/;

export class AuthService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  /**
   * Idempotent identity synchronization, called after Firebase verification.
   *
   * - First call: transactionally provisions a PATIENT-only identity
   *   (User + PatientProfile + UserPreferences). No role is ever read from
   *   the client, so self-promotion through this endpoint is impossible.
   * - Repeat/concurrent calls: the unique firebaseUid constraint (or the
   *   in-memory equivalent) collapses them onto the same record; the loser
   *   of a creation race re-reads the winner.
   * - Subsequent calls: mutable display fields are refreshed from the
   *   verified token claims only.
   */
  async syncIdentity(identity: VerifiedIdentity, correlationId: string): Promise<AuthProfile> {
    const existing = await this.repo.findUserByFirebaseUid(identity.firebaseUid);

    if (!existing) {
      try {
        const created = await this.repo.createPatientIdentity({
          firebaseUid: identity.firebaseUid,
          email: identity.email,
          fullName: identity.fullName,
          profileImageUrl: identity.profileImageUrl,
          preferredLanguage:
            identity.preferredLanguage && LANGUAGE_RE.test(identity.preferredLanguage)
              ? identity.preferredLanguage
              : 'en',
        });
        await writeAudit(this.repo, this.logger, {
          actorUserId: created.id,
          hospitalId: null,
          action: 'auth.sync.created',
          resourceType: 'user',
          resourceId: created.id,
          correlationId,
          outcome: 'SUCCESS',
        });
        const aggregate = await this.repo.getUserAggregate(created.id);
        if (!aggregate) throw conflict('Account provisioning did not complete. Please retry.');
        return toAuthProfile(aggregate, identity.emailVerified);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Concurrent first-sync won the race; fall through to the re-read.
        const raced = await this.repo.findUserByFirebaseUid(identity.firebaseUid);
        if (!raced) throw error;
        const aggregate = await this.repo.getUserAggregate(raced.id);
        if (!aggregate) throw conflict('Account provisioning did not complete. Please retry.');
        return toAuthProfile(aggregate, identity.emailVerified);
      }
    }

    const needsSync =
      existing.email !== identity.email ||
      existing.fullName !== identity.fullName ||
      existing.profileImageUrl !== identity.profileImageUrl;
    if (needsSync) {
      try {
        await this.repo.syncIdentityFields(existing.id, {
          email: identity.email,
          fullName: identity.fullName,
          profileImageUrl: identity.profileImageUrl,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict(
            'The email on this sign-in is already associated with another VozAvira account. Please contact support.',
          );
        }
        throw error;
      }
    }

    const aggregate = await this.repo.getUserAggregate(existing.id);
    if (!aggregate) throw conflict('Account record is incomplete. Please retry signing in.');
    return toAuthProfile(aggregate, identity.emailVerified);
  }

  async getProfileByUserId(userId: string, emailVerified: boolean): Promise<AuthProfile | null> {
    const aggregate = await this.repo.getUserAggregate(userId);
    return aggregate ? toAuthProfile(aggregate, emailVerified) : null;
  }
}
