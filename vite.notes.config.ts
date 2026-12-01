import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const buildStamp = `2.4.0-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}.${Date.now().toString(36).slice(-4)}`;

export default defineConfig({
  root: path.resolve(__dirname, 'notes-web'),
  publicDir: path.resolve(__dirname, 'public-notes'),
  define: {
    __SLOPNOTES_VERSION__: JSON.stringify(buildStamp),
  },
  resolve: {
    alias: {
      '@notes': path.resolve(__dirname, 'src/notes'),
    },
  },
  css: {
    postcss: {
      // Notes-only content globs; the shared tailwind.config.js scans all of src/.
      plugins: [tailwindcss(path.resolve(__dirname, 'tailwind.notes.config.js')), autoprefixer()],
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        id: '/',
        name: 'Slopnotes · Stylus & Printouts',
        short_name: 'Slopnotes',
        description: 'iPad stylus inking and annotatable document printouts',
        start_url: '/',
        display: 'standalone',
        background_color: '#F3F1EB',
        theme_color: '#F3F1EB',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cacheId: 'slopnotes-shell-v4',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,mjs}'],
        globIgnores: ['samples/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'slopnotes-nav-v4',
              networkTimeoutSeconds: 3,
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/samples/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'slopnotes-samples-v1',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 30,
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
  optimizeDeps: {
    esbuildOptions: {
      target: 'esnext',
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-notes'),
    emptyOutDir: true,
    target: 'esnext',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/pdfjs-dist/')) {
            return 'vendor-pdfjs';
          }
          if (id.includes('node_modules/pdf-lib/')) {
            return 'vendor-pdflib';
          }
          if (id.includes('node_modules/jszip/')) {
            return 'vendor-zip';
          }
          if (id.includes('node_modules/framer-motion/')) {
            return 'vendor-motion';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5174,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      allow: [__dirname],
    },
  },
});
