import type { Config } from 'tailwindcss';

/**
 * Theme ported from docs/design/landing.html (Stitch) and reconciled with the approved brand:
 * pine #1F4D3A, paper #F6F4EE, amber #E8A317, field #5E8C61, Public Sans.
 * See docs/design/LANDING_INSPECTION.md for the full comparison.
 */
const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pine: '#1F4D3A',
        'pine-hover': '#053826',
        'pine-muted': '#3A6753',
        paper: '#F6F4EE',
        'paper-hover': '#E4E2DD',
        ink: '#13221A',
        'ink-muted': '#4A5C52',
        // Darker than the Stitch value (#6C7A73) so small text meets 4.5:1 on paper.
        'ink-subtle': '#5F6D66',
        'grain-amber': '#E8A317',
        'grain-amber-tint': '#FFEEDA',
        'grain-amber-text': '#7F5700',
        brick: '#B3402A',
        'brick-tint': '#FFEDE9',
        'brick-text': '#87200E',
        field: '#5E8C61',
        'field-tint': '#EBF3EC',
        'field-text': '#24502B',
        border: '#D8D6CC',
        'border-strong': '#A9A69C',
        'surface-subtle': '#F3F1EB',
        'on-primary': '#FFFFFF',
        'on-warning': '#13221A',
      },
      borderRadius: {
        control: '6px',
        panel: '8px',
      },
      spacing: {
        xs: '4px',
        sm: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        '2xl': '32px',
        'sidebar-width': '240px',
        'topbar-height': '60px',
        'bottombar-height': '64px',
      },
      fontFamily: {
        title: ['"Public Sans"', 'sans-serif'],
        body: ['"Public Sans"', 'sans-serif'],
        table: ['"Public Sans"', 'sans-serif'],
        numeric: ['"Public Sans"', 'sans-serif'],
        label: ['"Public Sans"', 'sans-serif'],
      },
      fontSize: {
        'hero-title': ['48px', { lineHeight: '56px', letterSpacing: '-0.5px', fontWeight: '600' }],
        'hero-title-mobile': ['32px', { lineHeight: '40px', letterSpacing: '-0.35px', fontWeight: '600' }],
        'landing-section': ['32px', { lineHeight: '40px', letterSpacing: '-0.3px', fontWeight: '600' }],
        'landing-section-mobile': ['24px', { lineHeight: '32px', letterSpacing: '-0.25px', fontWeight: '600' }],
        'page-title': ['24px', { lineHeight: '32px', letterSpacing: '-0.25px', fontWeight: '600' }],
        'page-title-mobile': ['20px', { lineHeight: '28px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'section-title': ['16px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '600' }],
        'body-lg': ['16px', { lineHeight: '26px', letterSpacing: '0px', fontWeight: '400' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'body-medium': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '500' }],
        'table-header': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '600' }],
        'table-cell': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'numeric-stat': ['20px', { lineHeight: '26px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'label-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '500' }],
        'label-sm': ['12px', { lineHeight: '16px', letterSpacing: '0px', fontWeight: '500' }],
      },
      transitionDuration: {
        'state-change': '120ms',
        'menu-open': '150ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'menu-open': 'cubic-bezier(0.2, 0, 0, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
