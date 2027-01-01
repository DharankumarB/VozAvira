import type { UpdatePreferencesInput, UpdateProfileInput } from '@vozavira/shared';
import type { VozAviraRepository } from '../repositories/types.js';
import { toAuthProfile, toPreferences } from './serializers.js';
import { writeAudit } from './audit.js';
import { notFound } from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';
import type { AuthenticatedUser } from '../middleware/authenticate.js';

export class ProfileService {
  constructor(
    private readonly repo: VozAviraRepository,
    private readonly logger: Logger,
  ) {}

  async getProfile(actor: AuthenticatedUser) {
    return toAuthProfile(actor.aggregate, actor.identity.emailVerified);
  }

  async updateProfile(actor: AuthenticatedUser, input: UpdateProfileInput, correlationId: string) {
    const aggregate = await this.repo.updateProfile(actor.userId, {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.preferredLanguage !== undefined
        ? { preferredLanguage: input.preferredLanguage }
        : {}),
      ...(input.profileImageUrl !== undefined ? { profileImageUrl: input.profileImageUrl } : {}),
    });
    await writeAudit(this.repo, this.logger, {
      actorUserId: actor.userId,
      hospitalId: null,
      action: 'profile.update',
      resourceType: 'user',
      resourceId: actor.userId,
      correlationId,
      outcome: 'SUCCESS',
    });
    // Reflect the update on the request-scoped aggregate.
    actor.aggregate = aggregate;
    return toAuthProfile(aggregate, actor.identity.emailVerified);
  }

  async getPreferences(actor: AuthenticatedUser) {
    return toPreferences(actor.aggregate.preferences);
  }

  async updatePreferences(
    actor: AuthenticatedUser,
    input: UpdatePreferencesInput,
    correlationId: string,
  ) {
    const updated = await this.repo.updatePreferences(actor.userId, {
      ...(input.preferredLanguage !== undefined
        ? { preferredLanguage: input.preferredLanguage }
        : {}),
      ...(input.theme !== undefined ? { theme: input.theme } : {}),
      ...(input.emailNotifications !== undefined
        ? { emailNotifications: input.emailNotifications }
        : {}),
      ...(input.inAppNotifications !== undefined
        ? { inAppNotifications: input.inAppNotifications }
        : {}),
    });
    await writeAudit(this.repo, this.logger, {
      actorUserId: actor.userId,
      hospitalId: null,
      action: 'preferences.update',
      resourceType: 'user_preferences',
      resourceId: actor.userId,
      correlationId,
      outcome: 'SUCCESS',
    });
    return toPreferences(updated);
  }

  async requireAggregate(userId: string) {
    const aggregate = await this.repo.getUserAggregate(userId);
    if (!aggregate) throw notFound('User record was not found.');
    return aggregate;
  }
}
