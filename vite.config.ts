import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      manifest: {
        id: '/',
        name: 'Slopcards · Flashcards & Spaced Repetition',
        short_name: 'Slopcards',
        description: 'Quizlet-style UX + Anki SM-2 spaced repetition + Gemini Notebook CSV import',
        start_url: '/',
        display: 'standalone',
        background_color: '#11151e',
        theme_color: '#11151e',
        orientation: 'portrait-primary',
        icons: [
          {
            src: '/apple-touch-icon.png?v=4',
            sizes: '180x180',
            type: 'image/png',
          },
          {
            src: '/icon-192.png?v=4',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icon-512.png?v=4',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icon-512-maskable.png?v=4',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon.svg?v=4',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        cacheId: 'recall-shell-v4',
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/sync\//],
        runtimeCaching: [
          {
            // Explicit NetworkOnly for sync and api requests - NEVER cache authenticated or sync requests
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api') ||
              url.pathname.startsWith('/sync') ||
              url.hostname.includes('supabase'),
            handler: 'NetworkOnly',
          },
          {
            // Network-first for HTML navigations so installed PWA immediately picks up fresh releases when online
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'recall-html-cache-v4',
              networkTimeoutSeconds: 3,
            },
          },
          {
            // Google Fonts stylesheets
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-stylesheets',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            // Google Fonts webfont files
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    sourcemap: false,
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'https://recall.recall-flashcards.workers.dev',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
  },
});
