/**
 * Hospital slug generation (Phase 2.1 provisioning). Deterministic base from
 * the organization name; uniqueness is enforced by the database unique
 * constraint and resolved by callers trying numeric suffixes inside the
 * provisioning transaction.
 */
export function slugifyOrganizationName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug.length > 0 ? slug : 'hospital';
}

export function slugCandidates(name: string): string[] {
  const base = slugifyOrganizationName(name);
  const candidates = [base];
  for (let suffix = 2; suffix <= 50; suffix += 1) candidates.push(`${base}-${suffix}`);
  return candidates;
}
