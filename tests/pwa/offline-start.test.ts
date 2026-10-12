import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getNetworkStatus,
  subscribeNetworkStatus,
  SHELL_CACHE_KEY,
} from '../../src/lib/pwa/network';

describe('Boundary Test: Offline Start & Network State Detection', () => {
  let originalWindow: any;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('uses versioned cache key matching recall-shell-v1', () => {
    expect(SHELL_CACHE_KEY).toBe('recall-shell-v1');
  });

  it('detects when app starts in offline state', () => {
    const mockNav = { onLine: false } as Navigator;
    expect(getNetworkStatus(mockNav)).toBe('offline');

    const onlineNav = { onLine: true } as Navigator;
    expect(getNetworkStatus(onlineNav)).toBe('online');
  });

  it('notifies subscribers when network switches between online and offline', () => {
    let offlineHandler: (() => void) | undefined;
    let onlineHandler: (() => void) | undefined;

    const mockWin = {
      addEventListener: vi.fn((event, handler) => {
        if (event === 'offline') offlineHandler = handler;
        if (event === 'online') onlineHandler = handler;
      }),
      removeEventListener: vi.fn(),
    } as any;

    const mockNav = { onLine: true } as Navigator;
    const onChange = vi.fn();

    const unsubscribe = subscribeNetworkStatus(onChange, mockWin);

    expect(mockWin.addEventListener).toHaveBeenCalledWith('offline', expect.any(Function));
    expect(mockWin.addEventListener).toHaveBeenCalledWith('online', expect.any(Function));

    // Simulate going offline
    (mockNav as any).onLine = false;
    offlineHandler?.();
    expect(onChange).toHaveBeenCalledWith('offline');

    // Simulate coming back online
    (mockNav as any).onLine = true;
    onlineHandler?.();
    expect(onChange).toHaveBeenCalledWith('online');

    unsubscribe();
    expect(mockWin.removeEventListener).toHaveBeenCalled();
  });
});
