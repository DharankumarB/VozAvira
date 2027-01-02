import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { fetchAdminHospitals } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

export function PlatformHospitalsPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const hospitals = useQuery({
    queryKey: ['admin-hospitals', page, search],
    queryFn: () => fetchAdminHospitals({ page, pageSize: 10, ...(search ? { search } : {}) }),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospitals"
        description="Every tenant organisation on the platform. Select a hospital in its own workspace to administer it."
      />

      <form
        className="flex max-w-md gap-2"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(searchInput.trim());
        }}
      >
        <label htmlFor="hospital-search" className="sr-only">
          Search hospitals by name or slug
        </label>
        <input
          id="hospital-search"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search by name or slug…"
          className="min-h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-sm text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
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
            search
              ? `Nothing matches “${search}”. Try a different search.`
              : 'No hospitals have been onboarded yet.'
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Hospital
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Contact
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Time zone
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Created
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
                    <td className="px-5 py-3.5 text-muted">{hospital.contactEmail}</td>
                    <td className="px-5 py-3.5 text-muted">{hospital.timeZone}</td>
                    <td className="px-5 py-3.5">
                      <Badge
                        tone={
                          hospital.status === 'ACTIVE'
                            ? 'success'
                            : hospital.status === 'ONBOARDING'
                              ? 'info'
                              : 'warning'
                        }
                      >
                        {hospital.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {new Date(hospital.createdAt).toLocaleDateString(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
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
