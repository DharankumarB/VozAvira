import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, FolderTree, ScrollText, UserCheck, Users } from 'lucide-react';
import { fetchAdminOverview } from '@/services/api';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

export function PlatformOverviewPage() {
  const overview = useQuery({
    queryKey: ['admin-overview'],
    queryFn: fetchAdminOverview,
    retry: false,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Overview"
        description="Live platform counts. Platform administrators see operational data only — never clinical records."
      />

      {overview.isPending ? (
        <LoadingCards count={4} />
      ) : overview.isError ? (
        <ErrorState
          message={friendlyErrorMessage(overview.error)}
          onRetry={() => void overview.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label="Hospitals"
              value={String(overview.data.totalHospitals)}
              hint={`${overview.data.activeHospitals} active`}
              icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Registered users"
              value={String(overview.data.totalUsers)}
              hint={`${overview.data.activeUsers} active accounts`}
              icon={<Users className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Hospital memberships"
              value={String(overview.data.totalMemberships)}
              icon={<UserCheck className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Departments"
              value={String(overview.data.totalDepartments)}
              hint="Across all hospitals"
              icon={<FolderTree className="h-5 w-5" aria-hidden="true" />}
            />
          </div>

          <Card>
            <CardHeader
              title="Platform operations"
              description="Directories below are paginated and show minimized fields only."
            />
            <ul className="grid gap-3 px-5 pb-6 pt-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
              {[
                { to: '/platform/hospitals', label: 'Hospital directory', icon: Building2 },
                { to: '/platform/users', label: 'User directory', icon: Users },
                { to: '/platform/system-health', label: 'System health', icon: UserCheck },
                { to: '/platform/audit-logs', label: 'Audit logs', icon: ScrollText },
              ].map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="flex min-h-11 items-center justify-between rounded-lg border border-line px-4 text-sm font-medium text-ink transition-colors hover:border-brand/50"
                  >
                    <span className="flex items-center gap-2">
                      <item.icon className="h-4 w-4 text-brand" aria-hidden="true" /> {item.label}
                    </span>
                    <ArrowRight className="h-4 w-4 text-brand" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
