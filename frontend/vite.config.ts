import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const MEGABYTE = 1024 * 1024;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      pwaAssets: { config: true, overrideManifestIcons: true },
      manifest: {
        id: '/',
        name: 'Frigolo',
        short_name: 'Frigolo',
        description: 'Listes de courses partagées, même hors ligne.',
        lang: 'fr',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        // Couleurs provisoires, identiques à celles de src/app/styles.css.
        theme_color: '#1f5f7a',
        background_color: '#f7f9fa',
      },
      workbox: {
        // Sans les .wasm, la base locale ne s'ouvre pas hors ligne.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm}'],
        // Variantes chiffrées de SQLite, inutilisées.
        globIgnores: ['**/mc-wa-sqlite*'],
        maximumFileSizeToCacheInBytes: 3 * MEGABYTE,
        // Sans cela, le service worker répondrait avec l'app au retour de la connexion Google.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // Objet, et non simple adresse : l'en-tête Host reste celui de l'app, que Better Auth vérifie.
  server: { proxy: { '/api/': { target: 'http://localhost:3000' } } },
  // PowerSync charge lui-même ses workers et ses fichiers WebAssembly.
  optimizeDeps: { exclude: ['@powersync/web'] },
  worker: { format: 'es' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['vitest.setup.ts'],
  },
});
