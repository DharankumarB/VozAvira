import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, makeTestApp, type TestContext } from '../helpers/makeApp.js';

interface SeededWorld {
  ctx: TestContext;
  hospitalA: string;
  hospitalB: string;
  tokens: Record<string, string>;
  userIds: Record<string, string>;
}

/** Two independent synthetic hospitals with disjoint staff — the cross-tenant fixture. */
async function seedWorld(): Promise<SeededWorld> {
  const ctx = makeTestApp();
  const hospitalA = ctx.repo.seedHospital({ name: 'City General', slug: 'city-general' }).id;
  const hospitalB = ctx.repo.seedHospital({ name: 'River Specialty', slug: 'river-specialty' }).id;

  const people: Array<{ key: string; uid: string; email: string; name: string }> = [
    { key: 'adminA', uid: 'uid-admin-a', email: 'admin-a@city-general.example', name: 'Admin A' },
    { key: 'doctorA', uid: 'uid-doctor-a', email: 'doctor-a@city-general.example', name: 'Dr A' },
    {
      key: 'receptionistA',
      uid: 'uid-recep-a',
      email: 'recep-a@city-general.example',
      name: 'Receptionist A',
    },
    { key: 'adminB', uid: 'uid-admin-b', email: 'admin-b@river.example', name: 'Admin B' },
    { key: 'doctorB', uid: 'uid-doctor-b', email: 'doctor-b@river.example', name: 'Dr B' },
    { key: 'patient', uid: 'uid-patient', email: 'patient@example.com', name: 'Pat Patient' },
  ];
  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};
  for (const person of people) {
    const { profile, token } = await ctx.syncUser({
      uid: person.uid,
      email: person.email,
      verified: true,
      name: person.name,
    });
    tokens[person.key] = token;
    userIds[person.key] = profile.id as string;
  }
  await ctx.repo.createMembership({
    userId: userIds.adminA!,
    hospitalId: hospitalA,
    role: 'HOSPITAL_ADMIN',
  });
  await ctx.repo.createMembership({
    userId: userIds.doctorA!,
    hospitalId: hospitalA,
    role: 'DOCTOR',
  });
  await ctx.repo.createMembership({
    userId: userIds.receptionistA!,
    hospitalId: hospitalA,
    role: 'RECEPTIONIST',
  });
  await ctx.repo.createMembership({
    userId: userIds.adminB!,
    hospitalId: hospitalB,
    role: 'HOSPITAL_ADMIN',
  });
  await ctx.repo.createMembership({
    userId: userIds.doctorB!,
    hospitalId: hospitalB,
    role: 'DOCTOR',
  });
  return { ctx, hospitalA, hospitalB, tokens, userIds };
}

describe('tenant isolation (Hospital A vs Hospital B)', () => {
  it('hospital admin reads own hospital with real staff counts', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.slug).toBe('city-general');
    expect(res.body.data.membershipCounts).toMatchObject({
      HOSPITAL_ADMIN: 1,
      DOCTOR: 1,
      RECEPTIONIST: 1,
    });
  });

  it('Hospital A admin is rejected from Hospital B (cross-tenant attack)', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalB}`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MEMBERSHIP_REQUIRED');
  });

  it('a patient with no membership gets no hospital data at all', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.patient!));
    expect(res.status).toBe(403);
    // Patients hold no hospital permission at all, so the permission gate
    // rejects them (FORBIDDEN) before tenant resolution — still zero data leakage.
    expect(res.body.error.code).toBe('FORBIDDEN');

    const mine = await request(w.ctx.app)
      .get('/api/v1/hospitals/mine')
      .set('Authorization', bearer(w.tokens.patient!));
    expect(mine.status).toBe(200);
    expect(mine.body.data).toEqual([]);
  });

  it('doctor can read own hospital but cannot modify it or read foreign tenant staff', async () => {
    const w = await seedWorld();
    const read = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.doctorA!));
    expect(read.status).toBe(200);

    const patch = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.doctorA!))
      .send({ name: 'Hijacked General' });
    expect(patch.status).toBe(403);

    const foreignStaff = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalB}/staff`)
      .set('Authorization', bearer(w.tokens.doctorA!));
    expect(foreignStaff.status).toBe(403);
  });

  it('hospital admin updates own hospital (audited) but not the other tenant', async () => {
    const w = await seedWorld();
    const patched = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'City General Renamed', timeZone: 'Asia/Kolkata' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.data.name).toBe('City General Renamed');

    const audit = w.ctx.repo.auditLogs.find(
      (a) => a.action === 'hospital.update' && a.hospitalId === w.hospitalA,
    );
    expect(audit?.outcome).toBe('SUCCESS');

    const foreign = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalB}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'Nope' });
    expect(foreign.status).toBe(403);

    const hospitalB = await w.ctx.repo.findHospitalById(w.hospitalB);
    expect(hospitalB?.name).toBe('River Specialty');
  });

  it('rejects hospital status/slug mass assignment', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ status: 'ACTIVE', slug: 'hijacked' });
    expect(res.status).toBe(400);
  });

  it('staff list is tenant-scoped and role-filterable for the hospital admin', async () => {
    const w = await seedWorld();
    const all = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(all.status).toBe(200);
    expect(all.body.data.map((s: { email: string }) => s.email)).not.toContain(
      'doctor-b@river.example',
    );
    expect(all.body.meta.total).toBe(3);

    const doctors = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff?role=DOCTOR`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(doctors.body.data).toHaveLength(1);
    expect(doctors.body.data[0].email).toBe('doctor-a@city-general.example');
  });

  it('departments: hospital admin creates in own tenant; duplicates conflict; cross-tenant blocked', async () => {
    const w = await seedWorld();
    const created = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'Cardiology' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);

    const duplicate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'Cardiology' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DEPARTMENT_NAME_CONFLICT');

    // Normalized duplicates also conflict (case/whitespace-insensitive).
    const normalizedDuplicate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: '  cardiology ' });
    expect(normalizedDuplicate.status).toBe(409);
    expect(normalizedDuplicate.body.error.code).toBe('DEPARTMENT_NAME_CONFLICT');

    // Same name in the OTHER hospital is a different tenant namespace — created by B's admin.
    const inB = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB}/departments`)
      .set('Authorization', bearer(w.tokens.adminB!))
      .send({ name: 'Cardiology' });
    expect(inB.status).toBe(201);

    const doctorCreate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.doctorA!))
      .send({ name: 'Neurology' });
    expect(doctorCreate.status).toBe(403);

    const crossTenant = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'Sneaky' });
    expect(crossTenant.status).toBe(403);

    const list = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.doctorA!));
    expect(list.status).toBe(200);
    expect(list.body.data.map((d: { name: string }) => d.name)).toEqual(['Cardiology']);
  });

  it('doctor profile: own record only, starts UNVERIFIED, cannot self-verify', async () => {
    const w = await seedWorld();
    const own = await request(w.ctx.app)
      .get(`/api/v1/doctor/hospitals/${w.hospitalA}/profile`)
      .set('Authorization', bearer(w.tokens.doctorA!));
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body.data.verificationStatus).toBe('UNVERIFIED');
    expect(own.body.data.displayName).toBe('Dr A');

    const foreign = await request(w.ctx.app)
      .get(`/api/v1/doctor/hospitals/${w.hospitalB}/profile`)
      .set('Authorization', bearer(w.tokens.doctorA!));
    expect(foreign.status).toBe(403);

    const patched = await request(w.ctx.app)
      .patch(`/api/v1/doctor/hospitals/${w.hospitalA}/profile`)
      .set('Authorization', bearer(w.tokens.doctorA!))
      .send({ displayName: 'Dr A. Rao', specialization: 'Cardiology' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.data.specialization).toBe('Cardiology');
    expect(patched.body.data.verificationStatus).toBe('UNVERIFIED');

    const selfVerify = await request(w.ctx.app)
      .patch(`/api/v1/doctor/hospitals/${w.hospitalA}/profile`)
      .set('Authorization', bearer(w.tokens.doctorA!))
      .send({ verificationStatus: 'VERIFIED' });
    expect(selfVerify.status).toBe(400);

    const doctorBProfile = await w.ctx.repo.findDoctorProfile(w.userIds.doctorB!, w.hospitalB);
    expect(doctorBProfile?.verificationStatus).toBe('UNVERIFIED');
  });

  it('unverified staff accounts are blocked from hospital surfaces (EMAIL_NOT_VERIFIED)', async () => {
    const ctx = makeTestApp();
    const hospital = ctx.repo.seedHospital({ name: 'City General', slug: 'city-general' });
    const { profile } = await ctx.syncUser({
      uid: 'uid-unverified-admin',
      email: 'unv@city-general.example',
      verified: false,
      name: 'Unverified Admin',
    });
    await ctx.repo.createMembership({
      userId: profile.id as string,
      hospitalId: hospital.id,
      role: 'HOSPITAL_ADMIN',
    });
    const res = await request(ctx.app)
      .get(`/api/v1/hospitals/${hospital.id}`)
      .set(
        'Authorization',
        bearer(
          ctx.tokenFor({
            uid: 'uid-unverified-admin',
            email: 'unv@city-general.example',
            verified: false,
          }),
        ),
      );
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('validates hospitalId path parameters (non-UUID rejected before any data access)', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .get('/api/v1/hospitals/not-a-uuid/staff')
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(res.status).toBe(400);
  });

  it('unknown hospital id returns 404 without leaking other tenants', async () => {
    const w = await seedWorld();
    const res = await request(w.ctx.app)
      .get('/api/v1/hospitals/00000000-0000-0000-0000-000000000000')
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(res.status).toBe(404);
  });
});

export { seedWorld };
