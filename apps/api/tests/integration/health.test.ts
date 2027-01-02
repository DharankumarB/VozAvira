import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeTestApp } from '../helpers/makeApp.js';

describe('health & readiness', () => {
  it('GET /health is a liveness probe with a correlation id header', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.headers['x-correlation-id']).toBeTruthy();
  });

  it('GET /ready reports database connectivity', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ready', database: 'connected' });
  });

  it('unknown routes return the NOT_FOUND error envelope (never an HTML stack page)', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.correlationId).toBeTruthy();
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('echoes a well-formed client correlation id and mints one otherwise', async () => {
    const { app } = makeTestApp();
    const echoed = await request(app)
      .get('/api/v1/health')
      .set('x-correlation-id', 'corr-12345678');
    expect(echoed.headers['x-correlation-id']).toBe('corr-12345678');
    const minted = await request(app).get('/api/v1/health').set('x-correlation-id', '../not valid');
    expect(minted.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('malformed JSON bodies get a 400 VALIDATION_FAILED envelope', async () => {
    const { app, tokenFor } = makeTestApp();
    const token = tokenFor({ uid: 'u-json', email: 'json@test.io', verified: true });
    const res = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send('{"fullName": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('serves an OpenAPI document describing the implemented routes', async () => {
    const { app } = makeTestApp();
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    const paths = Object.keys(res.body.paths ?? {});
    for (const expected of [
      '/health',
      '/ready',
      '/auth/sync',
      '/auth/me',
      '/profile',
      '/preferences',
      '/hospitals/mine',
      '/hospitals/{hospitalId}',
      '/hospitals/{hospitalId}/staff',
      '/hospitals/{hospitalId}/departments',
      '/hospitals/{hospitalId}/departments/{id}',
      '/hospitals/{hospitalId}/departments/{id}/archive',
      '/hospitals/{hospitalId}/departments/{id}/restore',
      '/hospitals/{hospitalId}/staff/summary',
      '/hospitals/{hospitalId}/my-membership',
      '/hospitals/{hospitalId}/staff/{membershipId}',
      '/hospitals/{hospitalId}/staff/{membershipId}/departments',
      '/hospitals/{hospitalId}/staff/{membershipId}/suspend',
      '/hospitals/{hospitalId}/staff/{membershipId}/reactivate',
      '/hospitals/{hospitalId}/staff/{membershipId}/revoke',
      '/hospitals/{hospitalId}/staff-invitations',
      '/hospitals/{hospitalId}/staff-invitations/{invitationId}',
      '/hospitals/{hospitalId}/staff-invitations/{invitationId}/rotate',
      '/hospitals/{hospitalId}/staff-invitations/{invitationId}/revoke',
      '/staff-invitations/preview',
      '/staff-invitations/accept',
      '/staff-invitations/decline',
      '/hospitals/{hospitalId}/memberships',
      '/doctor/hospitals/{hospitalId}/profile',
      '/admin/overview',
      '/admin/hospitals',
      '/admin/users',
      '/admin/audit-logs',
      '/admin/system-health',
    ]) {
      expect(paths, `missing documented path ${expected}`).toContain(expected);
    }
  });
});
