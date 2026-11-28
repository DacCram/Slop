/**
 * src/lib/pwa/pwaManager.ts
 *
 * Production Service Worker registration, versioned cache management,
 * and seamless background update detection with user-prompt reload.
 */

export interface PwaRegistrationCallbacks {
  onNeedRefresh?: (updateFn: () => void) => void;
  onOfflineReady?: () => void;
}

export interface SetupPwaOptions {
  navigatorObj?: Navigator;
  isProduction?: boolean;
  callbacks?: PwaRegistrationCallbacks;
  swUrl?: string;
}

/**
 * Invariant: Never cache authenticated endpoints or cloud sync requests.
 * Only precache and serve static application shell assets.
 */
export function isCacheableRequest(url: URL): boolean {
  const pathname = url.pathname.toLowerCase();
  const hostname = url.hostname.toLowerCase();

  // Deny sync routes
  if (pathname.startsWith('/sync')) return false;

  // Deny API and authentication routes
  if (pathname.startsWith('/api') || pathname.includes('/auth')) return false;

  // Deny third-party cloud sync / storage backends
  if (
    hostname.includes('supabase.co') ||
    hostname.includes('googleapis.com/identitytoolkit') ||
    hostname.includes('firebase')
  ) {
    return false;
  }

  // Deny requests carrying sensitive authentication query parameters
  if (
    url.searchParams.has('token') ||
    url.searchParams.has('bearer') ||
    url.searchParams.has('key') ||
    url.searchParams.has('auth')
  ) {
    return false;
  }

  return true;
}

/**
 * Sets up Service Worker registration strictly in production builds.
 * Provides update detection and triggers `onNeedRefresh` with a callback
 * that tells the waiting worker to skip waiting and activate.
 */
export function setupServiceWorkerRegistration(options: SetupPwaOptions): {
  readyPromise: Promise<ServiceWorkerRegistration | undefined>;
  cleanup: () => void;
} {
  const nav = options.navigatorObj ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const isProd = options.isProduction ?? (typeof import.meta !== 'undefined' && import.meta.env?.PROD);
  const callbacks = options.callbacks ?? {};
  const swUrl = options.swUrl ?? '/sw.js';

  // Do not register in development mode to avoid dev-server caching issues
  if (!isProd || !nav || !('serviceWorker' in nav)) {
    return {
      readyPromise: Promise.resolve(undefined),
      cleanup: () => {},
    };
  }

  // Proactively purge older shell caches so stale navigation/app-shell text cannot paint on load
  if (typeof window !== 'undefined' && 'caches' in window) {
    void window.caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => /^(?:recall-shell-v[1-5]|recall-html-cache-v[1-5])/.test(key))
            .map((key) => window.caches.delete(key))
        )
      )
      .catch(() => {});
  }

  let hasController = Boolean(nav.serviceWorker.controller);
  let refreshing = false;
  const onControllerChange = () => {
    // On first install, clientsClaim transitions controller from null -> active SW;
    // do not interrupt the active session with a reload when the page just loaded fresh.
    if (!hasController) {
      hasController = true;
      return;
    }
    if (!refreshing) {
      refreshing = true;
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    }
  };

  nav.serviceWorker.addEventListener('controllerchange', onControllerChange);

  const isStandalonePwa = (): boolean => {
    const navStandalone = (nav as unknown as { standalone?: boolean }).standalone === true;
    const mediaStandalone =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    return navStandalone || mediaStandalone;
  };

  const applyUpdate = (waitingWorker: ServiceWorker) => {
    try {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } catch (err) {
      console.warn('Failed to message waiting ServiceWorker:', err);
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  let hasNotified = false;
  const notifyUpdate = (waitingWorker: ServiceWorker) => {
    if (hasNotified) return;
    hasNotified = true;
    if (isStandalonePwa()) {
      applyUpdate(waitingWorker);
      return;
    }
    callbacks.onNeedRefresh?.(() => applyUpdate(waitingWorker));
  };

  function trackInstallingWorker(worker: ServiceWorker, reg: ServiceWorkerRegistration) {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        if (nav?.serviceWorker?.controller) {
          // A previous worker is controlling this page: this is a new update
          notifyUpdate(reg.waiting || worker);
        } else {
          // No controller: first install, app shell is ready offline
          callbacks.onOfflineReady?.();
        }
      }
    });
  }

  const readyPromise = nav.serviceWorker
    .register(swUrl)
    .then((reg) => {
      // Check if a worker is already waiting to activate
      if (reg.waiting) {
        notifyUpdate(reg.waiting);
        return reg;
      }

      // Check if a worker is currently installing
      if (reg.installing) {
        trackInstallingWorker(reg.installing, reg);
      }

      // Listen for newly discovered workers
      reg.addEventListener('updatefound', () => {
        if (reg.installing) {
          trackInstallingWorker(reg.installing, reg);
        }
      });

      // Proactively check for newer versions in background
      reg.update?.().catch(() => {});

      return reg;
    })
    .catch((err) => {
      console.warn('Service Worker registration skipped or failed:', err);
      return undefined;
    });

  return {
    readyPromise,
    cleanup: () => {
      nav.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    },
  };
}
