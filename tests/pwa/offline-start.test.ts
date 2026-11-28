import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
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

  it('verifies high-resolution PNG icon assets and iOS Apple Touch Icon links', () => {
    const publicDir = path.resolve(__dirname, '../../public');
    const appleTouchIconPath = path.join(publicDir, 'apple-touch-icon.png');
    const icon192Path = path.join(publicDir, 'icon-192.png');
    const icon512Path = path.join(publicDir, 'icon-512.png');
    const iconSvgPath = path.join(publicDir, 'icon.svg');

    expect(fs.existsSync(appleTouchIconPath)).toBe(true);
    expect(fs.statSync(appleTouchIconPath).size).toBeGreaterThan(1000);

    expect(fs.existsSync(icon192Path)).toBe(true);
    expect(fs.statSync(icon192Path).size).toBeGreaterThan(1000);

    expect(fs.existsSync(icon512Path)).toBe(true);
    expect(fs.statSync(icon512Path).size).toBeGreaterThan(5000);

    // icon.svg features colour-neutral obsidian & alabaster branding
    const svgContent = fs.readFileSync(iconSvgPath, 'utf8');
    expect(svgContent).toContain('#161617');
    expect(svgContent).toContain('#F7F7F5');
    expect(svgContent).toContain('brand-specular');

    // index.html contains apple-touch-icon links
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('apple-touch-icon.png');
  });
});
