import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { handleWorkerRequest } from './worker/index';
import { FakeD1Database } from './worker/fakeD1';
import type { WorkerEnv } from './worker/types';

function devApiPlugin(): Plugin {
  let devDb: FakeD1Database | null = null;
  let devEnv: WorkerEnv | null = null;

  return {
    name: 'recall-dev-api-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || (!req.url.startsWith('/api/') && req.url !== '/api')) {
          return next();
        }

        try {
          if (!devDb) {
            devDb = new FakeD1Database();
            devEnv = {
              DB: devDb,
              STUDENT_EMAIL: process.env.STUDENT_EMAIL || 'student@recall.local',
              APP_MASTER_KEY: process.env.APP_MASTER_KEY || 'recall-dev-master-token',
              GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
              GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
            };
          }

          const protocol = req.headers['x-forwarded-proto'] || 'http';
          const host = req.headers.host || '127.0.0.1:5173';
          const fullUrl = `${protocol}://${host}${req.url}`;

          let body: Buffer | undefined = undefined;
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
            }
            body = Buffer.concat(chunks);
          }

          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (v) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
          }

          const webReq = new Request(fullUrl, {
            method: req.method,
            headers,
            body: body && body.length > 0 ? new Uint8Array(body) : undefined,
          });

          const workerRes = await handleWorkerRequest(webReq, devEnv!);
          res.statusCode = workerRes.status;
          workerRes.headers.forEach((v, k) => {
            res.setHeader(k, v);
          });
          const resBuffer = Buffer.from(await workerRes.arrayBuffer());
          res.end(resBuffer);
        } catch (err) {
          console.error('[dev-api] Error handling request:', err);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    devApiPlugin(),
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        id: '/',
        name: 'Recall · Flashcards & Spaced Repetition',
        short_name: 'Recall',
        description: 'Quizlet-style UX + Anki SM-2 spaced repetition + Gemini Notebook CSV import',
        start_url: '/',
        display: 'standalone',
        background_color: '#09090b',
        theme_color: '#4f46e5',
        orientation: 'portrait-primary',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        cacheId: 'recall-shell-v1',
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
    host: '127.0.0.1',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
