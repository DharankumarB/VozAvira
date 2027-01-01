import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, makeTestApp } from '../helpers/makeApp.js';

async function world() {
  const ctx = makeTestApp();
  const hospitalA = ctx.repo.seedHospital({ name: 'City General', slug: 'city-general' });
  const hospitalB = ctx.repo.seedHospital({ name: 'River Specialty', slug: 'river-specialty' });

  const platform = await ctx.syncUser({
    uid: 'uid-platform',
    email: 'platform@vozavira.example',
    verified: true,
    name: 'Platform Op',
  });
  await ctx.repo.grantPlatformRole(platform.profile.id as string, 'PLATFORM_ADMIN', null);

  const adminA = await ctx.syncUser({
    uid: 'uid-admin-a',
    email: 'admin-a@city.example',
    verified: true,
    name: 'Admin A',
  });
  await ctx.repo.createMembership({
    userId: adminA.profile.id as string,
    hospitalId: hospitalA.id,
    role: 'HOSPITAL_ADMIN',
  });

  const patient = await ctx.syncUser({
    uid: 'uid-patient',
    email: 'patient@example.com',
    verified: true,
    name: 'Pat Patient',
  });

  // Generate an audited event for the audit-log assertions.
  await request(ctx.app)
    .patch(`/api/v1/hospitals/${hospitalA.id}`)
    .set('Authorization', bearer(adminA.token))
    .send({ name: 'City General Hospital' });

  return { ctx, hospitalA, hospitalB, platform, adminA, patient };
}

const ADMIN_PATHS = [
  '/api/v1/admin/overview',
  '/api/v1/admin/hospitals',
  '/api/v1/admin/users',
  '/api/v1/admin/audit-logs',
  '/api/v1/admin/system-health',
];

describe('platform administration surface', () => {
  it('rejects patients and hospital admins from every platform endpoint', async () => {
    const w = await world();
    for (const path of ADMIN_PATHS) {
      const asPatient = await request(w.ctx.app)
        .get(path)
        .set('Authorization', bearer(w.patient.token));
      expect(asPatient.status, `patient ${path}`).toBe(403);
      const asHospitalAdmin = await request(w.ctx.app)
        .get(path)
        .set('Authorization', bearer(w.adminA.token));
      expect(asHospitalAdmin.status, `hospital-admin ${path}`).toBe(403);
    }
  });

  it('returns real platform counts to the platform admin', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .get('/api/v1/admin/overview')
      .set('Authorization', bearer(w.platform.token));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({
      totalHospitals: 2,
      activeHospitals: 2,
      totalUsers: 3,
      activeUsers: 3,
      totalMemberships: 1,
    });
  });

  it('lists hospitals and users with pagination metadata and working filters', async () => {
    const w = await world();
    const hospitals = await request(w.ctx.app)
      .get('/api/v1/admin/hospitals?page=1&pageSize=1')
      .set('Authorization', bearer(w.platform.token));
    expect(hospitals.status).toBe(200);
    expect(hospitals.body.data).toHaveLength(1);
    expect(hospitals.body.meta).toMatchObject({ page: 1, pageSize: 1, total: 2, totalPages: 2 });

    const users = await request(w.ctx.app)
      .get('/api/v1/admin/users?search=patient')
      .set('Authorization', bearer(w.platform.token));
    expect(users.body.data.map((u: { email: string }) => u.email)).toEqual(['patient@example.com']);
    // Minimized fields: no firebase credentials or tokens in the directory payload.
    expect(JSON.stringify(users.body)).not.toContain('uid-patient');
  });

  it('rejects out-of-range pagination parameters', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .get('/api/v1/admin/users?pageSize=101')
      .set('Authorization', bearer(w.platform.token));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('exposes audit logs (platform admin only) including hospital updates', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', bearer(w.platform.token));
    expect(res.status).toBe(200);
    const actions = res.body.data.map((a: { action: string }) => a.action);
    expect(actions).toContain('hospital.update');
    for (const entry of res.body.data as Array<Record<string, unknown>>) {
      expect(Object.keys(entry)).not.toContain('payload');
      expect(String(entry.correlationId)).toBeTruthy();
    }
  });

  it('system health exposes only non-sensitive operational fields', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .get('/api/v1/admin/system-health')
      .set('Authorization', bearer(w.platform.token));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'connected' });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('postgresql://');
    expect(serialized).not.toContain('DATABASE_URL');
    expect(serialized).not.toContain('privateKey');
  });
});
