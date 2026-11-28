// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SurfMode, SURF_DIRECT_URL, SURF_EMBED_URL, isTouchSizedViewport } from './SurfMode';
import { computeHash, normalizeStudyMode, parseHash } from '../App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setViewport(width: number, height: number, coarsePointer = false) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('pointer: coarse') ? coarsePointer : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('SurfMode (surfd.net embed)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = globalThis.fetch;
  const originalOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  beforeEach(() => {
    setViewport(1280, 800, false);
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = originalFetch;
    if (originalOnLine) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLine);
    }
    vi.restoreAllMocks();
  });

  it('renders iframe with exact URL, pointer-lock + fullscreen attributes, and hides loading after probe + load', async () => {
    let resolveFetch!: () => void;
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = () => resolve({} as Response);
        }),
    );
    const onExit = vi.fn();

    act(() => {
      root.render(createElement(SurfMode, { onExit }));
    });

    expect(container.querySelector('[data-testid="surf-loading"]')).not.toBeNull();
    const iframe = container.querySelector<HTMLIFrameElement>('[data-testid="surf-iframe"]');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('src')).toBe(SURF_EMBED_URL);
    expect(iframe?.getAttribute('allow')).toBe('pointer-lock; fullscreen');
    expect(iframe?.hasAttribute('allowfullscreen')).toBe(true);

    await act(async () => {
      resolveFetch();
    });

    // Still loading until iframe fires load event
    expect(container.querySelector('[data-testid="surf-loading"]')).not.toBeNull();

    act(() => {
      iframe?.dispatchEvent(new Event('load'));
    });

    expect(container.querySelector('[data-testid="surf-loading"]')).toBeNull();
    expect(container.querySelector('[data-testid="surf-error"]')).toBeNull();

    // Back to Study triggers onExit
    const backBtn = container.querySelector<HTMLButtonElement>('[data-testid="surf-back-to-study"]');
    expect(backBtn?.textContent).toContain('Back to Study');
    act(() => {
      backBtn?.click();
    });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('shows themed error state with direct utopia link when surfd.net cannot be reached', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await act(async () => {
      root.render(createElement(SurfMode, { onExit: vi.fn() }));
    });

    const err = container.querySelector('[data-testid="surf-error"]');
    expect(err).not.toBeNull();
    expect(err?.textContent).toContain('Surf could not be reached');

    const link = container.querySelector<HTMLAnchorElement>('[data-testid="surf-direct-link"]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(SURF_DIRECT_URL);
    expect(link?.getAttribute('target')).toBe('_blank');
  });

  it('shows error state immediately when offline', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });

    act(() => {
      root.render(createElement(SurfMode, { onExit: vi.fn() }));
    });

    expect(container.querySelector('[data-testid="surf-error"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="surf-iframe"]')).toBeNull();
  });

  it('shows desktop-only note instead of loading iframe on touch-sized viewports, while allowing iPad-sized viewports', () => {
    setViewport(390, 844, true);
    expect(isTouchSizedViewport()).toBe(true);

    act(() => {
      root.render(createElement(SurfMode, { onExit: vi.fn() }));
    });

    expect(container.querySelector('[data-testid="surf-desktop-only"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="surf-iframe"]')).toBeNull();

    // Landscape phone with coarse pointer and short height
    setViewport(844, 390, true);
    expect(isTouchSizedViewport()).toBe(true);

    // iPad with keyboard (portrait or landscape >= 768px wide and >= 500px tall)
    setViewport(768, 1024, true);
    expect(isTouchSizedViewport()).toBe(false);
    setViewport(1024, 768, true);
    expect(isTouchSizedViewport()).toBe(false);
  });

  it('routes #/study/all/surf cleanly and keeps Surf out of TopNav, StudyModeSwitcher, and Sidebar', () => {
    expect(normalizeStudyMode('surf')).toBe('surf');
    expect(parseHash('#/study/all/surf')).toEqual({ activeDeckId: 'all', mode: 'surf' });
    expect(
      computeHash({
        activeDeckId: 'all',
        activeFolderId: null,
        currentNavView: 'home',
        mode: 'surf',
      }),
    ).toBe('#/study/all/surf');

    const topNav = readFileSync(resolve(process.cwd(), 'src/components/TopNav.tsx'), 'utf8');
    const switcher = readFileSync(resolve(process.cwd(), 'src/components/StudyModeSwitcher.tsx'), 'utf8');
    const sidebar = readFileSync(resolve(process.cwd(), 'src/components/Sidebar.tsx'), 'utf8');
    const surfSource = readFileSync(resolve(process.cwd(), 'src/modes/SurfMode.tsx'), 'utf8');

    expect(topNav).not.toContain("'surf'");
    expect(switcher).not.toContain("'surf'");
    expect(sidebar).not.toContain("'surf'");
    expect(surfSource).not.toContain('\u2014');
    expect(surfSource).not.toContain('keydown');
  });
});
