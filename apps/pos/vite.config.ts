import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Pilot single-station serves this SPA nested at /pos/ (Rust spa_router).
  // Base + manifest scope keep the service worker, manifest, and assets
  // under /pos/ so root / never 404s on /sw.js. Dev serves at /pos/ too.
  base: '/pos/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'robots.txt', 'apple-touch-icon.png'],
      manifest: {
        id: '/pos/',
        name: 'CulinaryOS POS',
        short_name: 'CulinaryOS',
        description: 'CulinaryOS Point of Sale Terminal',
        theme_color: '#F59E0B',
        background_color: '#1A1A1A',
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/pos/',
        scope: '/pos/',
        icons: [
          { src: 'icons/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^\/v1\//,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 50, maxAgeSeconds: 300 },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@culinaryos/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
      '@culinaryos/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5172,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
