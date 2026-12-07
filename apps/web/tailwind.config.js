/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        matte: {
          dark: '#3A3A3A',
          gray18: '#808080',
        },
        studio: {
          bg: '#2B2B2B',
          panel: '#2B2B2B',
          surface: '#333333',
          border: '#444444',
          text: '#D8D8D8',
          muted: '#9A9A9A',
          accent: '#7A8F9E',
          warn: '#D99B26',
          danger: '#D9534F',
          ok: '#4CAF7D',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans SC', 'Noto Sans JP', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
