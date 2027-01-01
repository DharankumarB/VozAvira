import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaVozAviraRepository } from '../repositories/prismaRepository.js';

/**
 * One-time (and idempotent) platform-admin bootstrap — the ONLY supported way
 * to create the first PLATFORM_ADMIN. Run server-side by an operator who
 * already controls the deployment secrets:
 *
 *   1. The person registers in the app (patient) and verifies email.
 *   2. CONFIRM_BOOTSTRAP=YES BOOTSTRAP_ADMIN_FIREBASE_UID=<uid> npm run bootstrap:admin
 *
 * The Firebase UID is discoverable in the Firebase console / Auth emulator.
 * No endpoint exposes this capability; there is no HTTP role-promotion path.
 */
async function main(): Promise<void> {
  if (process.env.CONFIRM_BOOTSTRAP !== 'YES') {
    throw new Error(
      'Refusing to run without CONFIRM_BOOTSTRAP=YES (guard against accidental execution).',
    );
  }
  const firebaseUid = process.env.BOOTSTRAP_ADMIN_FIREBASE_UID;
  if (!firebaseUid) {
    throw new Error(
      'BOOTSTRAP_ADMIN_FIREBASE_UID is required. The operator must supply the Firebase UID of an already-registered user.',
    );
  }

  const prisma = new PrismaClient();
  const repo = new PrismaVozAviraRepository(prisma);
  try {
    const user = await repo.findUserByFirebaseUid(firebaseUid);
    if (!user) {
      throw new Error(
        'No VozAvira user exists for that Firebase UID yet. Ask the operator to register and sign in once (creates the patient identity), then re-run bootstrap.',
      );
    }
    await repo.grantPlatformRole(user.id, 'PLATFORM_ADMIN', null);
    await repo.createAuditEntry({
      actorUserId: null,
      hospitalId: null,
      action: 'platform.admin.bootstrap',
      resourceType: 'user',
      resourceId: user.id,
      correlationId: `bootstrap-${randomUUID()}`,
      outcome: 'SUCCESS',
    });
    // Deliberately prints no secrets — only the outcome.
    console.log(
      `PLATFORM_ADMIN granted to user ${user.id} (${user.email}). Idempotent: safe to re-run.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Bootstrap failed.');
  process.exit(1);
});
