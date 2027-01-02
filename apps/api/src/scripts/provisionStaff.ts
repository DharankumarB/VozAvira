import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { MEMBERSHIP_ROLES } from '@vozavira/shared';
import { PrismaVozAviraRepository } from '../repositories/prismaRepository.js';

/**
 * Server-side staff provisioning CLI (break-glass / onboarding operations).
 * The same capability is available over the API to already-authorized
 * administrators (POST /hospitals/:id/memberships); this CLI exists for
 * operators who need to provision before any hospital-admin exists.
 *
 * Usage:
 *   CONFIRM_PROVISION=YES npm run provision:staff -- --email doctor@example.com --hospital-slug city-general --role DOCTOR
 */
function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (process.env.CONFIRM_PROVISION !== 'YES') {
    throw new Error('Refusing to run without CONFIRM_PROVISION=YES.');
  }
  const email = argValue('--email')?.toLowerCase();
  const hospitalSlug = argValue('--hospital-slug');
  const role = argValue('--role');
  if (
    !email ||
    !hospitalSlug ||
    !role ||
    !MEMBERSHIP_ROLES.includes(role as (typeof MEMBERSHIP_ROLES)[number])
  ) {
    throw new Error(
      'Required: --email <registered user email> --hospital-slug <slug> --role <DOCTOR|RECEPTIONIST|HOSPITAL_ADMIN>',
    );
  }

  const prisma = new PrismaClient();
  const repo = new PrismaVozAviraRepository(prisma);
  try {
    const hospital = await prisma.hospital.findUnique({ where: { slug: hospitalSlug } });
    if (!hospital) throw new Error(`No hospital with slug "${hospitalSlug}".`);
    const user = await repo.findUserByEmail(email);
    if (!user) {
      throw new Error(
        'No registered user with that email. The person must register first; provisioning never creates identities.',
      );
    }
    const membership = await repo.createMembership({
      userId: user.id,
      hospitalId: hospital.id,
      role: role as (typeof MEMBERSHIP_ROLES)[number],
    });
    await repo.createAuditEntry({
      actorUserId: null,
      hospitalId: hospital.id,
      action: 'hospital.membership.provision.cli',
      resourceType: 'hospital_membership',
      resourceId: membership.id,
      correlationId: `provision-${randomUUID()}`,
      outcome: 'SUCCESS',
    });
    console.log(
      `Provisioned ${role} membership ${membership.id} for ${user.email} in ${hospital.slug}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Provisioning failed.');
  process.exit(1);
});
