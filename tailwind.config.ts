import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      transitionTimingFunction: {
        ui: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        floating: 'var(--shadow-floating)',
        button: 'var(--shadow-button)',
      },
      colors: {
        surface: {
          1: 'var(--surface-1)',
          1.5: 'var(--surface-1-5)',
          2: 'var(--surface-2)',
          2.5: 'var(--surface-2-5)',
          3: 'var(--surface-3)',
          4: 'var(--surface-4)',
          5: 'var(--surface-5)',
        },
        primary: 'var(--color-text-default)',
        contrast: 'var(--color-text-primary)',
        secondary: 'var(--color-text-tertiary)',
        cta: {
          bg: 'var(--color-cta-bg)',
          text: 'var(--color-cta-text)',
          hover: 'var(--color-cta-hover)',
        },
        brand: {
          DEFAULT: 'var(--color-brand)',
          highlight: 'var(--color-brand-highlight)',
        },
        red: {
          DEFAULT: 'var(--color-red)',
          highlight: 'var(--color-red-highlight)',
        },
        orange: {
          DEFAULT: 'var(--color-orange)',
          highlight: 'var(--color-orange-highlight)',
        },
        green: {
          DEFAULT: 'var(--color-green)',
          highlight: 'var(--color-green-highlight)',
        },
        blue: {
          DEFAULT: 'var(--color-blue)',
          highlight: 'var(--color-blue-highlight)',
        },
        pink: {
          DEFAULT: 'var(--color-pink)',
          highlight: 'var(--color-pink-highlight)',
        },
        checkbox: {
          bg: 'var(--color-checkbox-bg)',
        },
        divider: 'var(--color-divider)',
      },
    },
  },
  plugins: [],
}

export default config
