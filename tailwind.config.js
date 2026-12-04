/** @type {import('tailwindcss').Config} */
const { light } = require('./lib/theme/tokens');

// Semantic colour -> `rgb(var(--c-<name>) / <alpha-value>)`. The variable values
// are supplied per light/dark scheme by ThemeProvider (nativewind `vars()`) and,
// for web first paint, by global.css.
const c = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const semantic = {};
Object.keys(light).forEach((k) => { semantic[k] = c(k); });

module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ...semantic,
        // `text-primary` / `text-secondary` read better than `text-text`.
        primary: c('text'),
        secondary: c('text-2'),
      },
      fontFamily: {
        sans: ['System'],
        // Sunroom type: Bricolage Grotesque (display) + Nunito (body).
        display: ['BricolageGrotesque_800ExtraBold'],
        body: ['Nunito_500Medium'],
        'body-bold': ['Nunito_700Bold'],
        'body-heavy': ['Nunito_800ExtraBold'],
      },
      fontSize: {
        caption: ['12px', { lineHeight: '16px' }],
        footnote: ['14px', { lineHeight: '20px' }],
        body: ['16px', { lineHeight: '24px' }],
        chat: ['16px', { lineHeight: '22px' }],
        title: ['22px', { lineHeight: '26px' }],
        display: ['30px', { lineHeight: '34px' }],
        hero: ['44px', { lineHeight: '46px' }],
      },
      borderRadius: { field: '16px', card: '22px', sheet: '32px' },
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
    },
  },
  plugins: [],
};
