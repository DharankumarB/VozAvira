interface LogoProps {
  /** 'dark' = light wordmark for dark backgrounds; 'light' = dark wordmark for light backgrounds. */
  variant?: 'light' | 'dark';
  showWordmark?: boolean;
  className?: string;
}

/**
 * Provisional VozAvira mark: a violet rounded square carrying a white
 * pulse-V path terminated by a teal node — care (pulse) meeting
 * connectivity (V + node). Pure SVG, legible at 16px, and deliberately
 * modular: swapping in the final approved brand asset only replaces this
 * component, never layouts. Favicon/PNG icons are generated from the same
 * geometry (public/favicon.svg, public/icons/*).
 */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="VozAvira logo">
      <rect width="64" height="64" rx="14" fill="#7950D4" />
      <path
        d="M14 18 L28 46 L36 30 L41 38 L50 22"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="22" r="4.5" fill="#16A89A" />
    </svg>
  );
}

export function Logo({ variant = 'light', showWordmark = true, className = '' }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span
            className={`font-display text-[1.35rem] font-extrabold tracking-tight ${
              variant === 'dark' ? 'text-white' : 'text-midnight dark:text-white'
            }`}
          >
            Voz<span className="text-brand-light">Avira</span>
          </span>
          <span
            className={`mt-1 text-[0.62rem] font-semibold uppercase tracking-[0.18em] ${
              variant === 'dark' ? 'text-white/60' : 'text-muted'
            }`}
          >
            Care, without the wait
          </span>
        </span>
      ) : null}
    </span>
  );
}

export function VozLookAttribution({ dark = false }: { dark?: boolean }) {
  return (
    <p className={`text-xs ${dark ? 'text-white/50' : 'text-muted'}`}>
      A <span className="font-semibold">VozLook Studios</span> product
    </p>
  );
}
