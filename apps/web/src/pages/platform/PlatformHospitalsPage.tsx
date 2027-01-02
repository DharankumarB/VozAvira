import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Eye, Search } from 'lucide-react';
import { HOSPITAL_STATUSES, ORGANIZATION_TYPES } from '@vozavira/shared';
import { fetchAdminHospitals } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import { formatDate, hospitalStatusTone, organizationTypeLabel } from '@/utils/organization';

/** Platform hospital directory with server-side search/filter/pagination (Phase 2.1). */
export function PlatformHospitalsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [organizationType, setOrganizationType] = useState('');

  const hospitals = useQuery({
    queryKey: ['admin-hospitals', page, search, status, organizationType],
    queryFn: () =>
      fetchAdminHospitals({
        page,
        pageSize: 10,
        ...(search ? { search } : {}),
        ...(status ? { status: status as (typeof HOSPITAL_STATUSES)[number] } : {}),
        ...(organizationType
          ? { organizationType: organizationType as (typeof ORGANIZATION_TYPES)[number] }
          : {}),
      }),
    retry: false,
  });

  const resetPage = () => setPage(1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospitals"
        description="Every tenant organization on the platform. Open a hospital to inspect its operational record and manage its lifecycle."
      />

      <form
        className="flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          resetPage();
          setSearch(searchInput.trim());
        }}
      >
        <div className="min-w-52 flex-1">
          <label htmlFor="hospital-search" className="sr-only">
            Search hospitals by name or slug
          </label>
          <input
            id="hospital-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by name, slug or city…"
            className="min-h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-sm text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
        </div>
        <SelectField
          label="Lifecycle status"
          value={status}
          onChange={(event) => {
            resetPage();
            setStatus(event.target.value);
          }}
        >
          <option value="">All statuses</option>
          {HOSPITAL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Organization type"
          value={organizationType}
          onChange={(event) => {
            resetPage();
            setOrganizationType(event.target.value);
          }}
        >
          <option value="">All types</option>
          {ORGANIZATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {organizationTypeLabel(t)}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          <Search className="h-4 w-4" aria-hidden="true" /> Search
        </Button>
      </form>

      {hospitals.isPending ? (
        <LoadingCards count={2} />
      ) : hospitals.isError ? (
        <ErrorState
          message={friendlyErrorMessage(hospitals.error)}
          onRetry={() => void hospitals.refetch()}
        />
      ) : hospitals.data.items.length === 0 ? (
        <EmptyState
          title="No hospitals match"
          message={
            search || status || organizationType
              ? 'Nothing matches the current filters. Try clearing one of them.'
              : 'No hospitals have been onboarded yet.'
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Hospital
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Type
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Location
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Onboarded
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {hospitals.data.items.map((hospital) => (
                  <tr key={hospital.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-ink">{hospital.name}</span>
                      <span className="block text-xs text-muted">{hospital.slug}</span>
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {organizationTypeLabel(hospital.organizationType)}
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {[hospital.city, hospital.country].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={hospitalStatusTone(hospital.status)}>{hospital.status}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {formatDate(hospital.approvedAt ?? hospital.createdAt)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Link to={`/platform/hospitals/${hospital.id}`} className="contents">
                        <Button type="button" variant="secondary" size="sm">
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Details
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationControls meta={hospitals.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
