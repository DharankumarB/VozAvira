import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { redactSensitive } from '../../src/utils/logger.js';
import { bearer, makeTestApp, type TestContext } from '../helpers/makeApp.js';

/**
 * Phase 2.2 HTTP integration: departments, assignments, staff lifecycle and
 * secure invitations over the real Express stack (middleware, services,
 * repository semantics). PostgreSQL-specific proof (constraints, rollback
 * under failure injection, concurrency) lives in tests/db.
 */

interface World {
  ctx: TestContext;
  hospitalA: string;
  hospitalB: string;
  tokens: Record<string, string>;
  userIds: Record<string, string>;
}

async function seedWorld(): Promise<World> {
  const ctx = makeTestApp();
  const hospitalA = ctx.repo.seedHospital({ name: 'City General', slug: 'city-general' }).id;
  const hospitalB = ctx.repo.seedHospital({ name: 'River Specialty', slug: 'river-specialty' }).id;
  const people: Array<{
    key: string;
    uid: string;
    email: string;
    name: string;
    verified?: boolean;
  }> = [
    { key: 'adminA', uid: 'uid-admin-a2', email: 'admin-a@city.example', name: 'Admin A' },
    { key: 'adminB', uid: 'uid-admin-b2', email: 'admin-b@river.example', name: 'Admin B' },
    {
      key: 'doctorLegacy',
      uid: 'uid-doc-legacy',
      email: 'legacy-doc@city.example',
      name: 'Dr Legacy',
    },
    {
      key: 'recepLegacy',
      uid: 'uid-rec-legacy',
      email: 'legacy-rec@city.example',
      name: 'Receptionist Legacy',
    },
    { key: 'newDoctor', uid: 'uid-new-doc', email: 'new-doc@city.example', name: 'Dr New' },
    {
      key: 'newRecep',
      uid: 'uid-new-rec',
      email: 'new-rec@city.example',
      name: 'Receptionist New',
    },
    { key: 'newDoctorB', uid: 'uid-new-doc-b', email: 'new-doc-b@river.example', name: 'Dr Bee' },
    {
      key: 'unverified',
      uid: 'uid-unverified',
      email: 'unverified@city.example',
      name: 'Unverified Uma',
      verified: false,
    },
    { key: 'patient', uid: 'uid-patient-2', email: 'patient2@example.com', name: 'Pat Patient' },
  ];
  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};
  for (const person of people) {
    const { profile, token } = await ctx.syncUser({
      uid: person.uid,
      email: person.email,
      verified: person.verified ?? true,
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
    userId: userIds.adminB!,
    hospitalId: hospitalB,
    role: 'HOSPITAL_ADMIN',
  });
  await ctx.repo.createMembership({
    userId: userIds.doctorLegacy!,
    hospitalId: hospitalA,
    role: 'DOCTOR',
  });
  await ctx.repo.createMembership({
    userId: userIds.recepLegacy!,
    hospitalId: hospitalA,
    role: 'RECEPTIONIST',
  });
  return { ctx, hospitalA, hospitalB, tokens, userIds };
}

async function createDepartment(w: World, name: string, extra: object = {}) {
  const res = await request(w.ctx.app)
    .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
    .set('Authorization', bearer(w.tokens.adminA!))
    .send({ name, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as {
    id: string;
    name: string;
    code: string | null;
    status: string;
    version: number;
    staffCount: number;
  };
}

async function createInvitation(
  w: World,
  body: object,
  hospitalId: string = w.hospitalA,
  tokenKey = 'adminA',
) {
  return request(w.ctx.app)
    .post(`/api/v1/hospitals/${hospitalId}/staff-invitations`)
    .set('Authorization', bearer(w.tokens[tokenKey]!))
    .send(body);
}

function tokenFromPath(path: string): string {
  const match = path.match(/^\/staff\/invitation#token=([A-Za-z0-9_-]+)$/);
  expect(match, `invitationPath must be fragment-only: ${path}`).not.toBeNull();
  return match![1]!;
}

async function staffOf(w: World, userId: string) {
  const res = await request(w.ctx.app)
    .get(`/api/v1/hospitals/${w.hospitalA}/staff?pageSize=100`)
    .set('Authorization', bearer(w.tokens.adminA!));
  expect(res.status).toBe(200);
  return res.body.data.find((s: { userId: string }) => s.userId === userId);
}

async function membershipIdOf(w: World, userId: string): Promise<string> {
  const staff = await staffOf(w, userId);
  expect(staff, 'expected staff row').toBeTruthy();
  return staff.membershipId as string;
}

const REASON = 'Routine staffing change for this test scenario';

describe('Phase 2.2 departments', () => {
  it('creates with code/location; normalized name+code conflicts are specific; other hospital unaffected', async () => {
    const w = await seedWorld();
    const created = await createDepartment(w, '  Cardiology  ', {
      code: 'card-1',
      location: 'Block C',
    });
    expect(created.name.trim()).toBe('Cardiology');
    expect(created.code).toBe('card-1');
    expect(created.status).toBe('ACTIVE');
    expect(created.version).toBe(1);

    const nameDup = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'CARDIOLOGY' });
    expect(nameDup.status).toBe(409);
    expect(nameDup.body.error.code).toBe('DEPARTMENT_NAME_CONFLICT');

    const codeDup = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ name: 'Heart Institute', code: 'CARD-1' });
    expect(codeDup.status).toBe(409);
    expect(codeDup.body.error.code).toBe('DEPARTMENT_CODE_CONFLICT');

    const otherTenant = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB}/departments`)
      .set('Authorization', bearer(w.tokens.adminB!))
      .send({ name: 'Cardiology', code: 'CARD-1' });
    expect(otherTenant.status).toBe(201);
  });

  it('edit requires expectedVersion, bumps version, rejects stale writes and archived edits', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Neurology');

    const stale = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ location: 'Floor 2', expectedVersion: 99 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('DEPARTMENT_VERSION_CONFLICT');

    const ok = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ location: 'Floor 2', expectedVersion: dept.version });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.version).toBe(2);
    expect(ok.body.data.location).toBe('Floor 2');

    // status is not editable through PATCH (strict schema)
    const statusHack = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ status: 'ARCHIVED', expectedVersion: 2 });
    expect(statusHack.status).toBe(400);
  });

  it('archive is blocked by assignments and pending invitations; restore validates transitions', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Pediatrics');
    const doctorMembershipId = await membershipIdOf(w, w.userIds.doctorLegacy!);

    const assign = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorMembershipId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [dept.id], expectedVersion: 1 });
    expect(assign.status, JSON.stringify(assign.body)).toBe(200);

    const blocked = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/archive`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: dept.version });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('DEPARTMENT_IN_USE');
    expect(blocked.body.error.message).toContain('staff assignment');

    // Remove the assignment (doctor needs another department first).
    const other = await createDepartment(w, 'General Medicine');
    const reassign = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorMembershipId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [other.id], expectedVersion: 2 });
    expect(reassign.status).toBe(200);

    // Pending invitation referencing the department also blocks.
    const inv = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    expect(inv.status).toBe(201);
    const invitationId = inv.body.data.invitation.id as string;
    const blockedByInvite = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/archive`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: dept.version });
    expect(blockedByInvite.status).toBe(409);
    expect(blockedByInvite.body.error.code).toBe('DEPARTMENT_IN_USE');
    expect(blockedByInvite.body.error.message).toContain('pending invitation');

    const revoke = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff-invitations/${invitationId}/revoke`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 1, reason: REASON });
    expect(revoke.status).toBe(200);

    const archived = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/archive`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: dept.version, reason: REASON });
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    expect(archived.body.data.status).toBe('ARCHIVED');
    expect(archived.body.data.archivedAt).not.toBeNull();
    const archivedVersion = archived.body.data.version as number;

    const archiveAgain = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/archive`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: archivedVersion });
    expect(archiveAgain.status).toBe(409);
    expect(archiveAgain.body.error.code).toBe('DEPARTMENT_INVALID_TRANSITION');

    const editArchived = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ location: 'Nowhere', expectedVersion: archivedVersion });
    expect(editArchived.status).toBe(409);
    expect(editArchived.body.error.code).toBe('DEPARTMENT_ARCHIVED');

    const restored = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/restore`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: archivedVersion });
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    expect(restored.body.data.status).toBe('ACTIVE');
    expect(restored.body.data.archivedAt).toBeNull();

    // History recorded create + archive + restore (assignment audits live on the membership).
    const history = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments/${dept.id}/history`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(history.status).toBe(200);
    const actions = history.body.data.map((h: { action: string }) => h.action);
    expect(actions).toContain('hospital.department.create');
    expect(actions).toContain('hospital.department.archive');
    expect(actions).toContain('hospital.department.restore');
  });

  it('list supports search/status/pagination; doctors read but cannot write; cross-tenant blocked', async () => {
    const w = await seedWorld();
    await createDepartment(w, 'Cardiology');
    const neuro = await createDepartment(w, 'Neurology');
    await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments/${neuro.id}/archive`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: neuro.version });

    const search = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments?search=cardio`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(search.status).toBe(200);
    expect(search.body.data.map((d: { name: string }) => d.name)).toEqual(['Cardiology']);
    expect(search.body.meta.total).toBe(1);

    const archivedOnly = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments?status=ARCHIVED`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(archivedOnly.body.data.map((d: { name: string }) => d.name)).toEqual(['Neurology']);

    const doctorCreate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!))
      .send({ name: 'Oncology' });
    expect(doctorCreate.status).toBe(403);

    const crossTenant = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalB}/departments/${neuro.id}`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(crossTenant.status).toBe(403);
  });
});

describe('Phase 2.2 staff directory & membership lifecycle', () => {
  it('lists staff with assignments + verification, filters, and never exposes firebaseUid', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const doctorMembershipId = await membershipIdOf(w, w.userIds.doctorLegacy!);
    await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorMembershipId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [dept.id], expectedVersion: 1 });

    const byDepartment = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff?departmentId=${dept.id}`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(byDepartment.status).toBe(200);
    expect(byDepartment.body.data).toHaveLength(1);
    const row = byDepartment.body.data[0];
    expect(row.email).toBe('legacy-doc@city.example');
    expect(row.verificationStatus).toBe('UNVERIFIED');
    expect(row.departments).toEqual([{ id: dept.id, name: 'Cardiology', status: 'ACTIVE' }]);
    expect(row).not.toHaveProperty('firebaseUid');
    expect(JSON.stringify(row)).not.toContain('uid-doc-legacy');

    const bySearch = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff?search=legacy-rec`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(bySearch.body.data).toHaveLength(1);
    expect(bySearch.body.data[0].role).toBe('RECEPTIONIST');
    expect(bySearch.body.data[0].verificationStatus).toBeNull();

    const doctorsOnly = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff?role=DOCTOR`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(doctorsOnly.body.data.every((s: { role: string }) => s.role === 'DOCTOR')).toBe(true);

    const doctorListAttempt = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(doctorListAttempt.status).toBe(403);
  });

  it('assignment rules: doctor needs >=1, cross-tenant/archived rejected, admin memberships not manageable', async () => {
    const w = await seedWorld();
    const deptA = await createDepartment(w, 'Cardiology');
    const deptBRes = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB}/departments`)
      .set('Authorization', bearer(w.tokens.adminB!))
      .send({ name: 'River Dept' });
    const deptB = deptBRes.body.data.id as string;
    const doctorId = await membershipIdOf(w, w.userIds.doctorLegacy!);
    const adminId = await membershipIdOf(w, w.userIds.adminA!);

    const doctorEmpty = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [], expectedVersion: 1 });
    expect(doctorEmpty.status).toBe(400);

    const crossTenant = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [deptB], expectedVersion: 1 });
    expect(crossTenant.status).toBe(409);
    expect(crossTenant.body.error.code).toBe('CROSS_TENANT_ASSIGNMENT');

    const adminTarget = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${adminId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [deptA.id], expectedVersion: 1 });
    expect(adminTarget.status).toBe(403);
    expect(adminTarget.body.error.code).toBe('STAFF_ROLE_NOT_MANAGEABLE');

    const recepId = await membershipIdOf(w, w.userIds.recepLegacy!);
    const recepEmpty = await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${recepId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [], expectedVersion: 1 });
    expect(recepEmpty.status).toBe(200);
  });

  it('suspend blocks only this hospital, keeps assignments + patient access; reactivate restores; revoke is terminal', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const doctorId = await membershipIdOf(w, w.userIds.doctorLegacy!);
    await request(w.ctx.app)
      .put(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/departments`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ departmentIds: [dept.id], expectedVersion: 1 });
    // Same doctor also holds a membership in hospital B.
    await w.ctx.repo.createMembership({
      userId: w.userIds.doctorLegacy!,
      hospitalId: w.hospitalB,
      role: 'DOCTOR',
    });

    const suspend = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/suspend`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 2, reason: REASON });
    expect(suspend.status, JSON.stringify(suspend.body)).toBe(200);
    expect(suspend.body.data.status).toBe('SUSPENDED');
    expect(suspend.body.data.suspendedAt).not.toBeNull();
    expect(suspend.body.data.departments.map((d: { id: string }) => d.id)).toEqual([dept.id]);
    const versionAfterSuspend = suspend.body.data.lifecycleVersion as number;

    // This hospital is now blocked for the doctor…
    const ownBlocked = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(ownBlocked.status).toBe(403);
    expect(ownBlocked.body.error.code).toBe('MEMBERSHIP_INACTIVE');

    // …but hospital B and the personal patient workspace are untouched.
    const ownB = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalB}/my-membership`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(ownB.status).toBe(200);
    expect(ownB.body.data.status).toBe('ACTIVE');
    const profile = await request(w.ctx.app)
      .get('/api/v1/profile')
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(profile.status).toBe(200);

    // Reason is mandatory; stale versions conflict; double-suspend is invalid.
    const noReason = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/reactivate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: versionAfterSuspend });
    expect(noReason.status).toBe(400);
    const suspendAgain = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/suspend`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: versionAfterSuspend, reason: REASON });
    expect(suspendAgain.status).toBe(409);
    expect(suspendAgain.body.error.code).toBe('INVALID_MEMBERSHIP_TRANSITION');

    const reactivate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/reactivate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: versionAfterSuspend, reason: REASON });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.data.status).toBe('ACTIVE');
    expect(reactivate.body.data.suspendedAt).toBeNull();

    const revoke = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/revoke`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: reactivate.body.data.lifecycleVersion, reason: REASON });
    expect(revoke.status).toBe(200);
    expect(revoke.body.data.status).toBe('REVOKED');
    expect(revoke.body.data.revokedAt).not.toBeNull();

    const revive = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/reactivate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: revoke.body.data.lifecycleVersion, reason: REASON });
    expect(revive.status).toBe(409);
    expect(revive.body.error.code).toBe('MEMBERSHIP_REVOKED');

    const history = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/history`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(history.status).toBe(200);
    const actions = history.body.data.map((h: { action: string }) => h.action);
    expect(actions).toContain('hospital.staff.suspend');
    expect(actions).toContain('hospital.staff.reactivate');
    expect(actions).toContain('hospital.staff.revoke');
  });

  it('admins cannot suspend/revoke administrator memberships; counts are real', async () => {
    const w = await seedWorld();
    const adminId = await membershipIdOf(w, w.userIds.adminA!);
    const selfSuspend = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${adminId}/suspend`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 1, reason: REASON });
    expect(selfSuspend.status).toBe(403);
    expect(selfSuspend.body.error.code).toBe('STAFF_ROLE_NOT_MANAGEABLE');

    const dept = await createDepartment(w, 'Cardiology');
    const inv = await createInvitation(w, {
      email: 'new-rec@city.example',
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    expect(inv.status).toBe(201);
    expect(dept.id).toBeTruthy();

    const counts = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff/summary`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(counts.status).toBe(200);
    expect(counts.body.data).toMatchObject({
      activeDepartments: 1,
      archivedDepartments: 0,
      activeDoctors: 1,
      activeReceptionists: 1,
      suspendedStaff: 0,
      pendingInvitations: 1,
    });
  });
});

describe('Phase 2.2 staff invitations (admin surface)', () => {
  it('creates a fragment-only, digest-stored invitation; duplicates and bad roles are rejected', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'New-Doc@City.Example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { invitation, invitationPath } = created.body.data;
    const rawToken = tokenFromPath(invitationPath);
    expect(rawToken).toHaveLength(43);
    expect(invitation.status).toBe('PENDING');
    expect(invitation).not.toHaveProperty('tokenDigest');
    expect(JSON.stringify(created.body)).not.toContain('pendingKey');

    const stored = [...w.ctx.repo.staffInvitations.values()][0]!;
    expect(stored.pendingKey).toBe(`${w.hospitalA}|new-doc@city.example|DOCTOR`);
    expect(stored.tokenDigest).toHaveLength(32);
    expect(Buffer.from(stored.tokenDigest).toString('base64url')).not.toBe(rawToken);

    const duplicate = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('INVITATION_ALREADY_PENDING');

    // Same email, different role is a distinct pending invitation.
    const otherRole = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    expect(otherRole.status).toBe(201);

    const adminRole = await createInvitation(w, {
      email: 'someone@city.example',
      role: 'HOSPITAL_ADMIN',
      departmentIds: [],
    });
    expect(adminRole.status).toBe(400);

    const doctorNoDept = await createInvitation(w, {
      email: 'another-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [],
    });
    expect(doctorNoDept.status).toBe(400);

    const existingMember = await createInvitation(w, {
      email: 'legacy-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    expect(existingMember.status).toBe(409);
    expect(existingMember.body.error.code).toBe('MEMBERSHIP_ALREADY_EXISTS');

    // A doctor may not create invitations.
    const byDoctor = await createInvitation(
      w,
      { email: 'x@city.example', role: 'RECEPTIONIST', departmentIds: [] },
      w.hospitalA,
      'doctorLegacy',
    );
    expect(byDoctor.status).toBe(403);
  });

  it('rotate invalidates the old token atomically; revoke is terminal; lists never leak tokens', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const invitation = created.body.data.invitation;
    const oldToken = tokenFromPath(created.body.data.invitationPath);

    const rotated = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff-invitations/${invitation.id}/rotate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: invitation.version });
    expect(rotated.status, JSON.stringify(rotated.body)).toBe(200);
    expect(rotated.body.data.invitation.tokenVersion).toBe(2);
    const newToken = tokenFromPath(rotated.body.data.invitationPath);
    expect(newToken).not.toBe(oldToken);

    const previewOld = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: oldToken });
    expect(previewOld.status).toBe(404);
    expect(previewOld.body.error.code).toBe('INVITATION_INVALID');

    const previewNew = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: newToken });
    expect(previewNew.status).toBe(200);

    const staleRotate = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff-invitations/${invitation.id}/rotate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: invitation.version });
    expect(staleRotate.status).toBe(409);
    expect(staleRotate.body.error.code).toBe('INVITATION_VERSION_CONFLICT');

    const list = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff-invitations?status=PENDING`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(oldToken);
    expect(JSON.stringify(list.body)).not.toContain(newToken);
    expect(JSON.stringify(list.body)).not.toContain('tokenDigest');

    const revoked = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff-invitations/${invitation.id}/revoke`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: rotated.body.data.invitation.version, reason: REASON });
    expect(revoked.status).toBe(200);
    expect(revoked.body.data.status).toBe('REVOKED');

    const revokeAgain = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff-invitations/${invitation.id}/revoke`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: revoked.body.data.version, reason: REASON });
    expect(revokeAgain.status).toBe(409);
    expect(revokeAgain.body.error.code).toBe('INVITATION_NOT_PENDING');
  });
});

describe('Phase 2.2 invitation acceptance (invitee surface)', () => {
  it('preview is read-only and minimal; accept provisions membership + assignments + UNVERIFIED doctor profile', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);
    const membershipsBefore = w.ctx.repo.memberships.size;

    const preview = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.data).toMatchObject({
      hospitalName: 'City General',
      invitedRole: 'DOCTOR',
      departments: [{ id: dept.id, name: 'Cardiology' }],
    });
    expect(preview.body.data).not.toHaveProperty('invitedEmail');
    expect(w.ctx.repo.memberships.size).toBe(membershipsBefore);

    const accepted = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    expect(accepted.body.data.role).toBe('DOCTOR');
    expect(accepted.body.data.status).toBe('ACTIVE');

    const own = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.newDoctor!));
    expect(own.status).toBe(200);
    expect(own.body.data.departments.map((d: { id: string }) => d.id)).toEqual([dept.id]);
    expect(own.body.data.verificationStatus).toBe('UNVERIFIED');

    const stored = [...w.ctx.repo.staffInvitations.values()][0]!;
    expect(stored.status).toBe('ACCEPTED');
    expect(stored.pendingKey).toBeNull();
    expect(stored.acceptedMembershipId).toBe(accepted.body.data.membershipId);

    // Second accept with the same (now consumed) token fails generically.
    const again = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe('INVITATION_INVALID');
  });

  it('wrong-email acceptance is rejected WITHOUT consuming the invitation; decline binds the same way', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);

    const wrongUser = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: rawToken });
    expect(wrongUser.status).toBe(403);
    expect(wrongUser.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');

    const wrongDecline = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/decline')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: rawToken });
    expect(wrongDecline.status).toBe(403);

    const preview = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(preview.status).toBe(200);

    const declined = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/decline')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(declined.status).toBe(200);
    expect(declined.body.data.status).toBe('DECLINED');

    const acceptAfterDecline = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(acceptAfterDecline.status).toBe(404);
  });

  it('expired invitations fail preview/accept, then free the pending slot for a fresh invitation', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);
    const stored = [...w.ctx.repo.staffInvitations.values()][0]!;
    stored.expiresAt = new Date(Date.now() - 1000);

    const preview = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(preview.status).toBe(409);
    expect(preview.body.error.code).toBe('INVITATION_EXPIRED');

    const accept = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(accept.status).toBe(409);
    expect(accept.body.error.code).toBe('INVITATION_EXPIRED');

    const fresh = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
    const list = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/staff-invitations?status=EXPIRED`)
      .set('Authorization', bearer(w.tokens.adminA!));
    expect(list.body.data).toHaveLength(1);
  });

  it('acceptance is blocked after hospital suspension and when the inviting admin lost eligibility; nothing is provisioned', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);

    w.ctx.repo.hospitals.get(w.hospitalA)!.status = 'SUSPENDED';
    const whileSuspended = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(whileSuspended.status).toBe(403);
    expect(whileSuspended.body.error.code).toBe('HOSPITAL_SUSPENDED');

    w.ctx.repo.hospitals.get(w.hospitalA)!.status = 'ACTIVE';
    const adminMembership = [...w.ctx.repo.memberships.values()].find(
      (m) => m.userId === w.userIds.adminA && m.hospitalId === w.hospitalA,
    )!;
    w.ctx.repo.forceMembershipStatus(adminMembership.id, 'SUSPENDED');
    const ineligible = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(ineligible.status).toBe(409);
    expect(ineligible.body.error.code).toBe('INVITING_ADMIN_INELIGIBLE');
    expect([...w.ctx.repo.memberships.values()].some((m) => m.userId === w.userIds.newDoctor)).toBe(
      false,
    );
    expect([...w.ctx.repo.staffInvitations.values()][0]!.status).toBe('PENDING');
  });

  it('unverified invitees and mass-assignment attempts are rejected; injected audit failure rolls back acceptance', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'unverified@city.example',
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);

    const unverifiedPreview = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/preview')
      .set('Authorization', bearer(w.tokens.unverified!))
      .send({ token: rawToken });
    expect(unverifiedPreview.status).toBe(403);
    expect(unverifiedPreview.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const massAssignment = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: rawToken, email: 'unverified@city.example', role: 'HOSPITAL_ADMIN' });
    expect(massAssignment.status).toBe(400);

    // Rollback proof (in-memory supplementary; real-PG proof in tests/db):
    // a failing transactional audit write must leave zero provisioning behind.
    const second = await createInvitation(w, {
      email: 'new-rec@city.example',
      role: 'RECEPTIONIST',
      departmentIds: [dept.id],
    });
    const secondToken = tokenFromPath(second.body.data.invitationPath);
    w.ctx.repo.failNextTransactionalAudit = true;
    const failed = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: secondToken });
    expect(failed.status).toBe(500);
    expect([...w.ctx.repo.memberships.values()].some((m) => m.userId === w.userIds.newRecep)).toBe(
      false,
    );
    const storedSecond = [...w.ctx.repo.staffInvitations.values()].find(
      (i) => i.id === second.body.data.invitation.id,
    )!;
    expect(storedSecond.status).toBe('PENDING');

    // And the same token still works once the failure clears.
    const retry = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: secondToken });
    expect(retry.status).toBe(201);
  });

  it('cross-hospital: the same person can be invited to hospital B without affecting hospital A', async () => {
    const w = await seedWorld();
    const deptBRes = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalB}/departments`)
      .set('Authorization', bearer(w.tokens.adminB!))
      .send({ name: 'River Cardiology' });
    const deptB = deptBRes.body.data.id as string;

    const created = await createInvitation(
      w,
      { email: 'new-doc@city.example', role: 'DOCTOR', departmentIds: [deptB] },
      w.hospitalB,
      'adminB',
    );
    expect(created.status).toBe(201);
    const rawToken = tokenFromPath(created.body.data.invitationPath);
    const accepted = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(accepted.status).toBe(201);
    expect(accepted.body.data.hospitalId).toBe(w.hospitalB);

    const ownA = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.newDoctor!));
    expect(ownA.status).toBe(403);
  });
});

describe('Phase 2.2.1 restricted workspace (suspended/revoked memberships)', () => {
  it('existing session loses hospital access instantly on suspension; patient workspace survives', async () => {
    const w = await seedWorld();
    const doctorId = await membershipIdOf(w, w.userIds.doctorLegacy!);
    const before = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(before.status).toBe(200);

    const suspended = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/suspend`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 1, reason: REASON });
    expect(suspended.status).toBe(200);

    // The SAME pre-suspension bearer token is re-evaluated server-side
    // (membership state is read from the repository per request).
    const after = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(after.status).toBe(403);
    expect(after.body.error.code).toBe('MEMBERSHIP_INACTIVE');
    expect(JSON.stringify(after.body)).not.toContain('Cardiology');
    expect(JSON.stringify(after.body)).not.toContain('staffOptions');

    // Permission-gated endpoints deny before the tenant guard runs: a
    // suspended member holds no permissions, hence FORBIDDEN (the tenant
    // guard's MEMBERSHIP_INACTIVE covers guard-only routes such as
    // my-membership above). Either way: denied, with no data.
    const departments = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(departments.status).toBe(403);
    expect(departments.body.error.code).toBe('FORBIDDEN');
    expect(JSON.stringify(departments.body)).not.toContain('Cardiology');

    const profile = await request(w.ctx.app)
      .get('/api/v1/profile')
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(profile.status).toBe(200);
  });

  it('revoked memberships get the restricted state; reactivation restores access exactly', async () => {
    const w = await seedWorld();
    const receptionistId = await membershipIdOf(w, w.userIds.recepLegacy!);
    let res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${receptionistId}/revoke`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 1, reason: REASON });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const blocked = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/departments`)
      .set('Authorization', bearer(w.tokens.recepLegacy!));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');

    // Personal patient workspace unaffected by a hospital revocation.
    const profile = await request(w.ctx.app)
      .get('/api/v1/profile')
      .set('Authorization', bearer(w.tokens.recepLegacy!));
    expect(profile.status).toBe(200);

    // Reactivate-from-revoked is terminal-blocked; only an admin suspend
    // path can restore, and it works on the same token (no re-login proof
    // needed because state is re-read per request).
    const doctorId = await membershipIdOf(w, w.userIds.doctorLegacy!);
    res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/suspend`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 1, reason: REASON });
    expect(res.status).toBe(200);
    res = await request(w.ctx.app)
      .post(`/api/v1/hospitals/${w.hospitalA}/staff/${doctorId}/reactivate`)
      .set('Authorization', bearer(w.tokens.adminA!))
      .send({ expectedVersion: 2, reason: REASON });
    expect(res.status).toBe(200);
    const restored = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalA}/my-membership`)
      .set('Authorization', bearer(w.tokens.doctorLegacy!));
    expect(restored.status).toBe(200);
    expect(restored.body.data.status).toBe('ACTIVE');
  });
});

describe('Phase 2.2.1 invitation security deepening', () => {
  it('acceptance rechecks the inviter authority transactionally; role restoration never escalates', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const created = await createInvitation(w, {
      email: 'new-doc@city.example',
      role: 'DOCTOR',
      departmentIds: [dept.id],
    });
    const rawToken = tokenFromPath(created.body.data.invitationPath);

    // Hospital A suspended (all memberships lose hospital access).
    w.ctx.repo.hospitals.get(w.hospitalA)!.status = 'SUSPENDED';
    const hospitalBlocked = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(hospitalBlocked.status).toBe(403);
    expect(hospitalBlocked.body.error.code).toBe('HOSPITAL_SUSPENDED');
    expect(w.ctx.repo.memberships.size).toBe(4);

    w.ctx.repo.hospitals.get(w.hospitalA)!.status = 'ACTIVE';

    // Inviter A is now only a DOCTOR in hospital A → ineligible. (Re-find
    // the row after every attempt: failed transactions restore snapshots,
    // detaching previously captured object references.)
    const findInviterMembership = () =>
      [...w.ctx.repo.memberships.values()].find(
        (m) => m.userId === w.userIds.adminA && m.hospitalId === w.hospitalA,
      )!;
    const originalRole = findInviterMembership().role;
    findInviterMembership().role = 'DOCTOR';
    const ineligible = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(ineligible.status).toBe(409);
    expect(ineligible.body.error.code).toBe('INVITING_ADMIN_INELIGIBLE');
    expect(w.ctx.repo.memberships.size).toBe(4);

    // Restoring the inviter makes the SAME token usable again — proof the
    // invitation was never consumed by the rejected attempts.
    findInviterMembership().role = originalRole;
    const accepted = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newDoctor!))
      .send({ token: rawToken });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    expect(accepted.body.data.role).toBe('DOCTOR');

    // Restoration cannot escalate: the accept schema rejects a smuggled
    // `role` key outright (strict schema), and the granted role always
    // comes from the invitation row — never from the request body.
    const recepInvite = await createInvitation(w, {
      email: 'new-rec@city.example',
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    const recepToken = tokenFromPath(recepInvite.body.data.invitationPath);
    const forged = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: recepToken, role: 'HOSPITAL_ADMIN' });
    expect(forged.status).toBe(400);
    expect(forged.body.error.code).toBe('VALIDATION_FAILED');
    const clean = await request(w.ctx.app)
      .post('/api/v1/staff-invitations/accept')
      .set('Authorization', bearer(w.tokens.newRecep!))
      .send({ token: recepToken });
    expect(clean.status, JSON.stringify(clean.body)).toBe(201);
    expect(clean.body.data.role).toBe('RECEPTIONIST');
  });

  it('raw tokens never reach logs; every admin response excludes digest/pendingKey fields', async () => {
    const w = await seedWorld();
    const dept = await createDepartment(w, 'Cardiology');
    const infoSpy = vi.spyOn(w.ctx.logger, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(w.ctx.logger, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(w.ctx.logger, 'error').mockImplementation(() => undefined);

    try {
      const created = await createInvitation(w, {
        email: 'new-doc@city.example',
        role: 'DOCTOR',
        departmentIds: [dept.id],
      });
      expect(created.status).toBe(201);
      const rawToken = tokenFromPath(created.body.data.invitationPath);

      const stored = [...w.ctx.repo.staffInvitations.values()][0]!;
      const digestBase64 = Buffer.from(stored.tokenDigest).toString('base64url');
      const digestHex = Buffer.from(stored.tokenDigest).toString('hex');
      expect(JSON.stringify(created.body)).not.toContain(digestBase64);
      expect(JSON.stringify(created.body)).not.toContain(digestHex);
      expect(JSON.stringify(created.body)).not.toContain(stored.pendingKey);

      const rotated = await request(w.ctx.app)
        .post(
          `/api/v1/hospitals/${w.hospitalA}/staff-invitations/${created.body.data.invitation.id}/rotate`,
        )
        .set('Authorization', bearer(w.tokens.adminA!))
        .send({ expectedVersion: created.body.data.invitation.version });
      expect(rotated.status).toBe(200);
      const newToken = tokenFromPath(rotated.body.data.invitationPath);
      expect(JSON.stringify(rotated.body)).not.toContain('pendingKey');

      const preview = await request(w.ctx.app)
        .post('/api/v1/staff-invitations/preview')
        .set('Authorization', bearer(w.tokens.newDoctor!))
        .send({ token: newToken });
      expect(preview.status).toBe(200);
      expect(JSON.stringify(preview.body)).not.toContain(newToken);
      expect(preview.body.data).not.toHaveProperty('invitedEmail');

      const accepted = await request(w.ctx.app)
        .post('/api/v1/staff-invitations/accept')
        .set('Authorization', bearer(w.tokens.newDoctor!))
        .send({ token: newToken });
      expect(accepted.status).toBe(201);
      expect(JSON.stringify(accepted.body)).not.toContain(newToken);

      await request(w.ctx.app)
        .get(`/api/v1/hospitals/${w.hospitalA}/staff-invitations`)
        .set('Authorization', bearer(w.tokens.adminA!));

      const logged = JSON.stringify([
        ...infoSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errorSpy.mock.calls,
      ]);
      expect(logged).not.toContain(rawToken);
      expect(logged).not.toContain(newToken);
      expect(logged).not.toContain(digestBase64);

      // Defence in depth: the shared redactor masks token-shaped fields
      // even if a future log statement includes them accidentally.
      const redacted = redactSensitive({
        token: newToken,
        note: 'ok',
        nested: { authorization: `Bearer ${newToken}` },
      }) as { token: string; nested: { authorization: string } };
      expect(redacted.token).toBe('[REDACTED]');
      expect(redacted.nested.authorization).toBe('[REDACTED]');
      expect(JSON.stringify(redacted)).not.toContain(newToken);
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
