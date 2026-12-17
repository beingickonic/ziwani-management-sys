/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { validateSiteConfigForBuild } from './src/lib/checkSiteConfig';

function siteConfigCheckPlugin(): Plugin {
  return {
    name: 'ziwani-site-config-check',
    apply: 'build',
    buildStart() {
      validateSiteConfigForBuild(
        {
          mpesaNumberRaw: process.env.VITE_MPESA_NUMBER || '254728097596',
          mpesaNumberDisplay: process.env.VITE_MPESA_NUMBER_DISPLAY || '0728 097 596',
          mpesaAccountName: process.env.VITE_MPESA_ACCOUNT_NAME || 'Ziwani Poultry Farm',
          phone: process.env.VITE_CONTACT_PHONE || '0728 097 596',
          email: process.env.VITE_CONTACT_EMAIL || '[FARM EMAIL PLACEHOLDER]',
        },
        process.env.REQUIRE_REAL_CONFIG === 'true',
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), siteConfigCheckPlugin()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: false } },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    testTimeout: 15000,
  },
});
