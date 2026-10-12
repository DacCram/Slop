/**
 * src/lib/pwa/network.ts
 *
 * Network status monitoring and versioned cache naming constants.
 */

export const SHELL_CACHE_KEY = 'recall-shell-v1';

export type NetworkStatus = 'online' | 'offline';

export function getNetworkStatus(nav?: Navigator): NetworkStatus {
  const n = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  if (!n) return 'online';
  return n.onLine === false ? 'offline' : 'online';
}

export function subscribeNetworkStatus(
  callback: (status: NetworkStatus) => void,
  win?: Window,
): () => void {
  const w = win ?? (typeof window !== 'undefined' ? window : undefined);

  if (!w) return () => {};

  const handleOnline = () => callback('online');
  const handleOffline = () => callback('offline');

  w.addEventListener('online', handleOnline);
  w.addEventListener('offline', handleOffline);

  return () => {
    w.removeEventListener('online', handleOnline);
    w.removeEventListener('offline', handleOffline);
  };
}
