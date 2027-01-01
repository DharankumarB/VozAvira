import { describe, expect, it } from 'vitest';
import { redactSensitive } from '../../src/utils/logger.js';

describe('sensitive-data redaction', () => {
  it('redacts password/token/authorization/secret keys at any depth', () => {
    const input = {
      user: 'a@test.io',
      password: 'hunter2',
      nested: { idToken: 'abc.def', profile: { apiKey: 'xyz', note: 'keep' } },
      Authorization: 'Bearer secret',
      refreshToken: 'r1',
      list: [{ secret: 's' }, { ok: 1 }],
    };
    const out = redactSensitive(input) as typeof input;
    expect(out.password).toBe('[REDACTED]');
    expect(out.nested.idToken).toBe('[REDACTED]');
    expect(out.nested.profile.apiKey).toBe('[REDACTED]');
    expect(out.nested.profile.note).toBe('keep');
    expect(out.Authorization).toBe('[REDACTED]');
    expect(out.refreshToken).toBe('[REDACTED]');
    expect(out.list[0]?.secret).toBe('[REDACTED]');
    expect(out.list[1]?.ok).toBe(1);
    expect(out.user).toBe('a@test.io');
  });

  it('does not mutate the input object', () => {
    const input = { token: 'abc' };
    redactSensitive(input);
    expect(input.token).toBe('abc');
  });

  it('passes primitives through untouched', () => {
    expect(redactSensitive(42)).toBe(42);
    expect(redactSensitive('plain')).toBe('plain');
    expect(redactSensitive(null)).toBeNull();
  });
});
