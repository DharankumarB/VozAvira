import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, makeTestApp } from '../helpers/makeApp.js';

async function world() {
  const ctx = makeTestApp();
  const hospitalA = ctx.repo.seedHospital({ name: 'City General', slug: 'city-general' });
  const hospitalB = ctx.repo.seedHospital({ name: 'River Specialty', slug: 'river-specialty' });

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

  const platform = await ctx.syncUser({
    uid: 'uid-platform',
    email: 'platform@vozavira.example',
    verified: true,
    name: 'Platform',
  });
  await ctx.repo.grantPlatformRole(platform.profile.id as string, 'PLATFORM_ADMIN', null);

  const candidate = await ctx.syncUser({
    uid: 'uid-candidate',
    email: 'candidate@example.com',
    verified: true,
    name: 'Dr Candidate',
  });
  const patient = await ctx.syncUser({
    uid: 'uid-patient',
    email: 'patient@example.com',
    verified: true,
    name: 'Pat',
  });

  return { ctx, hospitalA, hospitalB, adminA, platform, candidate, patient };
}

describe('controlled staff provisioning (no public role promotion)', () => {
  it('patients cannot provision any role', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
      .set('Authorization', bearer(w.patient.token))
      .send({ email: 'candidate@example.com', role: 'DOCTOR' });
    expect(res.status).toBe(403);
  });

  it('hospital admin provisions a doctor into their own hospital (audited, UNVERIFIED profile)', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
      .set('Authorization', bearer(w.adminA.token))
      .send({ email: 'candidate@example.com', role: 'DOCTOR' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.data.role).toBe('DOCTOR');

    const doctorProfile = await w.ctx.repo.findDoctorProfile(
      w.candidate.profile.id as string,
      w.hospitalA.id,
    );
    expect(doctorProfile?.verificationStatus).toBe('UNVERIFIED');

    const audit = w.ctx.repo.auditLogs.find((a) => a.action === 'hospital.membership.provision');
    expect(audit?.hospitalId).toBe(w.hospitalA.id);
  });

  it('duplicate provisioning conflicts instead of duplicating memberships', async () => {
    const w = await world();
    const body = { email: 'candidate@example.com', role: 'RECEPTIONIST' };
    const first = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
      .set('Authorization', bearer(w.adminA.token))
      .send(body);
    expect(first.status).toBe(201);
    const second = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
      .set('Authorization', bearer(w.adminA.token))
      .send(body);
    expect(second.status).toBe(409);
  });

  it('unknown emails are rejected (provisioning never creates identities)', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
      .set('Authorization', bearer(w.adminA.token))
      .send({ email: 'nobody@example.com', role: 'DOCTOR' });
    expect(res.status).toBe(404);
  });

  it('hospital admin cannot provision into another tenant', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB.id}/memberships`)
      .set('Authorization', bearer(w.adminA.token))
      .send({ email: 'candidate@example.com', role: 'DOCTOR' });
    expect(res.status).toBe(403);
  });

  it('platform admin can provision into any hospital', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB.id}/memberships`)
      .set('Authorization', bearer(w.platform.token))
      .send({ email: 'candidate@example.com', role: 'HOSPITAL_ADMIN' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.data.hospitalId).toBe(w.hospitalB.id);
  });

  it('PLATFORM_ADMIN and PATIENT roles can never be provisioned through memberships', async () => {
    const w = await world();
    for (const role of ['PLATFORM_ADMIN', 'PATIENT']) {
      const res = await request(w.ctx.app)
        .post(`/api/v1/hospitals/${w.hospitalA.id}/memberships`)
        .set('Authorization', bearer(w.platform.token))
        .send({ email: 'candidate@example.com', role });
      expect(res.status, role).toBe(400);
    }
  });
});
