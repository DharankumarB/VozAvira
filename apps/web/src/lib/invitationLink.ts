/**
 * Builds the shareable absolute staff-invitation link.
 *
 * Security model (D0.1 §7): the invitation token travels in the URL
 * fragment (`/staff/invitation#token=…`), so the *origin* part of the link
 * decides which deployment environment the invitee lands on.
 *
 * - When `VITE_PUBLIC_APP_ORIGIN` is configured for the environment, that
 *   trusted, explicitly deployed frontend origin always wins — links
 *   generated on any other origin (e.g. an unreviewed preview deployment
 *   pointed at the staging API) still send invitees to the intended
 *   environment, and preview code never receives stable-environment
 *   credentials beyond the public build-time config every build of this
 *   repo already ships.
 * - When unconfigured (local dev, CI), the current browser origin is used —
 *   correct for local/preview use, and the origin can never be influenced
 *   by API request parameters or forwarded headers because the link is
 *   composed entirely client-side from build-time config + `location`.
 *
 * A malformed configured origin is ignored (falls back to the current
 * origin) rather than producing a broken link.
 */
export function buildInvitationLink(
  invitationPath: string,
  currentOrigin: string,
  configuredOrigin?: string,
): string {
  const trusted = normalizeOrigin(configuredOrigin);
  const origin = trusted ?? currentOrigin;
  return `${origin}${invitationPath.startsWith('/') ? invitationPath : `/${invitationPath}`}`;
}

function normalizeOrigin(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // Origin only: drop any accidental path/query/fragment suffix.
    return url.origin;
  } catch {
    return null;
  }
}
