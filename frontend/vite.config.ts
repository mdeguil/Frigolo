import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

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
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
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
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['vitest.setup.ts'],
  },
});
