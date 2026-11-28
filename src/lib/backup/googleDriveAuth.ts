/**
 * src/lib/backup/googleDriveAuth.ts
 *
 * Client-Side Google Drive OAuth & Authorization Engine.
 * Uses Google Identity Services (GIS) Web SDK for direct browser-to-Drive connections.
 * Saves backups (.json and .csv) directly to the student's personal Google Drive.
 */

import { readSetting, writeSetting } from '../repo';
import { getBackupManager } from './index';

export const SETTING_DRIVE_CLIENT_ID = 'recall.backup.drive_client_id';
export const SETTING_DRIVE_ACCESS_TOKEN = 'recall.backup.drive_access_token';
export const SETTING_DRIVE_EXPIRES_AT = 'recall.backup.drive_expires_at';
export const SETTING_DRIVE_USER_EMAIL = 'recall.backup.drive_user_email';
export const SETTING_DRIVE_FOLDER_ID = 'recall.backup.drive_folder_id';
export const SETTING_DRIVE_CONNECTED = 'recall.backup.drive_connected';

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (error: unknown) => void;
          }): {
            requestAccessToken(overrideConfig?: { prompt?: string; hint?: string }): void;
          };
        };
      };
    };
  }
}

/**
 * Retrieves the stored client ID, if configured.
 */
export function getStoredDriveClientId(): string {
  const custom = readSetting(SETTING_DRIVE_CLIENT_ID);
  if (custom && custom.trim()) return custom.trim();
  const envId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
  if (envId && typeof envId === 'string' && envId.trim()) return envId.trim();
  return '';
}

/**
 * Sets and persists the user's Google Cloud OAuth Client ID.
 */
export function setStoredDriveClientId(clientId: string): void {
  writeSetting(SETTING_DRIVE_CLIENT_ID, clientId.trim());
}

/**
 * Retrieves the active Google Drive access token if present and not expired.
 */
export function getStoredDriveToken(): string | null {
  const token = readSetting(SETTING_DRIVE_ACCESS_TOKEN);
  if (!token) return null;

  const expiresAt = Number(readSetting(SETTING_DRIVE_EXPIRES_AT) || 0);
  // Add a 60-second grace window before expiration
  if (expiresAt > 0 && Date.now() >= expiresAt - 60000) {
    return null;
  }

  return token;
}

/**
 * Retrieves the connected Google account email.
 */
export function getDriveUserEmail(): string | null {
  return readSetting(SETTING_DRIVE_USER_EMAIL);
}

/** 'server' = refresh token held by the Cloudflare Worker (never expires on reboot). */
export const SETTING_DRIVE_AUTH_MODE = 'recall.backup.drive_auth_mode';

export function getDriveAuthMode(): 'server' | 'browser' | null {
  const v = readSetting(SETTING_DRIVE_AUTH_MODE);
  return v === 'server' || v === 'browser' ? v : null;
}

/**
 * Marks Drive as connected through the worker's offline OAuth flow. The
 * worker stores a long-lived refresh token, runs a daily cron backup even when
 * this device is off, and hands the app fresh access tokens without popups.
 */
export function markDriveConnectedViaServer(email: string | null): void {
  writeSetting(SETTING_DRIVE_CONNECTED, 'true');
  writeSetting(SETTING_DRIVE_AUTH_MODE, 'server');
  if (email) writeSetting(SETTING_DRIVE_USER_EMAIL, email);
  try {
    getBackupManager().markReconnected();
  } catch {}
}

/**
 * Starts the persistent Google Drive connection (authorization-code + offline
 * access via the Cloudflare Worker). Full-page redirect; returns to this
 * origin with `?auth_success=1&drive=1`.
 */
export function startServerDriveConnect(apiEndpoint: (path: string) => string): void {
  if (typeof window === 'undefined') return;
  const returnTo = encodeURIComponent(window.location.origin);
  window.location.assign(apiEndpoint(`/api/auth/google/start?return_to=${returnTo}`));
}

/**
 * Checks if Google Drive account is connected.
 * Preserves connection state independently of 1-hour access_token expiry.
 */
export function isDriveConnected(): boolean {
  const isMarked = readSetting(SETTING_DRIVE_CONNECTED) === 'true';
  const email = getDriveUserEmail();
  return isMarked || !!email;
}

/**
 * Checks if token renewal is needed (expired or within 10 minutes of expiry).
 */
export function isDriveTokenRenewalNeeded(): boolean {
  if (!isDriveConnected()) return false;
  if (getDriveAuthMode() === 'server') {
    return false;
  }
  const token = readSetting(SETTING_DRIVE_ACCESS_TOKEN);
  if (!token) return true;
  const expiresAt = Number(readSetting(SETTING_DRIVE_EXPIRES_AT) || 0);
  return expiresAt <= 0 || Date.now() >= expiresAt - 10 * 60 * 1000;
}

/**
 * Disconnects Google Drive and clears saved tokens and email.
 */
export function disconnectGoogleDrive(): void {
  writeSetting(SETTING_DRIVE_CONNECTED, 'false');
  writeSetting(SETTING_DRIVE_AUTH_MODE, null);
  writeSetting(SETTING_DRIVE_ACCESS_TOKEN, null);
  writeSetting(SETTING_DRIVE_EXPIRES_AT, null);
  writeSetting(SETTING_DRIVE_USER_EMAIL, null);
  try {
    getBackupManager().markReconnected();
  } catch {}
}

/**
 * Ensures the Google Identity Services client script is loaded in the DOM.
 */
async function ensureGisScriptLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.google?.accounts?.oauth2) return true;

  return new Promise((resolve) => {
    let script = document.querySelector('script[src*="accounts.google.com/gsi/client"]') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const checkInterval = setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        clearInterval(checkInterval);
        resolve(true);
      }
    }, 100);

    setTimeout(() => {
      clearInterval(checkInterval);
      resolve(!!window.google?.accounts?.oauth2);
    }, 5000);
  });
}

export interface GoogleDriveAuthResult {
  success: boolean;
  email?: string;
  accessToken?: string;
  error?: string;
  missingClientId?: boolean;
}

/**
 * Connects to Google Drive using Google Identity Services (GIS).
 * Opens the official Google consent popup, receives the access_token,
 * saves credentials, and immediately triggers an initial backup to Drive.
 */
export async function connectGoogleDrive(clientIdOverride?: string): Promise<GoogleDriveAuthResult> {
  const clientId = (clientIdOverride || getStoredDriveClientId()).trim();
  if (!clientId) {
    return {
      success: false,
      missingClientId: true,
      error: 'Google OAuth Client ID is required to connect Google Drive.',
    };
  }

  // Persist the provided Client ID for future token renewals
  setStoredDriveClientId(clientId);

  const gisReady = await ensureGisScriptLoaded();
  if (!gisReady || !window.google?.accounts?.oauth2) {
    return {
      success: false,
      error: 'Google Identity Services could not be loaded. Please check your network connection.',
    };
  }

  return new Promise((resolve) => {
    try {
      const client = window.google!.accounts!.oauth2!.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
        callback: async (tokenResponse) => {
          if (tokenResponse.error) {
            resolve({
              success: false,
              error: tokenResponse.error_description || tokenResponse.error,
            });
            return;
          }

          if (!tokenResponse.access_token) {
            resolve({
              success: false,
              error: 'No access token received from Google.',
            });
            return;
          }

          const accessToken = tokenResponse.access_token;
          const expiresInMs = (tokenResponse.expires_in || 3600) * 1000;
          const expiresAt = Date.now() + expiresInMs;

          // Fetch user profile email
          let email = 'Google User';
          try {
            const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (userRes.ok) {
              const userData = (await userRes.json()) as { email?: string };
              if (userData.email) email = userData.email;
            }
          } catch {}

          // Persist credentials
          writeSetting(SETTING_DRIVE_CONNECTED, 'true');
          if (getDriveAuthMode() !== 'server') writeSetting(SETTING_DRIVE_AUTH_MODE, 'browser');
          writeSetting(SETTING_DRIVE_ACCESS_TOKEN, accessToken);
          writeSetting(SETTING_DRIVE_EXPIRES_AT, String(expiresAt));
          writeSetting(SETTING_DRIVE_USER_EMAIL, email);
          try {
            getBackupManager().markReconnected();
          } catch {}

          // Trigger immediate backup snapshot to Google Drive
          try {
            const manager = getBackupManager();
            await manager.runBackup({ force: true });
          } catch {}

          resolve({
            success: true,
            email,
            accessToken,
          });
        },
        error_callback: (err: unknown) => {
          resolve({
            success: false,
            error: err instanceof Error ? err.message : 'Google OAuth popup was closed or cancelled.',
          });
        },
      });

      client.requestAccessToken({ prompt: 'consent' });
    } catch (err: unknown) {
      resolve({
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

/**
 * Silently renews Google Drive access token using hint: userEmail and prompt: ''.
 * Never shows account chooser or full consent screen for already-connected accounts.
 */
export async function renewDriveTokenSilently(): Promise<boolean> {
  const email = getDriveUserEmail();
  const clientId = getStoredDriveClientId().trim();
  if (!email || !clientId) return false;

  const gisReady = await ensureGisScriptLoaded();
  if (!gisReady || !window.google?.accounts?.oauth2) return false;

  return new Promise((resolve) => {
    try {
      const client = window.google!.accounts!.oauth2!.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
        callback: async (tokenResponse) => {
          if (tokenResponse.error || !tokenResponse.access_token) {
            resolve(false);
            return;
          }
          const accessToken = tokenResponse.access_token;
          const expiresInMs = (tokenResponse.expires_in || 3600) * 1000;
          const expiresAt = Date.now() + expiresInMs;

          writeSetting(SETTING_DRIVE_CONNECTED, 'true');
          writeSetting(SETTING_DRIVE_ACCESS_TOKEN, accessToken);
          writeSetting(SETTING_DRIVE_EXPIRES_AT, String(expiresAt));

          resolve(true);
        },
        error_callback: () => {
          resolve(false);
        },
      });

      client.requestAccessToken({ prompt: '', hint: email });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Loads the GIS script in the background (no popup, no prompt).
 */
export function preloadGoogleIdentityServices(): void {
  ensureGisScriptLoaded().catch(() => {});
}

/**
 * One-tap "Back up to Drive now". Must be called directly from a user gesture
 * (click/tap): if the 1-hour access token lapsed it renews it via GIS with the
 * saved account hint (no account chooser), then forces a Drive backup.
 */
export async function backUpToDriveNow(): Promise<{ success: boolean; error?: string }> {
  // Server-held refresh token: the manager fetches a fresh token from the
  // worker, so never open a GIS popup in that mode.
  if (getDriveAuthMode() !== 'server' && !getStoredDriveToken() && isDriveConnected()) {
    await renewDriveTokenSilently();
  }
  const manager = getBackupManager();
  const res = await manager.runBackup({ force: true });
  const driveErr = res.destinationErrors?.drive;
  if (res.written?.includes('drive')) {
    try {
      manager.markReconnected();
    } catch {}
    return { success: true };
  }
  return { success: false, error: driveErr ?? res.error ?? 'Google Drive is not connected' };
}

/**
 * Initiates an interactive Google Drive reconnection.
 * Uses persistent server flow if configured on the worker;
 * otherwise uses the Google Identity Services browser popup.
 */
export async function reconnectGoogleDrive(
  apiEndpoint: (path: string) => string = (p) => p,
): Promise<{ success?: boolean; redirected?: boolean; error?: string }> {
  try {
    const res = await fetch(apiEndpoint('/api/auth/google/status'), {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as { configured?: boolean };
      if (data && data.configured) {
        startServerDriveConnect(apiEndpoint);
        return { redirected: true };
      }
    }
  } catch {}

  const res = await connectGoogleDrive();
  if (res.success) {
    return { success: true };
  }
  return { success: false, error: res.error };
}

/**
 * No-op: Automatic or gesture-piggybacked OAuth token renewal on pointerdown,
 * mousemove, keydown, focus, or visibilitychange is strictly disabled so that
 * a Google Sign-In popup never interrupts the user after idle.
 */
export function setupGesturePiggybackedTokenRenewal(_onSuccess?: () => void): void {
  // Intentionally disabled: OAuth popups are only allowed on explicit button clicks.
}

