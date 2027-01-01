import type { ReactNode } from 'react';
import { AlertTriangle, Clock3, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{label}</span>
    </span>
  );
}

export function PageLoading({ label = 'Loading your workspace…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label={label}>
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-brand" aria-hidden="true" />
        <p className="text-sm text-muted">{label}</p>
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg bg-lavender dark:bg-white/10 ${className}`}
    />
  );
}

export function LoadingCards({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="mt-3 h-8 w-1/2" />
          <Skeleton className="mt-3 h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  title = 'We could not load this information',
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="px-6 py-8">
      <div className="flex flex-col items-center text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 font-display text-lg font-bold text-ink">{title}</h2>
        <p className="mt-2 max-w-md text-sm text-muted">
          {message ??
            'The server may be unavailable. Check your connection and try again — your data has not been changed.'}
        </p>
        {onRetry ? (
          <Button type="button" variant="secondary" className="mt-5" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <Card className="px-6 py-8">
      <div className="flex flex-col items-center text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lavender text-brand-dark dark:text-brand-light">
          <Inbox className="h-6 w-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 font-display text-lg font-bold text-ink">{title}</h2>
        <p className="mt-2 max-w-md text-sm text-muted">{message}</p>
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </Card>
  );
}

/**
 * Honest placeholder for future-phase modules (appointments engine, live
 * queue, scheduling, notifications...). Phase 1 deliberately does not
 * simulate these features with fake data or non-persisting controls.
 */
export function UpcomingFeature({
  title,
  description,
  planned,
}: {
  title: string;
  description: string;
  planned?: string;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>
      </div>
      <Card className="px-6 py-10">
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-dark dark:text-brand-light">
            <Clock3 className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="mt-4 font-display text-xl font-bold text-ink">Coming in a future phase</h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            {planned ??
              'This part of VozAvira is not part of Phase 1, so nothing here can be booked, saved or synced yet. We would rather show this instead of pretending a control works.'}
          </p>
          <p className="mt-4 rounded-full bg-lavender px-3 py-1 text-xs font-semibold text-muted dark:bg-white/10">
            Phase 1 scope: foundation, authentication &amp; role-based workspaces
          </p>
        </div>
      </Card>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
