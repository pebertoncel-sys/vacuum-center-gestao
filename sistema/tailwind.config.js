/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        steel: {
          50: '#f5f7fb', 100: '#e9edf5', 200: '#dce3ef', 300: '#a3b1c5', 400: '#7489a6',
          500: '#536a8a', 600: '#405371', 700: '#34445c', 800: '#233368', 900: '#17254d', 950: '#101a37',
        },
        heat: {
          50: '#eff4ff', 100: '#dfe9ff', 200: '#c2d4ff', 300: '#9ab8fa', 400: '#779aee',
          500: '#3f60bb', 600: '#31499b', 700: '#293d81', 800: '#233368', 900: '#17254d',
        },
      },
    },
  },
  plugins: [],
};

