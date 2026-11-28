// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import App from '../../src/App';
import { setRepository } from '../../src/lib/repo';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';
import { ToastProvider } from '../../src/store/ToastContext';
import { StoreProvider } from '../../src/store/StoreContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fireTouchEvent(
  element: HTMLElement,
  type: 'touchstart' | 'touchmove' | 'touchend',
  coords: { clientX: number; clientY: number }[],
) {
  const touches = coords.map((c, i) => ({
    identifier: i,
    target: element,
    clientX: c.clientX,
    clientY: c.clientY,
    pageX: c.clientX,
    pageY: c.clientY,
    screenX: c.clientX,
    screenY: c.clientY,
  }));
  const ev = new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    touches: type === 'touchend' ? [] : (touches as unknown as Touch[]),
    changedTouches: touches as unknown as Touch[],
  });
  element.dispatchEvent(ev);
}

describe('Mobile Homepage Swipe Menu Gesture', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('opens mobile sidebar menu when user swipes right on the homepage', async () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(App, null),
          ),
        ),
      );
    });

    const homepageMain = container.querySelector('[data-testid="homepage-main"]') as HTMLElement;
    expect(homepageMain).toBeTruthy();

    const sidebarAside = container.querySelector('[data-testid="sidebar-aside"]') as HTMLElement;
    expect(sidebarAside).toBeTruthy();
    expect(sidebarAside.className).toContain('-translate-x-full');

    // Simulate swipe right: start at x=20, move to x=100 (deltaX = +80, deltaY = 0)
    await act(async () => {
      fireTouchEvent(homepageMain, 'touchstart', [{ clientX: 20, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchmove', [{ clientX: 100, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchend', [{ clientX: 100, clientY: 150 }]);
    });

    // Sidebar drawer opens: translates into view (translate-x-0) and removes -translate-x-full
    expect(sidebarAside.className).toContain('translate-x-0');
    expect(sidebarAside.className).not.toContain('-translate-x-full');

    // Backdrop is displayed
    const backdrop = container.querySelector('[data-testid="sidebar-mobile-backdrop"]');
    expect(backdrop).toBeTruthy();
  });

  it('does NOT open mobile sidebar when vertically scrolling down the homepage', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(App, null),
          ),
        ),
      );
    });

    const homepageMain = container.querySelector('[data-testid="homepage-main"]') as HTMLElement;
    const sidebarAside = container.querySelector('[data-testid="sidebar-aside"]') as HTMLElement;
    expect(sidebarAside.className).toContain('-translate-x-full');

    // Simulate vertical scroll: deltaX = +10, deltaY = +120
    act(() => {
      fireTouchEvent(homepageMain, 'touchstart', [{ clientX: 50, clientY: 100 }]);
      fireTouchEvent(homepageMain, 'touchmove', [{ clientX: 60, clientY: 220 }]);
      fireTouchEvent(homepageMain, 'touchend', [{ clientX: 60, clientY: 220 }]);
    });

    // Sidebar remains closed
    expect(sidebarAside.className).toContain('-translate-x-full');
  });

  it('does NOT open mobile sidebar when swiping left on the homepage', () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(App, null),
          ),
        ),
      );
    });

    const homepageMain = container.querySelector('[data-testid="homepage-main"]') as HTMLElement;
    const sidebarAside = container.querySelector('[data-testid="sidebar-aside"]') as HTMLElement;
    expect(sidebarAside.className).toContain('-translate-x-full');

    // Simulate swipe left: deltaX = -80, deltaY = 0
    act(() => {
      fireTouchEvent(homepageMain, 'touchstart', [{ clientX: 120, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchmove', [{ clientX: 40, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchend', [{ clientX: 40, clientY: 150 }]);
    });

    // Sidebar remains closed
    expect(sidebarAside.className).toContain('-translate-x-full');
  });

  it('closes open mobile sidebar when swiping left on the sidebar drawer', async () => {
    act(() => {
      root.render(
        createElement(
          ToastProvider,
          null,
          createElement(
            StoreProvider,
            null,
            createElement(App, null),
          ),
        ),
      );
    });

    const homepageMain = container.querySelector('[data-testid="homepage-main"]') as HTMLElement;
    const sidebarAside = container.querySelector('[data-testid="sidebar-aside"]') as HTMLElement;

    // 1. Open sidebar via swipe right
    await act(async () => {
      fireTouchEvent(homepageMain, 'touchstart', [{ clientX: 20, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchmove', [{ clientX: 100, clientY: 150 }]);
      fireTouchEvent(homepageMain, 'touchend', [{ clientX: 100, clientY: 150 }]);
    });

    expect(sidebarAside.className).toContain('translate-x-0');

    // 2. Swipe left on the sidebar drawer: deltaX = -70, deltaY = 0
    await act(async () => {
      fireTouchEvent(sidebarAside, 'touchstart', [{ clientX: 150, clientY: 200 }]);
      fireTouchEvent(sidebarAside, 'touchmove', [{ clientX: 80, clientY: 200 }]);
      fireTouchEvent(sidebarAside, 'touchend', [{ clientX: 80, clientY: 200 }]);
    });

    // Sidebar closes
    expect(sidebarAside.className).toContain('-translate-x-full');
  });

  it('guarantees zero em dashes across modified files', () => {
    const files = [
      'src/App.tsx',
      'src/components/Sidebar.tsx',
    ];

    for (const f of files) {
      const content = fs.readFileSync(path.resolve(__dirname, '../../', f), 'utf8');
      expect(content, `File ${f} contains em dash`).not.toContain('\u2014');
    }
  });
});
