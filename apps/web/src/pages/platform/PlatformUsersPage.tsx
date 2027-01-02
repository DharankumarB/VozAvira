import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { fetchAdminUsers } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

export function PlatformUsersPage() {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'SUSPENDED' | 'DISABLED' | ''>('');

  const users = useQuery({
    queryKey: ['admin-users', page, search, status],
    queryFn: () =>
      fetchAdminUsers({
        page,
        pageSize: 10,
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      }),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Minimized account directory for operations. Identity credentials and tokens are never shown here."
      />

      <form
        className="flex flex-wrap gap-2"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(searchInput.trim());
        }}
      >
        <label htmlFor="user-search" className="sr-only">
          Search users by name or email
        </label>
        <input
          id="user-search"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search by name or email…"
          className="min-h-11 w-full max-w-xs rounded-lg border border-line bg-surface px-3.5 text-sm text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        <label htmlFor="user-status" className="sr-only">
          Filter by account status
        </label>
        <select
          id="user-status"
          value={status}
          onChange={(event) => {
            setPage(1);
            setStatus(event.target.value as '' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED');
          }}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink shadow-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="DISABLED">Disabled</option>
        </select>
        <Button type="submit" variant="secondary">
          <Search className="h-4 w-4" aria-hidden="true" /> Search
        </Button>
      </form>

      {users.isPending ? (
        <LoadingCards count={2} />
      ) : users.isError ? (
        <ErrorState
          message={friendlyErrorMessage(users.error)}
          onRetry={() => void users.refetch()}
        />
      ) : users.data.items.length === 0 ? (
        <EmptyState
          title="No users match"
          message="Try a different search or clear the status filter."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    User
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Account
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Roles
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Memberships
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Joined
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.data.items.map((user) => (
                  <tr key={user.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3.5">
                      <span className="font-medium text-ink">{user.fullName}</span>
                      <span className="block text-xs text-muted">{user.email}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={user.accountStatus === 'ACTIVE' ? 'success' : 'danger'}>
                        {user.accountStatus}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-muted">
                      {user.platformRoles.length > 0 ? user.platformRoles.join(', ') : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-muted">{user.membershipCount}</td>
                    <td className="px-5 py-3.5 text-muted">
                      {new Date(user.createdAt).toLocaleDateString(undefined, {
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
            <PaginationControls meta={users.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
