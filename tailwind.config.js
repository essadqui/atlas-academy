/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: { canvas: '#F8FAFC', line: '#E2E8F0', ink: '#0F172A', brand: '#4F46E5' },
      fontFamily: { sans: ['Inter', 'Noto Sans Arabic', 'ui-sans-serif', 'system-ui', 'sans-serif'] }
    }
  },
  plugins: []
};
