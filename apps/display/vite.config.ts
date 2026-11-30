import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/display/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'robots.txt'],
      manifest: {
        id: '/display/',
        name: 'Amber OS Display Platform',
        short_name: 'Display',
        description: 'Amber OS Wallboard & Android TV Display Platform',
        theme_color: '#090D16',
        background_color: '#090D16',
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/display/',
        scope: '/display/',
      },
    }),
  ],
  resolve: {
    alias: {
      '@culinaryos/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
      '@culinaryos/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@culinaryos/display': path.resolve(__dirname, '../../packages/display/src/index.ts'),
    },
  },
  server: {
    port: 5178,
    host: '0.0.0.0',
    proxy: {
      '/v1': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
