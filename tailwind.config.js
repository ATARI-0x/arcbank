/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', 'sans-serif'],
        sans: ['"DM Sans"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Menlo', 'monospace'],
      },
      colors: {
        ink: {
          950: '#070B14',
          900: '#0B1120',
          800: '#0F172A',
          700: '#162038',
          600: '#1E2B47',
          500: '#2B3A5C',
        },
        mist: {
          100: '#E8EEF9',
          300: '#AAB8D2',
          500: '#7586A8',
          700: '#4B5A7A',
        },
        arc: {
          400: '#8FB4FF',
          500: '#6B9AFF',
          600: '#4A7DF0',
        },
        gain: '#3DDC97',
        loss: '#FF6B7A',
        warn: '#F5B84B',
      },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 12px 32px -16px rgba(0,0,0,0.6)',
      },
    },
  },
  plugins: [],
}
