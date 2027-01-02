import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, makeTestApp, type TestContext } from '../helpers/makeApp.js';

interface World {
  ctx: TestContext;
  platform: { token: string; userId: string };
  applicant: { token: string; userId: string };
  other: { token: string; userId: string };
  doctor: { token: string; userId: string };
  hospitalAdmin: { token: string; userId: string; hospitalId: string };
}

async function world(): Promise<World> {
  const ctx = makeTestApp();
  const seededHospital = ctx.repo.seedHospital({
    name: 'Seeded General',
    slug: 'seeded-general',
    organizationType: 'GENERAL_HOSPITAL',
  });

  const platform = await ctx.syncUser({
    uid: 'uid-platform',
    email: 'platform@vozavira.example',
    verified: true,
    name: 'Platform Op',
  });
  await ctx.repo.grantPlatformRole(platform.profile.id as string, 'PLATFORM_ADMIN', null);

  const applicant = await ctx.syncUser({
    uid: 'uid-applicant',
    email: 'applicant@example.com',
    verified: true,
    name: 'Ada Applicant',
  });
  const other = await ctx.syncUser({
    uid: 'uid-other',
    email: 'other@example.com',
    verified: true,
    name: 'Otto Other',
  });
  const doctor = await ctx.syncUser({
    uid: 'uid-doctor',
    email: 'doctor@seeded.example',
    verified: true,
    name: 'Dr Ded',
  });
  const hospitalAdmin = await ctx.syncUser({
    uid: 'uid-hospital-admin',
    email: 'admin@seeded.example',
    verified: true,
    name: 'Hana Admin',
  });
  await ctx.repo.createMembership({
    userId: doctor.profile.id as string,
    hospitalId: seededHospital.id,
    role: 'DOCTOR',
  });
  await ctx.repo.createMembership({
    userId: hospitalAdmin.profile.id as string,
    hospitalId: seededHospital.id,
    role: 'HOSPITAL_ADMIN',
  });

  return {
    ctx,
    platform: { token: platform.token, userId: platform.profile.id as string },
    applicant: { token: applicant.token, userId: applicant.profile.id as string },
    other: { token: other.token, userId: other.profile.id as string },
    doctor: { token: doctor.token, userId: doctor.profile.id as string },
    hospitalAdmin: {
      token: hospitalAdmin.token,
      userId: hospitalAdmin.profile.id as string,
      hospitalId: seededHospital.id,
    },
  };
}

const COMPLETE = {
  organizationName: 'Test Hospital Alpha',
  organizationType: 'GENERAL_HOSPITAL',
  contactPersonName: 'Ada Applicant',
  contactEmail: 'contact@alpha.example',
  contactPhone: '+91 90000 11111',
  addressLine1: '1 Alpha Street',
  addressLine2: 'Block A',
  city: 'Chennai',
  stateRegion: 'Tamil Nadu',
  postalCode: '600001',
  country: 'India',
  timeZone: 'Asia/Kolkata',
  website: 'https://alpha.example',
  registrationReference: 'TN-REG-ALPHA-1',
  description: 'Synthetic test hospital.',
} as const;

async function createDraft(
  w: World,
  overrides: Record<string, unknown> = {},
  token: string = w.applicant.token,
) {
  const res = await request(w.ctx.app)
    .post('/api/v1/hospital-applications')
    .set('Authorization', bearer(token))
    .send({ ...COMPLETE, ...overrides });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as {
    id: string;
    version: number;
    status: string;
    organizationName: string;
  };
}

async function submitApplication(w: World, id: string, version: number, token?: string) {
  return request(w.ctx.app)
    .post(`/api/v1/hospital-applications/${id}/submit`)
    .set('Authorization', bearer(token ?? w.applicant.token))
    .send({ expectedVersion: version, confirmAuthority: true, acknowledgePrivacy: true });
}

async function submittedApplication(w: World, overrides: Record<string, unknown> = {}) {
  const draft = await createDraft(w, overrides);
  const submitted = await submitApplication(w, draft.id, draft.version);
  expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
  return submitted.body.data as { id: string; version: number; status: string };
}

async function underReviewApplication(w: World, overrides: Record<string, unknown> = {}) {
  const submitted = await submittedApplication(w, overrides);
  const begun = await request(w.ctx.app)
    .post(`/api/v1/admin/hospital-applications/${submitted.id}/begin-review`)
    .set('Authorization', bearer(w.platform.token))
    .send({ expectedVersion: submitted.version });
  expect(begun.status, JSON.stringify(begun.body)).toBe(200);
  return begun.body.data as { id: string; version: number; status: string };
}

async function approve(w: World, id: string, version: number) {
  return request(w.ctx.app)
    .post(`/api/v1/admin/hospital-applications/${id}/approve`)
    .set('Authorization', bearer(w.platform.token))
    .send({ expectedVersion: version });
}

describe('hospital onboarding applications (applicant surface)', () => {
  it('creates a draft, patches it, and lists it — persisted server-side', async () => {
    const w = await world();
    const draft = await createDraft(w, {
      organizationName: 'Partial Care',
      contactEmail: undefined,
    });
    expect(draft.status).toBe('DRAFT');
    expect(draft.version).toBe(1);

    const patched = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, city: 'Madurai', contactEmail: 'hello@partial.example' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.data.version).toBe(2);
    expect(patched.body.data.city).toBe('Madurai');

    const mine = await request(w.ctx.app)
      .get('/api/v1/hospital-applications/mine')
      .set('Authorization', bearer(w.applicant.token));
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((a: { id: string }) => a.id)).toEqual([draft.id]);

    const detail = await request(w.ctx.app)
      .get(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(detail.status).toBe(200);
    expect(detail.body.data.events).toHaveLength(1);
    expect(detail.body.data.events[0].newStatus).toBe('DRAFT');
  });

  it('rejects submit of an incomplete draft with field-level validation details', async () => {
    const w = await world();
    const res = await request(w.ctx.app)
      .post('/api/v1/hospital-applications')
      .set('Authorization', bearer(w.applicant.token))
      .send({ organizationName: 'Bare Bones Care', organizationType: 'INDEPENDENT_CLINIC' });
    expect(res.status).toBe(201);
    const submitted = await submitApplication(w, res.body.data.id, 1);
    expect(submitted.status).toBe(400);
    expect(submitted.body.error.code).toBe('VALIDATION_FAILED');
    const paths = (submitted.body.error.details as Array<{ path: string }>).map((d) => d.path);
    expect(paths).toContain('contactEmail');
    expect(paths).toContain('addressLine1');
    expect(paths).toContain('timeZone');
  });

  it('ownership: another user cannot read, edit, submit or withdraw the application (404)', async () => {
    const w = await world();
    const draft = await createDraft(w);

    const read = await request(w.ctx.app)
      .get(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.other.token));
    expect(read.status).toBe(404);
    expect(read.body.error.code).toBe('APPLICATION_NOT_FOUND');

    const patch = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.other.token))
      .send({ expectedVersion: 1, city: 'Hijacked' });
    expect(patch.status).toBe(404);

    const submit = await submitApplication(w, draft.id, 1, w.other.token);
    expect(submit.status).toBe(404);

    const withdraw = await request(w.ctx.app)
      .post(`/api/v1/hospital-applications/${draft.id}/withdraw`)
      .set('Authorization', bearer(w.other.token))
      .send({ expectedVersion: 1 });
    expect(withdraw.status).toBe(404);

    const mine = await request(w.ctx.app)
      .get('/api/v1/hospital-applications/mine')
      .set('Authorization', bearer(w.other.token));
    expect(mine.body.data).toEqual([]);

    // Unchanged by the attack attempts.
    const after = await w.ctx.repo.findApplicationById(draft.id);
    expect(after?.status).toBe('DRAFT');
    expect(after?.city).toBe('Chennai');
  });

  it('mass assignment: applicants cannot smuggle status/reviewer/hospital fields', async () => {
    const w = await world();
    const smuggledCreate = await request(w.ctx.app)
      .post('/api/v1/hospital-applications')
      .set('Authorization', bearer(w.applicant.token))
      .send({ ...COMPLETE, status: 'APPROVED' });
    expect(smuggledCreate.status).toBe(400);

    const draft = await createDraft(w);
    const smuggledPatch = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, reviewerId: w.applicant.userId, createdHospitalId: 'x' });
    expect(smuggledPatch.status).toBe(400);

    const noConfirm = await request(w.ctx.app)
      .post(`/api/v1/hospital-applications/${draft.id}/submit`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, confirmAuthority: false, acknowledgePrivacy: true });
    expect(noConfirm.status).toBe(400);
  });

  it('stale expectedVersion conflicts on patch and submit (409)', async () => {
    const w = await world();
    const draft = await createDraft(w);
    const patched = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, city: 'Salem' });
    expect(patched.status).toBe(200);

    const stalePatch = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${draft.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, city: 'Trichy' });
    expect(stalePatch.status).toBe(409);
    expect(stalePatch.body.error.code).toBe('APPLICATION_VERSION_CONFLICT');

    const staleSubmit = await submitApplication(w, draft.id, 1);
    expect(staleSubmit.status).toBe(409);
    expect(staleSubmit.body.error.code).toBe('APPLICATION_VERSION_CONFLICT');
  });

  it('duplicate submission is rejected — no double-submit from SUBMITTED', async () => {
    const w = await world();
    const submitted = await submittedApplication(w);
    const again = await submitApplication(w, submitted.id, submitted.version);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_APPLICATION_TRANSITION');
    expect((await w.ctx.repo.findApplicationById(submitted.id))?.status).toBe('SUBMITTED');
    const revisions = await w.ctx.repo.listApplicationRevisions(submitted.id);
    expect(revisions).toHaveLength(1);
  });

  it('unverified users cannot create applications', async () => {
    const w = await world();
    const unverified = await w.ctx.syncUser({
      uid: 'uid-unverified-applicant',
      email: 'unv@example.com',
      verified: false,
      name: 'Uma Unverified',
    });
    const res = await request(w.ctx.app)
      .post('/api/v1/hospital-applications')
      .set('Authorization', bearer(unverified.token))
      .send({ ...COMPLETE });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('withdraw works from DRAFT; terminal states reject every further transition', async () => {
    const w = await world();
    const draft = await createDraft(w);
    const withdrawn = await request(w.ctx.app)
      .post(`/api/v1/hospital-applications/${draft.id}/withdraw`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: 1, reason: 'Applied elsewhere instead' });
    expect(withdrawn.status, JSON.stringify(withdrawn.body)).toBe(200);
    expect(withdrawn.body.data.status).toBe('WITHDRAWN');

    const resubmit = await submitApplication(w, draft.id, 2);
    expect(resubmit.status).toBe(409);
    expect(resubmit.body.error.code).toBe('INVALID_APPLICATION_TRANSITION');
  });
});

describe('platform review workflow', () => {
  it('non-platform roles cannot list, review or approve applications', async () => {
    const w = await world();
    const submitted = await submittedApplication(w);
    for (const token of [w.applicant.token, w.doctor.token, w.hospitalAdmin.token]) {
      const list = await request(w.ctx.app)
        .get('/api/v1/admin/hospital-applications')
        .set('Authorization', bearer(token));
      expect(list.status).toBe(403);
      const approveRes = await request(w.ctx.app)
        .post(`/api/v1/admin/hospital-applications/${submitted.id}/approve`)
        .set('Authorization', bearer(token))
        .send({ expectedVersion: submitted.version });
      expect(approveRes.status).toBe(403);
    }
    // Applicant cannot approve their own application specifically.
    const own = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${submitted.id}/approve`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: submitted.version });
    expect(own.status).toBe(403);
    expect((await w.ctx.repo.findApplicationById(submitted.id))?.status).toBe('SUBMITTED');
  });

  it('full changes-requested loop preserves revisions and hides internal notes from applicants', async () => {
    const w = await world();
    const underReview = await underReviewApplication(w);

    const tooShort = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${underReview.id}/request-changes`)
      .set('Authorization', bearer(w.platform.token))
      .send({ expectedVersion: underReview.version, message: 'fix it' });
    expect(tooShort.status).toBe(400);

    const changed = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${underReview.id}/request-changes`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        expectedVersion: underReview.version,
        message: 'Please correct the postal code and add address line 2.',
        internalNote: 'OPS-ONLY: verify phone ownership before approval.',
      });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.data.status).toBe('CHANGES_REQUESTED');

    // Applicant sees the message but NEVER the internal note.
    const applicantView = await request(w.ctx.app)
      .get(`/api/v1/hospital-applications/${underReview.id}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(applicantView.status).toBe(200);
    expect(JSON.stringify(applicantView.body)).not.toContain('OPS-ONLY');
    const messages = applicantView.body.data.events.map(
      (e: { message: string | null }) => e.message,
    );
    expect(messages).toContain('Please correct the postal code and add address line 2.');

    // Admin detail does carry the internal note (labelled operational data).
    const adminView = await request(w.ctx.app)
      .get(`/api/v1/admin/hospital-applications/${underReview.id}`)
      .set('Authorization', bearer(w.platform.token));
    expect(JSON.stringify(adminView.body)).toContain('OPS-ONLY');
    expect(JSON.stringify(adminView.body)).not.toContain('uid-applicant');

    // Applicant edits and resubmits; a second revision snapshot is stored.
    const edited = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${underReview.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: changed.body.data.version, postalCode: '600002' });
    expect(edited.status).toBe(200);
    const resubmitted = await submitApplication(w, underReview.id, edited.body.data.version);
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body.data.status).toBe('SUBMITTED');

    const revisions = await w.ctx.repo.listApplicationRevisions(underReview.id);
    expect(revisions.map((r) => r.revisionNumber)).toEqual([1, 2]);
    expect(revisions[0]?.postalCode).toBe('600001');
    expect(revisions[1]?.postalCode).toBe('600002');
  });

  it('editing is blocked while SUBMITTED or UNDER_REVIEW', async () => {
    const w = await world();
    const submitted = await submittedApplication(w);
    const patchSubmitted = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${submitted.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: submitted.version, city: 'Nowhere' });
    expect(patchSubmitted.status).toBe(409);
    expect(patchSubmitted.body.error.code).toBe('APPLICATION_NOT_EDITABLE');

    const begun = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${submitted.id}/begin-review`)
      .set('Authorization', bearer(w.platform.token))
      .send({ expectedVersion: submitted.version });
    const patchReview = await request(w.ctx.app)
      .patch(`/api/v1/hospital-applications/${submitted.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ expectedVersion: begun.body.data.version, city: 'Nowhere' });
    expect(patchReview.status).toBe(409);
    expect(patchReview.body.error.code).toBe('APPLICATION_NOT_EDITABLE');
  });

  it('rejection requires a reason, is visible to the applicant, and creates nothing', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);

    const tooShort = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${underReview.id}/reject`)
      .set('Authorization', bearer(w.platform.token))
      .send({ expectedVersion: underReview.version, reason: 'no' });
    expect(tooShort.status).toBe(400);

    const rejected = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${underReview.id}/reject`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        expectedVersion: underReview.version,
        reason: 'Organization details could not be corroborated.',
      });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe('REJECTED');
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore);

    const applicantView = await request(w.ctx.app)
      .get(`/api/v1/hospital-applications/${underReview.id}`)
      .set('Authorization', bearer(w.applicant.token));
    const messages = applicantView.body.data.events.map(
      (e: { message: string | null }) => e.message,
    );
    expect(messages).toContain('Organization details could not be corroborated.');

    const beginAgain = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${underReview.id}/begin-review`)
      .set('Authorization', bearer(w.platform.token))
      .send({ expectedVersion: rejected.body.data.version });
    expect(beginAgain.status).toBe(409);
    expect(beginAgain.body.error.code).toBe('INVALID_APPLICATION_TRANSITION');
  });

  it('admin directory supports status/search filters and live stats counts', async () => {
    const w = await world();
    await submittedApplication(w, {
      organizationName: 'Filterable Hospital',
      registrationReference: undefined,
    });
    await createDraft(w, { organizationName: 'Draft Only Clinic' });

    const stats = await request(w.ctx.app)
      .get('/api/v1/admin/hospital-applications/stats')
      .set('Authorization', bearer(w.platform.token));
    expect(stats.status).toBe(200);
    expect(stats.body.data).toMatchObject({ total: 2, submitted: 1, draft: 1 });

    const filtered = await request(w.ctx.app)
      .get('/api/v1/admin/hospital-applications?status=SUBMITTED&search=Filterable')
      .set('Authorization', bearer(w.platform.token));
    expect(filtered.status).toBe(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.meta.total).toBe(1);

    const byType = await request(w.ctx.app)
      .get('/api/v1/admin/hospital-applications?organizationType=DENTAL_CLINIC')
      .set('Authorization', bearer(w.platform.token));
    expect(byType.body.data).toEqual([]);
  });

  it('platform admin cannot review or approve their OWN application; a second platform admin can', async () => {
    const w = await world();
    const officer2 = await w.ctx.syncUser({
      uid: 'uid-platform-2',
      email: 'officer2@vozavira.example',
      verified: true,
      name: 'Officer Two',
    });
    await w.ctx.repo.grantPlatformRole(officer2.profile.id as string, 'PLATFORM_ADMIN', null);

    // The platform admin applies as an ordinary verified user (PATIENT baseline).
    const draft = await createDraft(
      w,
      { organizationName: 'Self Review Hospital', registrationReference: 'TN-SELF-1' },
      w.platform.token,
    );
    const submitted = await submitApplication(w, draft.id, draft.version, w.platform.token);
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    const v = submitted.body.data.version as number;

    const selfAttempt = (path: string, body: Record<string, unknown>) =>
      request(w.ctx.app)
        .post(`/api/v1/admin/hospital-applications/${draft.id}/${path}`)
        .set('Authorization', bearer(w.platform.token))
        .send(body);

    const beginSelf = await selfAttempt('begin-review', { expectedVersion: v });
    expect(beginSelf.status).toBe(403);
    expect(beginSelf.body.error.code).toBe('APPLICATION_ACCESS_DENIED');

    const approveSelf = await selfAttempt('approve', { expectedVersion: v });
    expect(approveSelf.status).toBe(403);
    expect(approveSelf.body.error.code).toBe('APPLICATION_ACCESS_DENIED');

    // Blocked attempts left the application untouched.
    expect((await w.ctx.repo.findApplicationById(draft.id))?.status).toBe('SUBMITTED');

    // A second platform admin drives the flow.
    const begun = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${draft.id}/begin-review`)
      .set('Authorization', bearer(officer2.token))
      .send({ expectedVersion: v });
    expect(begun.status, JSON.stringify(begun.body)).toBe(200);

    // The applicant-officer still cannot reject/request-changes their own application.
    const rejectSelf = await selfAttempt('reject', {
      expectedVersion: begun.body.data.version,
      reason: 'Self-rejection attempt with sufficient length.',
    });
    expect(rejectSelf.status).toBe(403);
    const changesSelf = await selfAttempt('request-changes', {
      expectedVersion: begun.body.data.version,
      message: 'Self-requested changes with sufficient length.',
    });
    expect(changesSelf.status).toBe(403);
    expect((await w.ctx.repo.findApplicationById(draft.id))?.status).toBe('UNDER_REVIEW');

    const approved = await request(w.ctx.app)
      .post(`/api/v1/admin/hospital-applications/${draft.id}/approve`)
      .set('Authorization', bearer(officer2.token))
      .send({ expectedVersion: begun.body.data.version });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data.hospital.status).toBe('ACTIVE');
  });
});

describe('transactional approval provisioning', () => {
  it('creates exactly one hospital + one initial administrator and keeps the patient account', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);

    const approved = await approve(w, underReview.id, underReview.version);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data.application.status).toBe('APPROVED');
    expect(approved.body.data.alreadyApproved).toBe(false);
    const hospitalId = approved.body.data.hospital.id as string;
    expect(approved.body.data.hospital.status).toBe('ACTIVE');
    expect(approved.body.data.hospital.slug).toBe('test-hospital-alpha');
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore + 1);

    const memberships = [...w.ctx.repo.memberships.values()].filter(
      (m) => m.hospitalId === hospitalId,
    );
    expect(memberships).toHaveLength(1);
    expect(memberships[0]).toMatchObject({
      userId: w.applicant.userId,
      role: 'HOSPITAL_ADMIN',
      status: 'ACTIVE',
    });

    // Patient baseline intact; hospital admin role added.
    const me = await request(w.ctx.app)
      .get('/api/v1/auth/me')
      .set('Authorization', bearer(w.applicant.token));
    expect(me.body.data.effectiveRoles).toContain('PATIENT');
    expect(me.body.data.effectiveRoles).toContain('HOSPITAL_ADMIN');

    // Applicant can immediately use the hospital workspace.
    const hospital = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${hospitalId}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(hospital.status).toBe(200);
    const patched = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${hospitalId}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ name: 'Test Hospital Alpha Renamed' });
    expect(patched.status).toBe(200);

    // Required audit + lifecycle history exist.
    expect(
      w.ctx.repo.auditLogs.some(
        (a) =>
          a.action === 'hospital.application.approve' &&
          a.hospitalId === hospitalId &&
          a.outcome === 'SUCCESS',
      ),
    ).toBe(true);
    const lifecycle = await w.ctx.repo.listLifecycleEvents(hospitalId, { skip: 0, take: 10 });
    expect(lifecycle.items.map((e) => e.newStatus)).toEqual(['ACTIVE']);
  });

  it('repeated approval is idempotent — never duplicates hospital or membership', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);
    const first = await approve(w, underReview.id, underReview.version);
    expect(first.status).toBe(200);

    const second = await approve(w, underReview.id, first.body.data.application.version);
    expect(second.status).toBe(200);
    expect(second.body.data.alreadyApproved).toBe(true);
    expect(second.body.data.hospital.id).toBe(first.body.data.hospital.id);
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore + 1);
    const memberships = [...w.ctx.repo.memberships.values()].filter(
      (m) => m.hospitalId === first.body.data.hospital.id,
    );
    expect(memberships).toHaveLength(1);
  });

  it('concurrent approvals collapse to one hospital; approve-vs-reject race ends consistent', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);

    const [a, b] = await Promise.all([
      approve(w, underReview.id, underReview.version),
      approve(w, underReview.id, underReview.version),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 200]);
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore + 1);
    const finalApp = await w.ctx.repo.findApplicationById(underReview.id);
    expect(finalApp?.status).toBe('APPROVED');
    expect(finalApp?.createdHospitalId).toBeTruthy();

    // Approve racing reject on another application.
    const second = await underReviewApplication(w, {
      organizationName: 'Race Hospital',
      registrationReference: 'TN-REG-RACE-1',
    });
    const hospitalsMid = w.ctx.repo.hospitals.size;
    const results = await Promise.all([
      approve(w, second.id, second.version),
      request(w.ctx.app)
        .post(`/api/v1/admin/hospital-applications/${second.id}/reject`)
        .set('Authorization', bearer(w.platform.token))
        .send({ expectedVersion: second.version, reason: 'Racing rejection reason here.' }),
    ]);
    const statuses = results.map((r) => r.status);
    // Exactly one winner; the loser gets a conflict (or idempotent 200 only for approve-vs-approve).
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(1);
    const finalSecond = await w.ctx.repo.findApplicationById(second.id);
    if (finalSecond?.status === 'APPROVED') {
      expect(w.ctx.repo.hospitals.size).toBe(hospitalsMid + 1);
      expect(finalSecond.createdHospitalId).toBeTruthy();
    } else {
      expect(finalSecond?.status).toBe('REJECTED');
      expect(w.ctx.repo.hospitals.size).toBe(hospitalsMid);
      expect(finalSecond?.createdHospitalId).toBeNull();
    }
  });

  it('rolls back completely when the required audit write fails', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const membershipsBefore = w.ctx.repo.memberships.size;
    const underReview = await underReviewApplication(w);

    w.ctx.repo.failNextTransactionalAudit = true;
    const failed = await approve(w, underReview.id, underReview.version);
    expect(failed.status).toBe(500);

    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore);
    expect(w.ctx.repo.memberships.size).toBe(membershipsBefore);
    const after = await w.ctx.repo.findApplicationById(underReview.id);
    expect(after?.status).toBe('UNDER_REVIEW');
    expect(after?.createdHospitalId).toBeNull();
  });

  it('rolls back hospital creation when membership creation fails', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);
    w.ctx.repo.failNextMembershipCreate = true;
    const failed = await approve(w, underReview.id, underReview.version);
    expect(failed.status).toBe(500);
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore);
    expect((await w.ctx.repo.findApplicationById(underReview.id))?.status).toBe('UNDER_REVIEW');
  });

  it('ineligible (suspended) applicant cannot be provisioned', async () => {
    const w = await world();
    const hospitalsBefore = w.ctx.repo.hospitals.size;
    const underReview = await underReviewApplication(w);
    w.ctx.repo.forceUserStatus(w.applicant.userId, 'SUSPENDED');
    const failed = await approve(w, underReview.id, underReview.version);
    expect(failed.status).toBe(409);
    expect(failed.body.error.code).toBe('ACCOUNT_INACTIVE');
    expect(w.ctx.repo.hospitals.size).toBe(hospitalsBefore);
    expect((await w.ctx.repo.findApplicationById(underReview.id))?.status).toBe('UNDER_REVIEW');
  });

  it('duplicate registration reference conflicts; duplicate names get unique slugs', async () => {
    const w = await world();
    const first = await underReviewApplication(w, { registrationReference: 'TN-DUP-1' });
    const firstApproval = await approve(w, first.id, first.version);
    expect(firstApproval.status).toBe(200);

    const second = await underReviewApplication(w, {
      organizationName: 'Test Hospital Alpha',
      registrationReference: 'TN-DUP-1',
    });
    const dup = await approve(w, second.id, second.version);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('HOSPITAL_DUPLICATE_CONFLICT');
    expect((await w.ctx.repo.findApplicationById(second.id))?.status).toBe('UNDER_REVIEW');

    // Same name, different applicant + reference → unique slug, no conflict.
    const twin = await underReviewApplication(w, {
      registrationReference: 'TN-DUP-2',
    });
    const twinApproval = await approve(w, twin.id, twin.version);
    expect(twinApproval.status).toBe(200);
    expect(twinApproval.body.data.hospital.slug).toBe('test-hospital-alpha-2');
  });

  it('approval from SUBMITTED (skipping review) is an invalid transition', async () => {
    const w = await world();
    const submitted = await submittedApplication(w);
    const res = await approve(w, submitted.id, submitted.version);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_APPLICATION_TRANSITION');
  });
});

describe('hospital lifecycle management', () => {
  async function provisionedHospital(w: World) {
    const underReview = await underReviewApplication(w);
    const approved = await approve(w, underReview.id, underReview.version);
    expect(approved.status).toBe(200);
    return approved.body.data.hospital as { id: string; lifecycleVersion: number; status: string };
  }

  const suspend = (
    w: World,
    hospitalId: string,
    version: number,
    reason = 'Suspended pending document checks.',
  ) =>
    request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospitalId}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({ targetStatus: 'SUSPENDED', reason, expectedVersion: version });

  it('suspension immediately denies member access but preserves the other hospital and patient workspace', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);
    // Give the applicant a DOCTOR membership in the seeded hospital too.
    await w.ctx.repo.createMembership({
      userId: w.applicant.userId,
      hospitalId: w.hospitalAdmin.hospitalId,
      role: 'DOCTOR',
    });

    const suspended = await suspend(w, hospital.id, hospital.lifecycleVersion);
    expect(suspended.status, JSON.stringify(suspended.body)).toBe(200);
    expect(suspended.body.data.status).toBe('SUSPENDED');
    expect(suspended.body.data.lifecycleVersion).toBe(hospital.lifecycleVersion + 1);

    // Existing session: hospital-scopedmember calls now denied with the specific code.
    const memberGet = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(memberGet.status).toBe(403);
    expect(memberGet.body.error.code).toBe('HOSPITAL_SUSPENDED');

    const memberPatch = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ name: 'Sneaky Rename' });
    expect(memberPatch.status).toBe(403);
    expect(memberPatch.body.error.code).toBe('HOSPITAL_SUSPENDED');

    // Unrelated active hospital remains available.
    const otherHospital = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalAdmin.hospitalId}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(otherHospital.status).toBe(200);

    // Personal patient functionality is unaffected.
    const profile = await request(w.ctx.app)
      .get('/api/v1/profile')
      .set('Authorization', bearer(w.applicant.token));
    expect(profile.status).toBe(200);

    // Platform inspection still permitted; platform profile-write bypass is NOT.
    const inspect = await request(w.ctx.app)
      .get(`/api/v1/admin/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.platform.token));
    expect(inspect.status).toBe(200);
    const platformPatch = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.platform.token))
      .send({ name: 'Platform Rename' });
    expect(platformPatch.status).toBe(403);
    expect(platformPatch.body.error.code).toBe('HOSPITAL_SUSPENDED');
  });

  it('reactivation restores eligible access; suspended memberships stay suspended', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);
    const membership = [...w.ctx.repo.memberships.values()].find(
      (m) => m.hospitalId === hospital.id,
    )!;
    w.ctx.repo.forceMembershipStatus(membership.id, 'SUSPENDED');

    const suspended = await suspend(w, hospital.id, hospital.lifecycleVersion);
    expect(suspended.status).toBe(200);

    // Reactivation needs an eligible ACTIVE admin — the only one is suspended.
    const blocked = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Reactivating after checks completed.',
        expectedVersion: suspended.body.data.lifecycleVersion,
      });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('HOSPITAL_ADMIN_REQUIRED');

    w.ctx.repo.forceMembershipStatus(membership.id, 'ACTIVE');
    const reactivated = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Reactivating after checks completed.',
        expectedVersion: suspended.body.data.lifecycleVersion,
      });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.status).toBe('ACTIVE');

    // Access restored for the (still ACTIVE) membership.
    const get = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(get.status).toBe(200);

    // Lifecycle history carries both transitions with reasons.
    const history = await request(w.ctx.app)
      .get(`/api/v1/admin/hospitals/${hospital.id}/lifecycle`)
      .set('Authorization', bearer(w.platform.token));
    const pairs = history.body.data.map(
      (e: { previousStatus: string; newStatus: string }) => `${e.previousStatus}->${e.newStatus}`,
    );
    expect(pairs).toContain('ACTIVE->SUSPENDED');
    expect(pairs).toContain('SUSPENDED->ACTIVE');
  });

  it('disabled hospitals deny member operations and profile mutations; recovery requires eligibility', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);
    const disabled = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'DISABLED',
        reason: 'Organization closed pending investigation.',
        expectedVersion: hospital.lifecycleVersion,
      });
    expect(disabled.status).toBe(200);

    const memberGet = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(memberGet.status).toBe(403);
    expect(memberGet.body.error.code).toBe('HOSPITAL_DISABLED');

    const memberPatch = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ name: 'Reopen Myself' });
    expect(memberPatch.status).toBe(403);
    expect(memberPatch.body.error.code).toBe('HOSPITAL_DISABLED');

    // Hospital admin cannot change lifecycle status.
    const asHospitalAdmin = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.applicant.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Let us back in please right now.',
        expectedVersion: disabled.body.data.lifecycleVersion,
      });
    expect(asHospitalAdmin.status).toBe(403);

    // DISABLED -> SUSPENDED is not an allowed transition.
    const invalid = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'SUSPENDED',
        reason: 'Trying an invalid lifecycle path.',
        expectedVersion: disabled.body.data.lifecycleVersion,
      });
    expect(invalid.status).toBe(409);
    expect(invalid.body.error.code).toBe('INVALID_HOSPITAL_TRANSITION');

    // Recovery works (admin still eligible) and is recorded.
    const recovered = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Recovery approved after full review.',
        expectedVersion: disabled.body.data.lifecycleVersion,
      });
    expect(recovered.status).toBe(200);
    expect(recovered.body.data.status).toBe('ACTIVE');
  });

  it('lifecycle validation: stale version, short reason, same-state and mass-assignment rejected', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);

    const stale = await suspend(w, hospital.id, hospital.lifecycleVersion + 9);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('HOSPITAL_VERSION_CONFLICT');

    const shortReason = await suspend(w, hospital.id, hospital.lifecycleVersion, 'no');
    expect(shortReason.status).toBe(400);

    const sameState = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Trying to activate an active hospital.',
        expectedVersion: hospital.lifecycleVersion,
      });
    expect(sameState.status).toBe(409);
    expect(sameState.body.error.code).toBe('INVALID_HOSPITAL_TRANSITION');

    const massAssignment = await request(w.ctx.app)
      .patch(`/api/v1/hospitals/${hospital.id}`)
      .set('Authorization', bearer(w.applicant.token))
      .send({ status: 'DISABLED' });
    expect(massAssignment.status).toBe(400);

    // Hospital unchanged after all rejected attempts.
    const current = await w.ctx.repo.findHospitalById(hospital.id);
    expect(current?.status).toBe('ACTIVE');
    expect(current?.lifecycleVersion).toBe(hospital.lifecycleVersion);
  });

  it('concurrent lifecycle transitions: exactly one wins; audit failure rolls back', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);

    const [a, b] = await Promise.all([
      suspend(w, hospital.id, hospital.lifecycleVersion, 'First suspension reason here.'),
      request(w.ctx.app)
        .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
        .set('Authorization', bearer(w.platform.token))
        .send({
          targetStatus: 'DISABLED',
          reason: 'Competing disable reason here.',
          expectedVersion: hospital.lifecycleVersion,
        }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    const after = await w.ctx.repo.findHospitalById(hospital.id);
    expect(after?.lifecycleVersion).toBe(hospital.lifecycleVersion + 1);
    expect(['SUSPENDED', 'DISABLED']).toContain(after?.status);
    // Audit + lifecycle event agree with the persisted state (no partial writes).
    const audits = w.ctx.repo.auditLogs.filter(
      (x) => x.action === 'hospital.lifecycle.transition' && x.hospitalId === hospital.id,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.newState).toBe(after?.status);

    // Audit failure rolls the transition back entirely.
    const current = await w.ctx.repo.findHospitalById(hospital.id);
    w.ctx.repo.failNextTransactionalAudit = true;
    const failed = await request(w.ctx.app)
      .post(`/api/v1/admin/hospitals/${hospital.id}/lifecycle/transition`)
      .set('Authorization', bearer(w.platform.token))
      .send({
        targetStatus: 'ACTIVE',
        reason: 'Recovery attempt that must roll back.',
        expectedVersion: current!.lifecycleVersion,
      });
    expect(failed.status).toBe(500);
    const still = await w.ctx.repo.findHospitalById(hospital.id);
    expect(still?.status).toBe(current?.status);
    expect(still?.lifecycleVersion).toBe(current?.lifecycleVersion);
  });

  it('suspended/revoked membership in an ACTIVE hospital is denied; cross-tenant still blocked', async () => {
    const w = await world();
    const membership = [...w.ctx.repo.memberships.values()].find(
      (m) => m.hospitalId === w.hospitalAdmin.hospitalId && m.role === 'HOSPITAL_ADMIN',
    )!;
    w.ctx.repo.forceMembershipStatus(membership.id, 'SUSPENDED');
    const suspendedMember = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalAdmin.hospitalId}`)
      .set('Authorization', bearer(w.hospitalAdmin.token));
    // Denied 403 — route permission check runs before the tenant guard, so the
    // suspended membership yields FORBIDDEN here; MEMBERSHIP_INACTIVE surfaces
    // when the caller holds the permission via another active membership.
    expect(suspendedMember.status).toBe(403);
    expect(['FORBIDDEN', 'MEMBERSHIP_INACTIVE']).toContain(suspendedMember.body.error.code);

    w.ctx.repo.forceMembershipStatus(membership.id, 'REVOKED');
    const revokedMember = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalAdmin.hospitalId}`)
      .set('Authorization', bearer(w.hospitalAdmin.token));
    expect(revokedMember.status).toBe(403);
    expect(['FORBIDDEN', 'MEMBERSHIP_INACTIVE']).toContain(revokedMember.body.error.code);

    w.ctx.repo.forceMembershipStatus(membership.id, 'ACTIVE');
    const crossTenant = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalAdmin.hospitalId}`)
      .set('Authorization', bearer(w.doctor.token));
    // Doctor IS a member of seeded hospital, so use a foreign hospital instead:
    expect(crossTenant.status).toBe(200);
    const foreign = await request(w.ctx.app)
      .get(`/api/v1/hospitals/${w.hospitalAdmin.hospitalId}`)
      .set('Authorization', bearer(w.applicant.token));
    expect(foreign.status).toBe(403);
    // Permission check precedes the tenant guard on this route, so a
    // patient-only caller is stopped with FORBIDDEN before MEMBERSHIP_REQUIRED.
    expect(['FORBIDDEN', 'MEMBERSHIP_REQUIRED']).toContain(foreign.body.error.code);
  });

  it('admin hospital directory filters by lifecycle status after suspension', async () => {
    const w = await world();
    const hospital = await provisionedHospital(w);
    await suspend(w, hospital.id, hospital.lifecycleVersion);

    const filtered = await request(w.ctx.app)
      .get('/api/v1/admin/hospitals?status=SUSPENDED')
      .set('Authorization', bearer(w.platform.token));
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.map((h: { id: string }) => h.id)).toContain(hospital.id);
    expect(filtered.body.data.every((h: { status: string }) => h.status === 'SUSPENDED')).toBe(
      true,
    );
  });
});
