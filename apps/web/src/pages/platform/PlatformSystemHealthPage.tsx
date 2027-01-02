import { useQuery } from '@tanstack/react-query';
import { Activity, Database, KeyRound, Server } from 'lucide-react';
import { fetchSystemHealth } from '@/services/api';
import { Badge, Card, CardHeader, StatCard } from '@/components/ui/Card';
import { ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function authProviderLabel(kind: string): string {
  switch (kind) {
    case 'firebase':
      return 'Firebase (live)';
    case 'firebase-emulator':
      return 'Firebase Auth emulator';
    default:
      return 'Not configured';
  }
}

export function PlatformSystemHealthPage() {
  const health = useQuery({
    queryKey: ['system-health'],
    queryFn: fetchSystemHealth,
    retry: false,
    refetchInterval: 30_000,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Health"
        description="Non-sensitive operational status only. Credentials, environment values and topology details are never exposed here."
      />

      {health.isPending ? (
        <LoadingCards count={3} />
      ) : health.isError ? (
        <ErrorState
          message={friendlyErrorMessage(health.error)}
          onRetry={() => void health.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Service status"
              value={health.data.status === 'ok' ? 'Operational' : 'Degraded'}
              icon={<Activity className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Database"
              value={health.data.database === 'connected' ? 'Connected' : 'Unavailable'}
              icon={<Database className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Auth provider"
              value={authProviderLabel(health.data.authProvider)}
              icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Uptime"
              value={formatUptime(health.data.uptimeSeconds)}
              icon={<Server className="h-5 w-5" aria-hidden="true" />}
            />
          </div>

          <Card>
            <CardHeader title="Runtime" />
            <dl className="space-y-3 px-5 pb-6 pt-4 text-sm sm:px-6">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">API version</dt>
                <dd className="font-medium text-ink">{health.data.version}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Environment</dt>
                <dd>
                  <Badge tone="info">{health.data.environment}</Badge>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Overall</dt>
                <dd>
                  <Badge tone={health.data.status === 'ok' ? 'success' : 'warning'}>
                    {health.data.status}
                  </Badge>
                </dd>
              </div>
            </dl>
          </Card>
        </>
      )}
    </div>
  );
}
