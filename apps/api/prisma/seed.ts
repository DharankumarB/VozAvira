import { PrismaClient } from '@prisma/client';
import { normalizeDepartmentName } from '@vozavira/shared';

/**
 * Synthetic DEVELOPMENT seed only.
 *
 * Guards (all must pass): NODE_ENV !== 'production' AND ALLOW_SEED=true.
 * Seeded users use obviously-synthetic Firebase UIDs (`seed-…`) that cannot
 * authenticate against a real Firebase project — they exist purely so local
 * database inspection shows realistic tenant structure. Never run against a
 * production database; CI/production deployments must not seed.
 */
async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed in production.');
  }
  if (process.env.ALLOW_SEED !== 'true') {
    throw new Error('Refusing to seed without ALLOW_SEED=true.');
  }

  const prisma = new PrismaClient();
  try {
    const hospitalA = await prisma.hospital.upsert({
      where: { slug: 'seed-city-general' },
      update: {},
      create: {
        name: 'Seed City General Hospital',
        slug: 'seed-city-general',
        contactEmail: 'contact@seed-city-general.example',
        contactPhone: '+91 90000 00000',
        address: '1 Synthetic Street, Chennai (seed data)',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        organizationType: 'GENERAL_HOSPITAL',
        onboardingSource: 'LEGACY_SEED',
      },
    });
    const hospitalB = await prisma.hospital.upsert({
      where: { slug: 'seed-river-specialty' },
      update: {},
      create: {
        name: 'Seed River Specialty Clinic',
        slug: 'seed-river-specialty',
        contactEmail: 'contact@seed-river-specialty.example',
        contactPhone: '+91 90000 00001',
        address: '2 Synthetic Avenue, Chennai (seed data)',
        timeZone: 'Asia/Kolkata',
        status: 'ACTIVE',
        organizationType: 'SPECIALTY_HOSPITAL',
        onboardingSource: 'LEGACY_SEED',
      },
    });

    const people = [
      {
        firebaseUid: 'seed-admin-a',
        email: 'seed-admin-a@example.com',
        fullName: 'Seed Hospital Admin A',
        hospitalId: hospitalA.id,
        role: 'HOSPITAL_ADMIN' as const,
      },
      {
        firebaseUid: 'seed-doctor-a',
        email: 'seed-doctor-a@example.com',
        fullName: 'Dr Seed A',
        hospitalId: hospitalA.id,
        role: 'DOCTOR' as const,
      },
      {
        firebaseUid: 'seed-receptionist-a',
        email: 'seed-receptionist-a@example.com',
        fullName: 'Seed Receptionist A',
        hospitalId: hospitalA.id,
        role: 'RECEPTIONIST' as const,
      },
      {
        firebaseUid: 'seed-doctor-b',
        email: 'seed-doctor-b@example.com',
        fullName: 'Dr Seed B',
        hospitalId: hospitalB.id,
        role: 'DOCTOR' as const,
      },
    ];

    for (const person of people) {
      const user = await prisma.user.upsert({
        where: { firebaseUid: person.firebaseUid },
        update: {},
        create: {
          firebaseUid: person.firebaseUid,
          email: person.email,
          fullName: person.fullName,
          accountStatus: 'ACTIVE',
        },
      });
      await prisma.patientProfile.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id, preferredLanguage: 'en' },
      });
      await prisma.userPreferences.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id, preferredLanguage: 'en' },
      });
      await prisma.hospitalMembership.upsert({
        where: { userId_hospitalId: { userId: user.id, hospitalId: person.hospitalId } },
        update: {},
        create: {
          userId: user.id,
          hospitalId: person.hospitalId,
          role: person.role,
          status: 'ACTIVE',
        },
      });
      if (person.role === 'DOCTOR') {
        await prisma.doctorProfile.upsert({
          where: { userId_hospitalId: { userId: user.id, hospitalId: person.hospitalId } },
          update: {},
          create: {
            userId: user.id,
            hospitalId: person.hospitalId,
            displayName: person.fullName,
            specialization: 'General Medicine (seed)',
            verificationStatus: 'UNVERIFIED',
          },
        });
      }
    }

    // Phase 2.2: uniqueness is on the NORMALIZED name (the old
    // hospitalId+name unique was removed); normalizedName is required.
    for (const dept of [
      { hospitalId: hospitalA.id, name: 'General Medicine (seed)' },
      { hospitalId: hospitalA.id, name: 'Pediatrics (seed)' },
      { hospitalId: hospitalB.id, name: 'Cardiology (seed)' },
    ]) {
      await prisma.department.upsert({
        where: {
          hospitalId_normalizedName: {
            hospitalId: dept.hospitalId,
            normalizedName: normalizeDepartmentName(dept.name),
          },
        },
        update: {},
        create: {
          hospitalId: dept.hospitalId,
          name: dept.name,
          normalizedName: normalizeDepartmentName(dept.name),
          status: 'ACTIVE',
        },
      });
    }

    console.log(
      'Seed complete (synthetic development data only; seeded identities cannot sign in).',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed.');
  process.exit(1);
});
