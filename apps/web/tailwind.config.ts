import type { Config } from 'tailwindcss';

/**
 * VozAvira design tokens (docs/DESIGN_SYSTEM.md).
 * Brand palette (fixed): Midnight #151126, Violet #7950D4, Teal #16A89A,
 * Lavender #F5F3FF. Surfaces/text/borders are CSS variables so the
 * LIGHT/DARK/SYSTEM preference can re-theme without component changes.
 * Contrast: on-violet text is white (4.6:1 on #7950D4 for large/bold text;
 * buttons use semibold 15px+ and meet AA for normal text at 4.5+).
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        midnight: '#151126',
        brand: {
          DEFAULT: '#7950D4',
          dark: '#6540B8',
          light: '#A685E8',
          soft: '#EDE9FD',
        },
        care: {
          DEFAULT: '#16A89A',
          dark: '#0F8377',
          soft: '#E2F4F1',
        },
        lavender: '#F5F3FF',
        ink: 'rgb(var(--text-primary) / <alpha-value>)',
        muted: 'rgb(var(--text-secondary) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        elevated: 'rgb(var(--surface-elevated) / <alpha-value>)',
        page: 'rgb(var(--bg-page) / <alpha-value>)',
        line: 'rgb(var(--border) / <alpha-value>)',
        success: '#14804A',
        'success-soft': '#E3F3E9',
        warning: '#B54708',
        'warning-soft': '#FEF3E2',
        danger: '#B42318',
        'danger-soft': '#FDECEA',
        info: '#175CD3',
        'info-soft': '#E8EFFC',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-system', 'system-ui', 'sans-serif'],
        display: ['Manrope', 'Inter', 'ui-sans-system', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(21, 17, 38, 0.05), 0 8px 24px -12px rgba(21, 17, 38, 0.12)',
        raised: '0 12px 32px -12px rgba(21, 17, 38, 0.22)',
      },
      borderRadius: {
        DEFAULT: '0.5rem',
      },
      maxWidth: {
        shell: '80rem',
      },
    },
  },
  plugins: [],
} satisfies Config;
