import type { UpdateDoctorProfileInput } from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import { toDoctorProfile } from './serializers.js';
import { writeAudit } from './audit.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

export class DoctorService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  /**
   * Returns the caller's doctor profile for one hospital. Membership has
   * already been validated by middleware; a missing profile row (legacy
   * membership provisioned before profiles existed) is healed with an
   * UNVERIFIED stub — a doctor can never self-verify (schema excludes the
   * verificationStatus field entirely).
   */
  async getOwnProfile(actor: AuthenticatedUser, hospitalId: string) {
    const existing = await this.repo.findDoctorProfile(actor.userId, hospitalId);
    if (existing) return toDoctorProfile(existing);
    const created = await this.repo.createDoctorProfile({
      userId: actor.userId,
      hospitalId,
      displayName: actor.aggregate.user.fullName,
    });
    return toDoctorProfile(created);
  }

  async updateOwnProfile(
    actor: AuthenticatedUser,
    hospitalId: string,
    input: UpdateDoctorProfileInput,
    correlationId: string,
  ) {
    await this.getOwnProfile(actor, hospitalId); // ensure row exists
    const updated = await this.repo.updateDoctorProfile(actor.userId, hospitalId, {
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.specialization !== undefined ? { specialization: input.specialization } : {}),
      ...(input.registrationReference !== undefined
        ? { registrationReference: input.registrationReference }
        : {}),
    });
    await writeAudit(this.repo, this.logger, {
      actorUserId: actor.userId,
      hospitalId,
      action: 'doctor.profile.update',
      resourceType: 'doctor_profile',
      resourceId: updated.id,
      correlationId,
      outcome: 'SUCCESS',
    });
    return toDoctorProfile(updated);
  }
}
