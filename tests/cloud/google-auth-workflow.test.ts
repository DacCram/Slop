// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FakeD1Database } from '../../worker/fakeD1';
import { resolveReturnOrigin } from '../../worker/auth';
import { handleWorkerRequest } from '../../worker/index';
import type { WorkerEnv } from '../../worker/types';
import { AccountModal } from '../../src/components/AccountModal';
import App from '../../src/App';
import { ToastProvider, useToast } from '../../src/store/ToastContext';
import { StoreProvider } from '../../src/store/StoreContext';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import type { AppData } from '../../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createTestEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    DB: new FakeD1Database(),
    STUDENT_EMAIL: 'student@example.com',
    APP_MASTER_KEY: 'test-master-key-64-character-token-for-personal-mobile-pwa',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    ...overrides,
  };
}

describe('Google OAuth Status, Redirect & Callback Workflow (Worker)', () => {
  it('GET /api/auth/google/status returns configured: true when both ID and SECRET exist', async () => {
    const env = createTestEnv();
    const req = new Request('http://localhost:5173/api/auth/google/status', { method: 'GET' });
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({
      configured: true,
      clientIdConfigured: true,
      clientSecretConfigured: true,
    });
  });

  it('GET /api/auth/google/status returns configured: false when either client ID or secret is missing', async () => {
    // Missing secret
    const env1 = createTestEnv({ GOOGLE_CLIENT_SECRET: undefined });
    const res1 = await handleWorkerRequest(
      new Request('http://localhost:5173/api/auth/google/status', { method: 'GET' }),
      env1,
    );
    expect(await res1.json()).toEqual({
      configured: false,
      clientIdConfigured: true,
      clientSecretConfigured: false,
    });

    // Missing ID
    const env2 = createTestEnv({ GOOGLE_CLIENT_ID: undefined });
    const res2 = await handleWorkerRequest(
      new Request('http://localhost:5173/api/auth/google/status', { method: 'GET' }),
      env2,
    );
    expect(await res2.json()).toEqual({
      configured: false,
      clientIdConfigured: false,
      clientSecretConfigured: true,
    });

    // Neither
    const env3 = createTestEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
    const res3 = await handleWorkerRequest(
      new Request('http://localhost:5173/api/auth/google/status', { method: 'GET' }),
      env3,
    );
    expect(await res3.json()).toEqual({
      configured: false,
      clientIdConfigured: false,
      clientSecretConfigured: false,
    });
  });

  it('handleGoogleAuthRedirect redirects to ?auth_error=google_not_configured when GOOGLE_CLIENT_ID is missing and return_to is provided', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_ID: undefined });
    const req = new Request(
      'http://localhost:5173/api/auth/google/start?return_to=' + encodeURIComponent('http://localhost:5173'),
    );
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(302);
    const location = res.headers.get('Location');
    expect(location).toBe('http://localhost:5173/?auth_error=google_not_configured');
  });

  it('handleGoogleAuthRedirect redirects to ?auth_error=google_not_configured using Referer when return_to param is omitted', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_ID: undefined });
    const req = new Request('http://localhost:5173/api/auth/google/start', {
      headers: { Referer: 'http://localhost:5173/account' },
    });
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(302);
    const location = res.headers.get('Location');
    expect(location).toBe('http://localhost:5173/?auth_error=google_not_configured');
  });

  it('handleGoogleAuthRedirect returns 500 JSON if Accept: application/json is explicitly sent', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_ID: undefined });
    const req = new Request(
      'http://localhost:5173/api/auth/google/start?return_to=' + encodeURIComponent('http://localhost:5173'),
      {
        headers: { Accept: 'application/json' },
      },
    );
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toBe('GOOGLE_CLIENT_ID not configured');
  });

  it('handleGoogleAuthRedirect returns 500 JSON if no return origin or Referer is available', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_ID: undefined });
    const req = new Request('http://localhost:5173/api/auth/google/start');
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toBe('GOOGLE_CLIENT_ID not configured');
  });

  it('handleGoogleAuthCallback redirects back to state origin with ?auth_error=google_credentials_missing if credentials missing', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_SECRET: undefined });
    const req = new Request(
      'http://localhost:5173/api/auth/google/callback?code=mock-code&state=' +
        encodeURIComponent('http://localhost:5173'),
    );
    const res = await handleWorkerRequest(req, env);

    expect(res.status).toBe(302);
    const location = res.headers.get('Location');
    expect(location).toBe('http://localhost:5173/?auth_error=google_credentials_missing');
  });
});

describe('OAuth Return Origin Allowlist (resolveReturnOrigin & Redirects)', () => {
  const SELF_ORIGIN = 'https://recall.recall-flashcards.workers.dev';

  it('resolveReturnOrigin accepts selfOrigin, localhost/127.0.0.1, slopcards.pages.dev, preview subdomains, and workers.dev origins', () => {
    expect(resolveReturnOrigin(SELF_ORIGIN, SELF_ORIGIN)).toBe(SELF_ORIGIN);
    expect(resolveReturnOrigin('http://localhost:5173/study', SELF_ORIGIN)).toBe('http://localhost:5173');
    expect(resolveReturnOrigin('https://127.0.0.1:8787', SELF_ORIGIN)).toBe('https://127.0.0.1:8787');
    expect(resolveReturnOrigin('https://slopcards.pages.dev', SELF_ORIGIN)).toBe('https://slopcards.pages.dev');
    expect(resolveReturnOrigin('https://slopcards.pages.dev/decks/1?tab=learn', SELF_ORIGIN)).toBe(
      'https://slopcards.pages.dev',
    );
    expect(resolveReturnOrigin('https://preview-123.slopcards.pages.dev', SELF_ORIGIN)).toBe(
      'https://preview-123.slopcards.pages.dev',
    );
    expect(resolveReturnOrigin('https://abc-42.slopcards.pages.dev/callback', SELF_ORIGIN)).toBe(
      'https://abc-42.slopcards.pages.dev',
    );
    expect(
      resolveReturnOrigin('https://recall.recall-flashcards.workers.dev', 'https://slopcards.recall-flashcards.workers.dev'),
    ).toBe('https://recall.recall-flashcards.workers.dev');
    expect(
      resolveReturnOrigin('https://slopcards.recall-flashcards.workers.dev', SELF_ORIGIN),
    ).toBe('https://slopcards.recall-flashcards.workers.dev');
    expect(resolveReturnOrigin('https://slopnotes.pages.dev', SELF_ORIGIN)).toBe(
      'https://slopnotes.pages.dev',
    );
    expect(resolveReturnOrigin('https://preview-123.slopnotes.pages.dev', SELF_ORIGIN)).toBe(
      'https://preview-123.slopnotes.pages.dev',
    );
    expect(
      resolveReturnOrigin('https://slopnotes.recall-flashcards.workers.dev', SELF_ORIGIN),
    ).toBe('https://slopnotes.recall-flashcards.workers.dev');
  });

  it('resolveReturnOrigin rejects untrusted, spoofed, or insecure origins and falls back to selfOrigin', () => {
    const untrusted = [
      null,
      '',
      'https://evil.example.com',
      'https://slopcards.pages.dev.evil.com',
      'https://slopnotes.pages.dev.evil.com',
      'https://evil-slopcards.pages.dev',
      'https://nested.preview.slopcards.pages.dev',
      'http://slopcards.pages.dev',
      'http://slopnotes.pages.dev',
      'http://preview-123.slopcards.pages.dev',
      'https://preview-123.slopcards.pages.dev:8443',
      'javascript:alert(1)',
      '//evil.example.com',
    ];

    for (const candidate of untrusted) {
      expect(resolveReturnOrigin(candidate, SELF_ORIGIN)).toBe(SELF_ORIGIN);
    }
  });

  it('handleGoogleAuthRedirect preserves trusted slopcards.pages.dev and preview origins in OAuth state and rejects untrusted origins', async () => {
    const env = createTestEnv();

    const prodReq = new Request(
      `${SELF_ORIGIN}/api/auth/google/start?return_to=${encodeURIComponent('https://slopcards.pages.dev')}`,
    );
    const prodRes = await handleWorkerRequest(prodReq, env);
    expect(prodRes.status).toBe(302);
    const prodLocation = new URL(prodRes.headers.get('Location')!);
    expect(prodLocation.origin).toBe('https://accounts.google.com');
    expect(prodLocation.searchParams.get('state')).toBe('https://slopcards.pages.dev');

    const previewReq = new Request(
      `${SELF_ORIGIN}/api/auth/google/start?return_to=${encodeURIComponent('https://preview-123.slopcards.pages.dev')}`,
    );
    const previewRes = await handleWorkerRequest(previewReq, env);
    expect(previewRes.status).toBe(302);
    const previewLocation = new URL(previewRes.headers.get('Location')!);
    expect(previewLocation.searchParams.get('state')).toBe('https://preview-123.slopcards.pages.dev');

    const evilReq = new Request(
      `${SELF_ORIGIN}/api/auth/google/start?return_to=${encodeURIComponent('https://evil.example.com')}`,
    );
    const evilRes = await handleWorkerRequest(evilReq, env);
    expect(evilRes.status).toBe(302);
    const evilLocation = new URL(evilRes.headers.get('Location')!);
    expect(evilLocation.searchParams.get('state')).toBe(SELF_ORIGIN);
  });

  it('handleGoogleAuthRedirect error path returns to trusted slopcards origins and falls back to selfOrigin for evil domains', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_ID: undefined });

    const trustedRes = await handleWorkerRequest(
      new Request(
        `${SELF_ORIGIN}/api/auth/google/start?return_to=${encodeURIComponent('https://preview-123.slopcards.pages.dev')}`,
      ),
      env,
    );
    expect(trustedRes.status).toBe(302);
    expect(trustedRes.headers.get('Location')).toBe(
      'https://preview-123.slopcards.pages.dev/?auth_error=google_not_configured',
    );

    const evilRes = await handleWorkerRequest(
      new Request(
        `${SELF_ORIGIN}/api/auth/google/start?return_to=${encodeURIComponent('https://evil.example.com')}`,
      ),
      env,
    );
    expect(evilRes.status).toBe(302);
    expect(evilRes.headers.get('Location')).toBe(`${SELF_ORIGIN}/?auth_error=google_not_configured`);
  });

  it('handleGoogleAuthCallback falls back to selfOrigin when state is untrusted and redirects to slopcards.pages.dev when trusted', async () => {
    const env = createTestEnv({ GOOGLE_CLIENT_SECRET: undefined });

    const trustedRes = await handleWorkerRequest(
      new Request(
        `${SELF_ORIGIN}/api/auth/google/callback?code=mock-code&state=${encodeURIComponent('https://slopcards.pages.dev')}`,
      ),
      env,
    );
    expect(trustedRes.status).toBe(302);
    expect(trustedRes.headers.get('Location')).toBe(
      'https://slopcards.pages.dev/?auth_error=google_credentials_missing',
    );

    const evilRes = await handleWorkerRequest(
      new Request(
        `${SELF_ORIGIN}/api/auth/google/callback?code=mock-code&state=${encodeURIComponent('https://evil.example.com')}`,
      ),
      env,
    );
    expect(evilRes.status).toBe(302);
    expect(evilRes.headers.get('Location')).toBe(`${SELF_ORIGIN}/?auth_error=google_credentials_missing`);
  });
});

describe('AccountModal Google Drive Preflight Check UI', () => {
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

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('does NOT navigate away and displays guidance error when /api/auth/google/status returns configured: false', async () => {
    // Mock fetch for /api/auth/google/status returning configured: false
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/auth/google/status')) {
        return new Response(
          JSON.stringify({
            configured: false,
            clientIdConfigured: false,
            clientSecretConfigured: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as any;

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

    // Find the Connect Google Drive button (Modal renders in document.body via portal)
    const buttons = Array.from(document.body.querySelectorAll('button'));
    const connectDriveBtn = buttons.find((b) => b.textContent?.includes('Connect Google Drive'));
    expect(connectDriveBtn).toBeDefined();

    // Click it
    await act(async () => {
      connectDriveBtn!.click();
    });

    // Check that inline error is rendered
    expect(document.body.textContent).toContain('Google OAuth credentials are not configured on your Cloudflare Worker');
    expect(document.body.textContent).toContain('npx wrangler secret put GOOGLE_CLIENT_ID');
    expect(document.body.textContent).toContain('npx wrangler secret put GOOGLE_CLIENT_SECRET');
    expect(document.body.textContent).toContain('Your browser-only Drive backups continue to work while this tab is open');
  });

  it('does NOT navigate away and displays guidance error when /api/auth/google/status fetch fails', async () => {
    // Mock fetch to simulate network error or 500
    globalThis.fetch = vi.fn(async () => {
      throw new Error('Network failure');
    }) as any;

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

    const buttons = Array.from(document.body.querySelectorAll('button'));
    const connectDriveBtn = buttons.find((b) => b.textContent?.includes('Connect Google Drive'));
    expect(connectDriveBtn).toBeDefined();

    await act(async () => {
      connectDriveBtn!.click();
    });

    expect(document.body.textContent).toContain('Google OAuth credentials are not configured on your Cloudflare Worker');
  });
});

describe('App OAuth Return Error Handling', () => {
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

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    window.history.replaceState({}, '', '/');
  });

  it('detects auth_error in URL query, pushes friendly toast, and cleans URL', async () => {
    window.history.pushState({}, '', '/?auth_error=google_not_configured');
    expect(window.location.search).toBe('?auth_error=google_not_configured');

    await act(async () => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(App),
          ),
        ),
      );
    });

    // Check that toast message is rendered in the document
    expect(document.body.textContent).toContain(
      'Persistent Google Drive connection requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the Cloudflare Worker. Set them using wrangler secret put.',
    );

    // URL search params must be cleaned up
    expect(window.location.search).toBe('');
  });
});

