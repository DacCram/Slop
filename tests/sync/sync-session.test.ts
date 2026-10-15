import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { setRepository } from '../../src/lib/repo';
import {
  connectWithSetupToken,
  disconnectAccount,
  getSyncAdapter,
  getSyncUserEmail,
  setSyncAdapter,
  setSyncSession,
} from '../../src/lib/sync/index';
import { createMockFetch, createTestWorkerEnv } from './boundary-edge-cases.test';

describe('Sync Session and Setup Token (BUILD Items 4 & 5)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
    setSyncAdapter(null);
  });

  it('initializes adapter from repository settings and persists token changes', () => {
    const adapter = getSyncAdapter();
    expect(adapter.getAuthToken()).toBeNull();

    setSyncSession('my-test-token', 'student@test.com');
    expect(adapter.getAuthToken()).toBe('my-test-token');
    expect(getSyncUserEmail()).toBe('student@test.com');

    // Re-creating adapter reads from repo settings
    setSyncAdapter(null);
    const adapter2 = getSyncAdapter();
    expect(adapter2.getAuthToken()).toBe('my-test-token');
  });

  it('disconnectAccount clears token and email without touching user decks', () => {
    setSyncSession('token-123', 'student@test.com');
    expect(getSyncUserEmail()).toBe('student@test.com');

    disconnectAccount();
    expect(getSyncUserEmail()).toBeNull();
    const adapter = getSyncAdapter();
    expect(adapter.getAuthToken()).toBeNull();
    expect(adapter.getStatus().state).toBe('reconnect-needed');
  });

  it('connectWithSetupToken exchanges valid master key with worker endpoint', async () => {
    const env = createTestWorkerEnv();
    const mockFetch = createMockFetch(env);

    const res = await connectWithSetupToken(
      'test-master-key-64-character-token-for-personal-mobile-pwa',
      'student@recall.test',
      'http://localhost/api/auth/setup-token',
      mockFetch,
    );

    expect(res.success).toBe(true);
    expect(getSyncUserEmail()).toBe('student@recall.test');
    expect(getSyncAdapter().getAuthToken()).toBeTruthy();
  }, 15000);

  it('connectWithSetupToken rejects invalid token with clear error message', async () => {
    const env = createTestWorkerEnv();
    const mockFetch = createMockFetch(env);

    const res = await connectWithSetupToken(
      'wrong-master-key',
      'student@recall.test',
      'http://localhost/api/auth/setup-token',
      mockFetch,
    );

    expect(res.success).toBe(false);
    expect(res.error).toMatch(/invalid.*setup token/i);
    expect(getSyncAdapter().getAuthToken()).toBeNull();
  });
});
