// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AccountModal } from '../../src/components/AccountModal';
import { ToastProvider } from '../../src/store/ToastContext';
import { StoreProvider } from '../../src/store/StoreContext';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { getBackupManager, setBackupManager } from '../../src/lib/backup';
import { BackupManager } from '../../src/lib/backup/manager';
import {
  SETTING_DRIVE_CONNECTED,
  SETTING_DRIVE_USER_EMAIL,
  SETTING_DRIVE_AUTH_MODE,
  markDriveConnectedViaServer,
} from '../../src/lib/backup/googleDriveAuth';
import { handleGoogleAuthRedirect, handleGoogleAuthCallback, deriveUserId } from '../../worker/auth';
import { setUserMeta } from '../../worker/d1Store';
import { FakeD1Database } from '../../worker/fakeD1';
import type { WorkerEnv } from '../../worker/types';
import type { AppData } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Google Drive Reconnection & Status Consistency', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    const initialData: AppData = {
      version: 1,
      decks: [],
      folders: [],
      stats: { days: {} },
    };
    const repo = createMemoryRepository(initialData);
    setRepository(repo);

    const manager = new BackupManager({
      repository: repo,
      destinations: [],
    });
    setBackupManager(manager);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setBackupManager(null);
    vi.restoreAllMocks();
  });

  it('renders amber "Reconnect Needed" badge and explicit Reconnect Google Drive button when reconnect is required', async () => {
    // Simulate user having connected Google Drive in server mode
    markDriveConnectedViaServer('pandey.ishaan07@gmail.com');

    // Simulate expired token / reconnect needed on BackupManager
    const manager = getBackupManager();
    (manager as any).reconnectNeeded = true;
    (manager as any).emitStatus();

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(AccountModal, { open: true, onClose: () => {} }),
          ),
        ),
      );
    });

    // 1. Must NOT display the misleading green "Connected" badge in the header
    const headerPills = Array.from(document.body.querySelectorAll('span'));
    const connectedBadge = headerPills.find(
      (s) => s.textContent?.trim() === 'Connected' && s.className.includes('emerald'),
    );
    expect(connectedBadge).toBeUndefined();

    // 2. Must display the amber "Reconnect Needed" badge
    const reconnectBadge = headerPills.find((s) => s.textContent?.includes('Reconnect Needed'));
    expect(reconnectBadge).toBeDefined();

    // 3. Must display the account email
    expect(document.body.textContent).toContain('pandey.ishaan07@gmail.com');

    // 4. Must display the prominent Reconnect Google Drive action button
    const buttons = Array.from(document.body.querySelectorAll('button'));
    const reconnectDriveBtn = buttons.find((b) => b.textContent?.includes('Reconnect Google Drive'));
    expect(reconnectDriveBtn).toBeDefined();

    // 5. Must also have the inline Reconnect button in the account box
    const inlineReconnectBtn = buttons.find((b) => b.textContent?.trim() === 'Reconnect');
    expect(inlineReconnectBtn).toBeDefined();
  });

  it('renders green "Connected" badge when Drive is healthy and reconnect is not needed', async () => {
    markDriveConnectedViaServer('pandey.ishaan07@gmail.com');

    const manager = getBackupManager();
    (manager as any).reconnectNeeded = false;
    (manager as any).emitStatus();

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(AccountModal, { open: true, onClose: () => {} }),
          ),
        ),
      );
    });

    const headerPills = Array.from(document.body.querySelectorAll('span'));
    const connectedBadge = headerPills.find((s) => s.textContent?.includes('Connected'));
    expect(connectedBadge).toBeDefined();

    const reconnectBadge = headerPills.find((s) => s.textContent?.includes('Reconnect Needed'));
    expect(reconnectBadge).toBeUndefined();
  });

  it('worker handleGoogleAuthRedirect includes select_account and consent in prompt parameter', () => {
    const env: WorkerEnv = {
      DB: new FakeD1Database(),
      GOOGLE_CLIENT_ID: 'client-id-123',
      GOOGLE_CLIENT_SECRET: 'client-secret-123',
    };

    const req = new Request('http://localhost:5173/api/auth/google/start?return_to=http://localhost:5173');
    const res = handleGoogleAuthRedirect(req, env);

    expect(res.status).toBe(302);
    const location = res.headers.get('Location')!;
    const url = new URL(location);
    expect(url.searchParams.get('prompt')).toContain('consent');
    expect(url.searchParams.get('prompt')).toContain('select_account');
    expect(url.searchParams.get('access_type')).toBe('offline');
  });

  it('worker handleGoogleAuthCallback preserves &drive=1 if refresh token already exists in D1 even if Google omits it on re-consent', async () => {
    const db = new FakeD1Database();
    const env: WorkerEnv = {
      DB: db,
      GOOGLE_CLIENT_ID: 'client-id-123',
      GOOGLE_CLIENT_SECRET: 'client-secret-123',
      STUDENT_EMAIL: 'student@example.com',
    };

    // Pre-seed an existing refresh token in user_meta
    const userId = 'usr_0_student';
    // Use deriveUserId from email
    const reqTest = new Request('http://localhost:5173/api/auth/google/callback?code=test-code&state=http://localhost:5173');

    // Mock fetch for token exchange and userinfo
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('oauth2.googleapis.com/token')) {
        // Simulating Google re-consent where refresh_token is omitted because already granted
        return new Response(
          JSON.stringify({
            access_token: 'fresh-access-token',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            email: 'student@example.com',
            sub: 'google-sub-123',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return fetch(input);
    });

    // Seed existing refresh token in D1 using exact derived userId
    const testUserId = deriveUserId('student@example.com');
    await setUserMeta(env.DB, testUserId, 'google_refresh_token', 'existing-refresh-token');

    const res = await handleGoogleAuthCallback(reqTest, env, mockFetch as any);
    expect(res.status).toBe(302);
    const location = res.headers.get('Location')!;
    expect(location).toContain('auth_success=1');
    expect(location).toContain('drive=1');
  });
});
