/**
 * src/lib/backup/index.ts
 *
 * Unified entry point for the Backup Subsystem.
 */
import { getRepository } from '../repo';
import { getSyncAdapter, getApiEndpoint } from '../sync/index';
import { BackupManager } from './manager';
import { DriveBackupDestination } from './destinations/driveDestination';
import { IdbBackupDestination } from './destinations/idbDestination';
import { LocalFolderBackupDestination } from './destinations/localFolderDestination';
import { getDriveAuthMode, getStoredDriveToken, isDriveConnected, preloadGoogleIdentityServices } from './googleDriveAuth';

export * from './types';
export * from './snapshot';
export * from './retention';
export * from './diff';
export * from './export';
export * from './scheduler';
export * from './sandbox';
export * from './manager';
export * from './destinations';
export * from './googleDriveAuth';
export * from './recycleBin';
export * from './deckBackup';

let currentManager: BackupManager | null = null;

/**
 * Returns the process-wide BackupManager instance.
 * Lazily initialized with repository and all configured destinations.
 */
export function getBackupManager(): BackupManager {
  if (!currentManager) {
    const repo = getRepository();
    const syncAdapter = getSyncAdapter();

    // 1. On-device IndexedDB rolling snapshots
    const idbDest = new IdbBackupDestination();

    // 2. Google Drive primary off-site destination
    let serverTokenCache: { token: string; expiresAt: number } | null = null;
    const fetchServerToken = async (): Promise<string | null> => {
      if (serverTokenCache && Date.now() < serverTokenCache.expiresAt - 120_000) {
        return serverTokenCache.token;
      }
      const sessionToken = syncAdapter.getAuthToken();
      if (!sessionToken) return null;
      try {
        const res = await fetch(getApiEndpoint('/api/auth/drive-token'), {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { accessToken?: string; expiresIn?: number };
          if (data.accessToken) {
            serverTokenCache = {
              token: data.accessToken,
              expiresAt: Date.now() + (data.expiresIn ?? 3600) * 1000,
            };
            return data.accessToken;
          }
        }
      } catch {}
      return null;
    };

    const driveDest = new DriveBackupDestination({
      getAccessToken: async () => {
        // Persistent mode: the worker holds a refresh token and mints fresh
        // access tokens with no popup - survives reboots indefinitely.
        if (getDriveAuthMode() === 'server') {
          const serverToken = await fetchServerToken();
          if (serverToken) return serverToken;
          return getStoredDriveToken();
        }

        // Browser mode: direct GIS token (if still valid; never open an OAuth popup in background)
        const directToken = getStoredDriveToken();
        if (directToken) return directToken;

        // Fallback to the worker token if a cloud session exists
        return fetchServerToken();
      },
      onReconnectNeeded: () => {
        serverTokenCache = null;
        if (currentManager) {
          (currentManager as any).reconnectNeeded = true;
          (currentManager as any).emitStatus?.();
        }
      },
      isConfigured: () => isDriveConnected() || !!getStoredDriveToken(),
    });

    // 3. Local folder sync (desktop Chromium)
    const localFolderDest = new LocalFolderBackupDestination();

    // Routine & automated backup destinations (Cloud Google Drive + IndexedDB)
    // Note: ExportBackupDestination is intentionally NOT included here to prevent
    // unwanted browser CSV/file downloads on automatic sync or routine operations.
    currentManager = new BackupManager({
      repository: repo,
      destinations: [idbDest, driveDest, localFolderDest],
    });

    // Wire up sync adapter risky operation hook
    syncAdapter.onBeforeRiskyOperation(async () => {
      await currentManager?.notifyBeforeRiskyOperation();
    });

    // Wire lifecycle event listeners for page hide / close when changed
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          currentManager?.notifyVisibilityHidden().catch(() => {});
        } else {
          // Returning to the app: run a due daily Drive backup immediately
          currentManager?.notifyVisible();
        }
      });
      window.addEventListener('online', () => currentManager?.notifyVisible());
      window.addEventListener('focus', () => currentManager?.notifyVisible());
      window.addEventListener('pagehide', () => {
        currentManager?.notifyVisibilityHidden().catch(() => {});
      });
      window.addEventListener('beforeunload', () => {
        currentManager?.notifyVisibilityHidden().catch(() => {});
      });

      // Warm up Google Identity Services off the critical path so a one-tap
      // Drive reconnect can open its popup synchronously inside the tap.
      if (isDriveConnected() && getDriveAuthMode() !== 'server') {
        const idle = (window as any).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 3000));
        idle(() => preloadGoogleIdentityServices());
      }
    }
  }

  return currentManager;
}

/**
 * Replaces the process-wide BackupManager instance (e.g. for testing).
 */
export function setBackupManager(manager: BackupManager | null): void {
  if (currentManager && currentManager !== manager) {
    currentManager.dispose();
  }
  currentManager = manager;
}
