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
import { getStoredDriveToken, isDriveConnected, renewDriveTokenSilently } from './googleDriveAuth';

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
    const driveDest = new DriveBackupDestination({
      getAccessToken: async () => {
        // 1. Direct client-side Google Drive token (preferred, no backend required)
        let directToken = getStoredDriveToken();
        if (!directToken && isDriveConnected()) {
          try {
            await renewDriveTokenSilently();
            directToken = getStoredDriveToken();
          } catch {}
        }
        if (directToken) return directToken;

        // 2. Fallback to Cloudflare Worker backend token if authenticated via session
        const sessionToken = syncAdapter.getAuthToken();
        if (!sessionToken) return null;
        try {
          const res = await fetch(getApiEndpoint('/api/auth/drive-token'), {
            headers: { Authorization: `Bearer ${sessionToken}` },
          });
          if (res.ok) {
            const data = (await res.json()) as { accessToken?: string };
            return data.accessToken ?? null;
          }
        } catch {}
        return null;
      },
      onReconnectNeeded: () => {
        if (currentManager) {
          (currentManager as any).reconnectNeeded = true;
          (currentManager as any).emitStatus?.();
        }
      },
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
        }
      });
      window.addEventListener('pagehide', () => {
        currentManager?.notifyVisibilityHidden().catch(() => {});
      });
      window.addEventListener('beforeunload', () => {
        currentManager?.notifyVisibilityHidden().catch(() => {});
      });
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
