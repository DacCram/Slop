import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isCacheableRequest,
  setupServiceWorkerRegistration,
  type PwaRegistrationCallbacks,
} from '../../src/lib/pwa/pwaManager';

describe('Boundary Test: Service Worker Update & Cache Exclusion', () => {
  let mockRegistration: any;
  let mockWaitingWorker: any;
  let mockInstallingWorker: any;

  beforeEach(() => {
    mockWaitingWorker = {
      postMessage: vi.fn(),
      state: 'installed',
    };

    mockInstallingWorker = {
      state: 'installing',
      addEventListener: vi.fn((event, handler) => {
        if (event === 'statechange') {
          mockInstallingWorker._onStateChange = handler;
        }
      }),
    };

    mockRegistration = {
      waiting: null,
      installing: null,
      addEventListener: vi.fn((event, handler) => {
        if (event === 'updatefound') {
          mockRegistration._onUpdateFound = handler;
        }
      }),
      update: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Cache Exclusion Invariants (Never cache auth or sync requests)', () => {
    it('rejects /sync and /api endpoints from caching', () => {
      expect(isCacheableRequest(new URL('https://example.com/sync/push'))).toBe(false);
      expect(isCacheableRequest(new URL('https://example.com/sync/pull'))).toBe(false);
      expect(isCacheableRequest(new URL('https://example.com/api/v1/cards'))).toBe(false);
      expect(isCacheableRequest(new URL('https://example.com/api/auth/session'))).toBe(false);
    });

    it('rejects Supabase and third-party sync/cloud storage origins', () => {
      expect(isCacheableRequest(new URL('https://xyz.supabase.co/rest/v1/rpc'))).toBe(false);
      expect(isCacheableRequest(new URL('https://xyz.supabase.co/auth/v1/token'))).toBe(false);
    });

    it('rejects URLs carrying auth tokens or session queries', () => {
      expect(isCacheableRequest(new URL('https://example.com/data?token=secret123'))).toBe(false);
      expect(isCacheableRequest(new URL('https://example.com/user?bearer=xyz'))).toBe(false);
    });

    it('allows static shell assets (HTML, JS, CSS, SVG, PNG, fonts)', () => {
      expect(isCacheableRequest(new URL('https://example.com/index.html'))).toBe(true);
      expect(isCacheableRequest(new URL('https://example.com/assets/index-abc.js'))).toBe(true);
      expect(isCacheableRequest(new URL('https://example.com/assets/style-def.css'))).toBe(true);
      expect(isCacheableRequest(new URL('https://example.com/icon-192.png'))).toBe(true);
      expect(isCacheableRequest(new URL('https://example.com/icon.svg'))).toBe(true);
      expect(isCacheableRequest(new URL('https://fonts.googleapis.com/css2?family=Inter'))).toBe(true);
    });
  });

  describe('Service Worker Update While App is Open', () => {
    it('notifies user when a new worker is already waiting upon registration', async () => {
      mockRegistration.waiting = mockWaitingWorker;

      const callbacks: PwaRegistrationCallbacks = {
        onNeedRefresh: vi.fn(),
        onOfflineReady: vi.fn(),
      };

      const mockNav = {
        serviceWorker: {
          controller: { state: 'activated' },
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          register: vi.fn().mockResolvedValue(mockRegistration),
        },
      };

      const { readyPromise } = setupServiceWorkerRegistration({
        navigatorObj: mockNav as any,
        isProduction: true,
        callbacks,
      });

      await readyPromise;

      expect(callbacks.onNeedRefresh).toHaveBeenCalledTimes(1);
    });

    it('notifies user when updatefound fires and installing worker transitions to installed while app is active', async () => {
      mockRegistration.installing = mockInstallingWorker;

      const callbacks: PwaRegistrationCallbacks = {
        onNeedRefresh: vi.fn(),
        onOfflineReady: vi.fn(),
      };

      const mockNav = {
        serviceWorker: {
          controller: { state: 'activated' },
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          register: vi.fn().mockResolvedValue(mockRegistration),
        },
      };

      const { readyPromise } = setupServiceWorkerRegistration({
        navigatorObj: mockNav as any,
        isProduction: true,
        callbacks,
      });

      await readyPromise;

      // Simulate updatefound
      mockRegistration._onUpdateFound();

      // Transition installing worker to 'installed'
      mockInstallingWorker.state = 'installed';
      mockRegistration.waiting = mockInstallingWorker;
      mockInstallingWorker._onStateChange();

      expect(callbacks.onNeedRefresh).toHaveBeenCalledTimes(1);
    });

    it('de-duplicates onNeedRefresh notifications so the user is never spammed with toasts', async () => {
      mockRegistration.waiting = mockWaitingWorker;
      mockRegistration.installing = mockInstallingWorker;

      const callbacks: PwaRegistrationCallbacks = {
        onNeedRefresh: vi.fn(),
        onOfflineReady: vi.fn(),
      };

      const mockNav = {
        serviceWorker: {
          controller: { state: 'activated' },
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          register: vi.fn().mockResolvedValue(mockRegistration),
        },
      };

      const { readyPromise } = setupServiceWorkerRegistration({
        navigatorObj: mockNav as any,
        isProduction: true,
        callbacks,
      });

      await readyPromise;

      // Simulate a subsequent updatefound event with installing worker
      mockRegistration._onUpdateFound?.();
      mockInstallingWorker.state = 'installed';
      mockInstallingWorker._onStateChange?.();

      expect(callbacks.onNeedRefresh).toHaveBeenCalledTimes(1);
    });

    it('triggers skipWaiting message to the waiting worker on user confirmation', async () => {
      mockRegistration.waiting = mockWaitingWorker;

      let triggerUpdate: (() => void) | undefined;
      const callbacks: PwaRegistrationCallbacks = {
        onNeedRefresh: vi.fn((updateFn) => {
          triggerUpdate = updateFn;
        }),
      };

      const mockNav = {
        serviceWorker: {
          controller: { state: 'activated' },
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          register: vi.fn().mockResolvedValue(mockRegistration),
        },
      };

      const { readyPromise } = setupServiceWorkerRegistration({
        navigatorObj: mockNav as any,
        isProduction: true,
        callbacks,
      });

      await readyPromise;

      expect(triggerUpdate).toBeDefined();
      triggerUpdate!();

      expect(mockWaitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });

    it('does NOT register service worker in development mode (isProduction: false)', () => {
      const mockRegister = vi.fn();
      const mockNav = {
        serviceWorker: {
          register: mockRegister,
          addEventListener: vi.fn(),
        },
      };

      const callbacks: PwaRegistrationCallbacks = {
        onNeedRefresh: vi.fn(),
      };

      setupServiceWorkerRegistration({
        navigatorObj: mockNav as any,
        isProduction: false,
        callbacks,
      });

      expect(mockRegister).not.toHaveBeenCalled();
    });

    it('does NOT force-reload when controllerchange fires on initial SW claim (controller was null)', async () => {
      const listeners: Record<string, () => void> = {};
      const reloadSpy = vi.fn();
      vi.stubGlobal('window', {
        location: { reload: reloadSpy },
      });

      const mockNav = {
        serviceWorker: {
          controller: null,
          addEventListener: vi.fn((event: string, handler: () => void) => {
            listeners[event] = handler;
          }),
          removeEventListener: vi.fn(),
          register: vi.fn().mockResolvedValue(mockRegistration),
        },
      };

      try {
        const { readyPromise } = setupServiceWorkerRegistration({
          navigatorObj: mockNav as any,
          isProduction: true,
        });
        await readyPromise;

        // First claim: should mark controller active without reloading the fresh session
        listeners.controllerchange?.();
        expect(reloadSpy).not.toHaveBeenCalled();

        // Subsequent controller replacement: should reload cleanly
        listeners.controllerchange?.();
        expect(reloadSpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
