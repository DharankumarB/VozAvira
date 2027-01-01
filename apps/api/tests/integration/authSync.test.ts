import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeTestApp, UnconfiguredAuthVerifier } from '../helpers/makeApp.js';
import { tokenFor } from '../helpers/fakeAuth.js';

const alice = { uid: 'uid-alice', email: 'alice@test.io', verified: true, name: 'Alice Rao' };

describe('POST /auth/sync — identity provisioning', () => {
  it('creates a PATIENT-only identity on first sync and returns the authoritative profile', async () => {
    const { app } = makeTestApp();
    const { profile } = await makeTestAppSync(app, alice);
    expect(profile.email).toBe('alice@test.io');
    expect(profile.emailVerified).toBe(true);
    expect(profile.effectiveRoles).toEqual(['PATIENT']);
    expect(profile.platformRoles).toEqual([]);
    expect(profile.memberships).toEqual([]);
    expect(profile.accountStatus).toBe('ACTIVE');
  });

  it('is idempotent: repeated sync returns the same user and creates exactly one record', async () => {
    const ctx = makeTestApp();
    const first = await ctx.syncUser(alice);
    const second = await ctx.syncUser(alice);
    expect(second.profile.id).toBe(first.profile.id);
    expect(ctx.repo.users.size).toBe(1);
  });

  it('collapses concurrent first-sync requests onto a single identity', async () => {
    const { app, repo } = makeTestApp();
    const token = tokenFor(alice);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post('/api/v1/auth/sync').set('Authorization', `Bearer ${token}`).send({}),
      ),
    );
    for (const res of results) expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = new Set(results.map((r) => r.body.data.id));
    expect(ids.size).toBe(1);
    expect(repo.users.size).toBe(1);
  });

  it('ignores role-escalation fields smuggled in the request body (no self-promotion)', async () => {
    const { app } = makeTestApp();
    const token = tokenFor({
      uid: 'uid-mallory',
      email: 'mallory@test.io',
      verified: true,
      name: 'Mallory',
    });
    const res = await request(app)
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'PLATFORM_ADMIN', platformRoles: ['PLATFORM_ADMIN'], accountStatus: 'ACTIVE' });
    expect(res.status).toBe(200);
    expect(res.body.data.effectiveRoles).toEqual(['PATIENT']);
    expect(res.body.data.platformRoles).toEqual([]);
  });

  it('records an audit event for identity creation without tokens or payloads', async () => {
    const ctx = makeTestApp();
    await ctx.syncUser(alice);
    const entry = ctx.repo.auditLogs.find((a) => a.action === 'auth.sync.created');
    expect(entry).toBeTruthy();
    expect(JSON.stringify(entry)).not.toContain('fake.');
  });

  it('rejects invalid, expired and revoked tokens with distinct stable codes', async () => {
    const { app } = makeTestApp();
    const invalid = await request(app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer not-a-real-token')
      .send({});
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('TOKEN_INVALID');

    const expired = await request(app)
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${tokenFor({ ...alice, failure: 'expired' })}`)
      .send({});
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');

    const revoked = await request(app)
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${tokenFor({ ...alice, failure: 'revoked' })}`)
      .send({});
    expect(revoked.status).toBe(401);
    expect(revoked.body.error.code).toBe('TOKEN_REVOKED');
  });

  it('rejects requests without a bearer token', async () => {
    const { app } = makeTestApp();
    const res = await request(app).post('/api/v1/auth/sync').send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('fails closed with 503 when the identity provider is not configured', async () => {
    const { app } = makeTestApp({ verifier: new UnconfiguredAuthVerifier() });
    const res = await request(app)
      .post('/api/v1/auth/sync')
      .set('Authorization', 'Bearer anything')
      .send({});
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('GET /auth/me before sync returns USER_NOT_SYNCED (protected endpoints never auto-provision)', async () => {
    const { app } = makeTestApp();
    const token = tokenFor({ uid: 'uid-ghost', email: 'ghost@test.io', verified: true });
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('USER_NOT_SYNCED');
  });

  it('reflects emailVerified from the fresh token, not from stored state', async () => {
    const ctx = makeTestApp();
    await ctx.syncUser({ ...alice, verified: false });
    const verifiedToken = tokenFor({ ...alice, verified: true });
    const me = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verifiedToken}`);
    expect(me.body.data.emailVerified).toBe(true);
  });
});

async function makeTestAppSync(app: Parameters<typeof request>[0], payload: typeof alice) {
  const token = tokenFor(payload);
  const res = await request(app)
    .post('/api/v1/auth/sync')
    .set('Authorization', `Bearer ${token}`)
    .send({});
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { profile: res.body.data as Record<string, unknown>, token };
}
