/** Curated IANA time-zone options offered in forms (server re-validates). */
export const TIME_ZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Madrid',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
] as const;

/** Options for a select, guaranteeing the current value is always present. */
export function timeZoneOptions(current: string | null | undefined): string[] {
  if (current && !(TIME_ZONES as readonly string[]).includes(current)) {
    return [current, ...TIME_ZONES];
  }
  return [...TIME_ZONES];
}
