import { useEffect, useState, useCallback, useRef } from 'react';
import { useToast } from '../store/ToastContext';
import { setupServiceWorkerRegistration } from '../lib/pwa/pwaManager';
import { subscribeNetworkStatus } from '../lib/pwa/network';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export function usePwa() {
  const toast = useToast();
  const [canInstall, setCanInstall] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // 1. Service Worker registration strictly in production
    const { cleanup } = setupServiceWorkerRegistration({
      isProduction: import.meta.env.PROD,
      callbacks: {
        onNeedRefresh: (updateFn) => {
          toast.push('A new version of Recall is available.', {
            kind: 'info',
            duration: 20000,
            action: {
              label: 'Reload',
              onClick: () => updateFn(),
            },
          });
        },
        onOfflineReady: () => {
          toast.push('Recall is ready to use offline.', { kind: 'success', duration: 4000 });
        },
      },
    });

    // 2. Network state monitoring
    const unsubNetwork = subscribeNetworkStatus((status) => {
      setIsOffline(status === 'offline');
      if (status === 'offline') {
        toast.push('You are offline. Studying from cached cards.', { kind: 'info', duration: 4000 });
      } else {
        toast.push('Back online.', { kind: 'success', duration: 3000 });
      }
    });

    // 3. Before Install Prompt handling
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };

    const handleAppInstalled = () => {
      deferredPromptRef.current = null;
      setCanInstall(false);
      toast.push('Recall installed to your home screen!', { kind: 'success' });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      cleanup();
      unsubNetwork();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [toast]);

  const promptInstall = useCallback(async () => {
    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) return false;

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setCanInstall(false);
        deferredPromptRef.current = null;
        return true;
      }
    } catch (err) {
      console.warn('Install prompt error:', err);
    }
    return false;
  }, []);

  return { canInstall, promptInstall, isOffline };
}
