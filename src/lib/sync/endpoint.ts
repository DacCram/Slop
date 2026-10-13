/**
 * src/lib/sync/endpoint.ts
 *
 * Universal resolver for backend Cloudflare Worker API routes.
 * Ensures consistent connectivity whether running:
 * 1. Directly on https://recall.recall-flashcards.workers.dev
 * 2. On localhost:5173 with Vite dev proxy
 * 3. On mobile via Cloudflare Tunnel or standalone PWA
 */

export const CLOUD_WORKER_ORIGIN = 'https://recall.recall-flashcards.workers.dev';

export function getApiEndpoint(path: string): string {
  if (typeof window === 'undefined') {
    return `${CLOUD_WORKER_ORIGIN}${path}`;
  }

  // 1. Explicit environment variable override
  const envBase = (import.meta as any)?.env?.VITE_API_BASE_URL;
  if (envBase && typeof envBase === 'string') {
    return `${envBase.replace(/\/+$/, '')}${path}`;
  }

  // 2. Production worker domain - use relative paths
  if (window.location.hostname.includes('workers.dev')) {
    return path;
  }

  // 3. Localhost development - use relative paths (proxied by Vite)
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return path;
  }

  // 4. Any other domain (e.g. tunnels, preview links, external PWA launches)
  // Route directly to the permanent 24/7 cloud worker backend
  return `${CLOUD_WORKER_ORIGIN}${path}`;
}
