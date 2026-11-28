/** @type {import('tailwindcss').Config} */
export default {
  future: {
    hoverOnlyWhenSupported: true,
  },
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    '!./src/lib/cardContentFormatter.ts',
    '!./src/lib/csv.ts',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        app: 'var(--surface-base)',
        surface: 'var(--surface-card)',
        'surface-base': 'var(--surface-base)',
        'surface-card': 'var(--surface-card)',
        'surface-elevated': 'var(--surface-elevated)',
        'surface-subtle': 'var(--surface-subtle)',
        'surface-hover': 'var(--surface-elevated)',
        sidebar: 'var(--surface-base)',
        'border-subtle': 'var(--border-subtle)',
        'text-primary': 'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'text-tertiary': 'var(--text-tertiary)',
        'text-muted': 'var(--text-secondary)',
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          glow: 'var(--accent-glow)',
          foreground: 'var(--accent-foreground)',
          subtle: 'var(--accent-subtle)',
        },
        'state-new': {
          DEFAULT: 'var(--state-new)',
          subtle: 'var(--state-new-subtle)',
        },
        'state-learning': {
          DEFAULT: 'var(--state-learning)',
          subtle: 'var(--state-learning-subtle)',
        },
        'state-review': {
          DEFAULT: 'var(--state-review)',
          subtle: 'var(--state-review-subtle)',
        },
      },
      fontFamily: {
        sans: ['var(--font-ui)'],
        serif: ['var(--font-card)'],
        mono: ['var(--font-mono)'],
        card: ['var(--font-card)'],
      },
      borderRadius: {
        sm: 'var(--radius-sm, 6px)',
        md: 'var(--radius-md, 10px)',
        lg: 'var(--radius-lg, 16px)',
        xl: 'var(--radius-xl, 24px)',
      },
      keyframes: {
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-6px)' },
          '40%, 80%': { transform: 'translateX(6px)' },
        },
      },
      animation: {
        shake: 'shake 0.4s ease-in-out',
      },
      // Apple-like motion: every `transition*` utility gets a fluid
      // decelerating curve by default instead of Tailwind's generic ease.
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.32, 0.72, 0, 1)',
        apple: 'cubic-bezier(0.32, 0.72, 0, 1)',
        spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      transitionDuration: {
        DEFAULT: '220ms',
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
        glass: 'var(--shadow-glass)',
        glow: '0 0 0 1px var(--accent-subtle), 0 20px 50px -12px var(--accent-glow)',
      },
    },
  },
  plugins: [
    function ({ addVariant }) {
      addVariant('sepia', [
        ':root[data-tone="sepia"][data-mode="light"] &',
        ':root[data-theme-setting="sepia"][data-mode="light"] &',
        '.theme-sepia:not(.dark):not([data-tone]) &',
      ]);
    },
  ],
};
