/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Victus Panel tokens are surfaced as CSS variables (see src/theme/victus.css) so the SPA
        // follows the panel's accent + mode without a rebuild.
        accent: 'rgb(var(--vb-accent) / <alpha-value>)',
        bg: {
          base: 'rgb(var(--vb-bg-base) / <alpha-value>)',
          elevated: 'rgb(var(--vb-bg-elevated) / <alpha-value>)',
          card: 'rgb(var(--vb-bg-card) / <alpha-value>)',
          muted: 'rgb(var(--vb-bg-muted) / <alpha-value>)',
        },
        line: {
          DEFAULT: 'rgb(var(--vb-border) / 0.08)',
          strong: 'rgb(var(--vb-border-strong) / 0.14)',
        },
        content: {
          DEFAULT: 'rgb(var(--vb-text))',
          muted: 'rgb(var(--vb-text-muted) / 0.56)',
        },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      backdropBlur: { glass: '20px' },
      boxShadow: {
        glow: '0 0 0 1px rgb(var(--vb-border) / 0.08), 0 12px 40px -12px rgb(var(--vb-accent) / 0.45)',
        glass: '0 8px 32px -12px rgba(0,0,0,0.6)',
      },
      keyframes: {
        'pulse-glow': {
          '0%,100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'pulse-glow': 'pulse-glow 2.4s ease-in-out infinite',
        shimmer: 'shimmer 1.6s infinite',
      },
    },
  },
  plugins: [],
};
