import type { ReactNode } from 'react';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface shadow-card ${className}`}>
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

type BadgeTone = 'brand' | 'teal' | 'success' | 'warning' | 'danger' | 'neutral' | 'info';

const TONES: Record<BadgeTone, string> = {
  brand: 'bg-brand-soft text-brand-dark dark:text-brand-light',
  teal: 'bg-care-soft text-care-dark dark:text-teal-300',
  success: 'bg-success-soft text-success dark:text-green-300',
  warning: 'bg-warning-soft text-warning dark:text-amber-300',
  danger: 'bg-danger-soft text-danger dark:text-red-300',
  neutral: 'bg-lavender text-muted dark:bg-white/10',
  info: 'bg-info-soft text-info dark:text-blue-300',
};

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <Card className="px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">{label}</p>
          <p className="mt-1 font-display text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {value}
          </p>
          {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
        </div>
        {icon ? (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark dark:text-brand-light">
            {icon}
          </span>
        ) : null}
      </div>
    </Card>
  );
}
