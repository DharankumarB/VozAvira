import { describe, expect, it } from 'vitest';
import { buildInvitationLink } from './invitationLink';

/**
 * D0.1 §7 — invitation link origin rules. Tokens stay in the fragment; the
 * origin is either the environment's explicitly configured trusted
 * frontend origin or (local/preview fallback) the current deployment.
 */
describe('buildInvitationLink', () => {
  const path = '/staff/invitation#token=abc123';

  it('uses the current origin when no trusted origin is configured (local/preview)', () => {
    expect(buildInvitationLink(path, 'http://localhost:5173')).toBe(`http://localhost:5173${path}`);
    expect(buildInvitationLink(path, 'https://preview-xyz.vercel.app', '')).toBe(
      `https://preview-xyz.vercel.app${path}`,
    );
  });

  it('pins links to the configured trusted origin even on a preview origin', () => {
    expect(
      buildInvitationLink(
        path,
        'https://preview-xyz.vercel.app',
        'https://staging.vozavira.example',
      ),
    ).toBe(`https://staging.vozavira.example${path}`);
  });

  it('strips trailing slashes and accidental path suffixes from the configured origin', () => {
    expect(
      buildInvitationLink(path, 'https://preview.vercel.app', 'https://staging.example.com///'),
    ).toBe(`https://staging.example.com${path}`);
    expect(
      buildInvitationLink(
        path,
        'https://preview.vercel.app',
        'https://staging.example.com/app?x=1',
      ),
    ).toBe(`https://staging.example.com${path}`);
  });

  it('ignores malformed or non-http(s) configured origins (falls back safely)', () => {
    expect(buildInvitationLink(path, 'https://preview.vercel.app', 'not a url')).toBe(
      `https://preview.vercel.app${path}`,
    );
    expect(buildInvitationLink(path, 'https://preview.vercel.app', 'javascript:alert(1)')).toBe(
      `https://preview.vercel.app${path}`,
    );
  });

  it('keeps the token in the fragment, never in the path/query', () => {
    const link = buildInvitationLink(path, 'https://staging.example.com');
    expect(link).toContain('#token=abc123');
    expect(link.split('#')[0]).not.toContain('token');
  });
});
