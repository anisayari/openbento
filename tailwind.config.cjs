const defaultTheme = require('tailwindcss/defaultTheme');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './services/**/*.ts',
    './public/bentos/*.json',
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', ...defaultTheme.fontFamily.sans] },
    },
  },
};
