import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, makeTestApp } from '../helpers/makeApp.js';

const user = { uid: 'uid-pat', email: 'pat@test.io', verified: true, name: 'Pat Example' };

describe('profile & preferences', () => {
  it('updates permitted fields and persists them across reads', async () => {
    const ctx = makeTestApp();
    const { token } = await ctx.syncUser(user);
    const patched = await request(ctx.app)
      .patch('/api/v1/profile')
      .set('Authorization', bearer(token))
      .send({ fullName: 'Pat Updated', phone: '+91 90000 11111', preferredLanguage: 'ta' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.data.fullName).toBe('Pat Updated');
    expect(patched.body.data.phone).toBe('+91 90000 11111');
    expect(patched.body.data.preferredLanguage).toBe('ta');

    const me = await request(ctx.app).get('/api/v1/auth/me').set('Authorization', bearer(token));
    expect(me.body.data.fullName).toBe('Pat Updated');
    expect(me.body.data.phone).toBe('+91 90000 11111');
  });

  it('rejects privileged-field mass assignment with 400 (role/status/firebaseUid/platformRoles)', async () => {
    const ctx = makeTestApp();
    const { token } = await ctx.syncUser(user);
    for (const body of [
      { role: 'PLATFORM_ADMIN' },
      { status: 'DISABLED' },
      { accountStatus: 'ACTIVE' },
      { firebaseUid: 'someone-else' },
      { platformRoles: ['PLATFORM_ADMIN'] },
      { email: 'attacker@test.io' },
      { fullName: 'Ok Name', memberships: [] },
    ]) {
      const res = await request(ctx.app)
        .patch('/api/v1/profile')
        .set('Authorization', bearer(token))
        .send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    const me = await request(ctx.app).get('/api/v1/auth/me').set('Authorization', bearer(token));
    expect(me.body.data.effectiveRoles).toEqual(['PATIENT']);
    expect(me.body.data.email).toBe('pat@test.io');
  });

  it('rejects empty bodies and malformed values', async () => {
    const ctx = makeTestApp();
    const { token } = await ctx.syncUser(user);
    const empty = await request(ctx.app)
      .patch('/api/v1/profile')
      .set('Authorization', bearer(token))
      .send({});
    expect(empty.status).toBe(400);
    const badPhone = await request(ctx.app)
      .patch('/api/v1/profile')
      .set('Authorization', bearer(token))
      .send({ phone: 'call-me-maybe' });
    expect(badPhone.status).toBe(400);
    const shortName = await request(ctx.app)
      .patch('/api/v1/profile')
      .set('Authorization', bearer(token))
      .send({ fullName: 'x' });
    expect(shortName.status).toBe(400);
  });

  it('updates and returns preferences, rejecting unknown themes and fields', async () => {
    const ctx = makeTestApp();
    const { token } = await ctx.syncUser(user);
    const patched = await request(ctx.app)
      .patch('/api/v1/preferences')
      .set('Authorization', bearer(token))
      .send({ theme: 'DARK', emailNotifications: false, preferredLanguage: 'hi' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.data).toMatchObject({
      theme: 'DARK',
      emailNotifications: false,
      preferredLanguage: 'hi',
    });

    const fetched = await request(ctx.app)
      .get('/api/v1/preferences')
      .set('Authorization', bearer(token));
    expect(fetched.body.data.theme).toBe('DARK');

    const bad = await request(ctx.app)
      .patch('/api/v1/preferences')
      .set('Authorization', bearer(token))
      .send({ theme: 'NEON' });
    expect(bad.status).toBe(400);
    const sneaky = await request(ctx.app)
      .patch('/api/v1/preferences')
      .set('Authorization', bearer(token))
      .send({ userId: 'victim' });
    expect(sneaky.status).toBe(400);
  });

  it('requires authentication for profile endpoints', async () => {
    const ctx = makeTestApp();
    const res = await request(ctx.app).get('/api/v1/profile');
    expect(res.status).toBe(401);
  });

  it('DISABLED accounts can still call /auth/me (to render the disabled page) but nothing else', async () => {
    const ctx = makeTestApp();
    const { profile, token } = await ctx.syncUser(user);
    ctx.repo.forceUserStatus(profile.id as string, 'DISABLED');

    const me = await request(ctx.app).get('/api/v1/auth/me').set('Authorization', bearer(token));
    expect(me.status).toBe(200);
    expect(me.body.data.accountStatus).toBe('DISABLED');

    const profileRes = await request(ctx.app)
      .get('/api/v1/profile')
      .set('Authorization', bearer(token));
    expect(profileRes.status).toBe(403);
    expect(profileRes.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('SUSPENDED accounts keep personal profile access but lose hospital surfaces', async () => {
    const ctx = makeTestApp();
    const { profile, token } = await ctx.syncUser(user);
    ctx.repo.forceUserStatus(profile.id as string, 'SUSPENDED');

    const patched = await request(ctx.app)
      .patch('/api/v1/profile')
      .set('Authorization', bearer(token))
      .send({ fullName: 'Still Me' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);

    const mine = await request(ctx.app)
      .get('/api/v1/hospitals/mine')
      .set('Authorization', bearer(token));
    expect(mine.status).toBe(403);
    expect(mine.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });
});
