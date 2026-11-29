import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Emit SPA static-hosting fallbacks so Hanzo.app serves the app cleanly
 * on /auth/callback (OIDC PKCE redirect) and unknown deep links (404.html).
 */
function staticSpaFallbacks(): Plugin {
  return {
    name: 'static-spa-fallbacks',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      const indexHtml = resolve(distDir, 'index.html');
      if (!existsSync(indexHtml)) return;

      const callbackDir = resolve(distDir, 'auth/callback');
      mkdirSync(callbackDir, { recursive: true });
      copyFileSync(indexHtml, resolve(callbackDir, 'index.html'));
      copyFileSync(indexHtml, resolve(distDir, '404.html'));
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [react(), staticSpaFallbacks()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          pdf: ['jspdf', 'jspdf-autotable'],
        },
      },
    },
  },
});
