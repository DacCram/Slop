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
            requestAccessToken(overrideConfig?: { prompt?: string }): void;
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

/**
 * Checks if Google Drive is actively connected with a valid token.
 */
export function isDriveConnected(): boolean {
  return !!getStoredDriveToken() && !!getDriveUserEmail();
}

/**
 * Disconnects Google Drive and clears saved tokens and email.
 */
export function disconnectGoogleDrive(): void {
  writeSetting(SETTING_DRIVE_ACCESS_TOKEN, null);
  writeSetting(SETTING_DRIVE_EXPIRES_AT, null);
  writeSetting(SETTING_DRIVE_USER_EMAIL, null);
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
          writeSetting(SETTING_DRIVE_ACCESS_TOKEN, accessToken);
          writeSetting(SETTING_DRIVE_EXPIRES_AT, String(expiresAt));
          writeSetting(SETTING_DRIVE_USER_EMAIL, email);

          // Trigger immediate backup snapshot to Google Drive
          try {
            const manager = getBackupManager();
            await manager.runBackup();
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
