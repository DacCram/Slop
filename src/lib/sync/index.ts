/**
 * src/lib/sync/index.ts
 *
 * Process-wide Cloud Sync Adapter singleton and account connection helpers.
 */

import { getRepository, readSetting, writeSetting } from '../repo';
import { uid } from '../util';
import { CloudSyncAdapter } from './syncAdapter';

import { getApiEndpoint, CLOUD_WORKER_ORIGIN } from './endpoint';
export { CloudSyncAdapter, type SyncStatusInfo, type SyncStatusState } from './syncAdapter';
export { migrateToCloud, type MigrationResult, type MigrationCounts } from './cloudMigration';
export { getApiEndpoint, CLOUD_WORKER_ORIGIN };

const SETTING_AUTH_TOKEN = 'recall.sync.auth_token';
const SETTING_USER_EMAIL = 'recall.sync.user_email';
const SETTING_DEVICE_ID = 'recall.sync.device_id';

let currentAdapter: CloudSyncAdapter | null = null;

/**
 * Returns the process-wide CloudSyncAdapter instance.
 * Lazily initialized using the active repository and saved credentials.
 */
export function getSyncAdapter(): CloudSyncAdapter {
  if (!currentAdapter) {
    const repo = getRepository();
    const token = readSetting(SETTING_AUTH_TOKEN);
    let deviceId = readSetting(SETTING_DEVICE_ID);
    if (!deviceId) {
      deviceId = `dev-${uid().slice(0, 8)}`;
      writeSetting(SETTING_DEVICE_ID, deviceId);
    }

    currentAdapter = new CloudSyncAdapter({
      repository: repo,
      authToken: token,
      deviceId,
    });
  }
  return currentAdapter;
}

/**
 * Replaces the process-wide CloudSyncAdapter (e.g. for testing).
 */
export function setSyncAdapter(adapter: CloudSyncAdapter | null): void {
  if (currentAdapter && currentAdapter !== adapter) {
    currentAdapter.dispose();
  }
  currentAdapter = adapter;
}

/**
 * Retrieves the currently saved user email, if any.
 */
export function getSyncUserEmail(): string | null {
  return readSetting(SETTING_USER_EMAIL);
}

/**
 * Sets the active session token and persists it to repository settings.
 */
export function setSyncSession(token: string | null, email?: string | null): void {
  writeSetting(SETTING_AUTH_TOKEN, token);
  if (email !== undefined) {
    writeSetting(SETTING_USER_EMAIL, email);
  }
  const adapter = getSyncAdapter();
  adapter.setAuthToken(token);
}
/**
 * Connects using a personal setup token (vital for iOS/Android standalone PWA).
 */
export async function connectWithSetupToken(
  setupToken: string,
  email: string,
  endpoint: string = getApiEndpoint('/api/auth/setup-token'),
  fetchFn: typeof fetch = fetch,
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setupToken, email }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return { success: false, error: errData.error ?? `HTTP ${res.status}` };
    }

    const data = (await res.json()) as { token: string; email: string };
    setSyncSession(data.token, data.email);

    // Immediately trigger initial sync
    const adapter = getSyncAdapter();
    await adapter.syncNow().catch(() => {});

    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Disconnects the active cloud account without removing local data.
 */
export function disconnectAccount(): void {
  setSyncSession(null, null);
}
