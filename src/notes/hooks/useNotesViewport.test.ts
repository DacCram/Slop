// @vitest-environment jsdom
// The shell used to switch on live width (<=480px), so rotating a phone swapped the read-only
// companion for the desktop editor (closing the open reader) and an iPad in Slide Over got the
// phone companion. It now switches on the device class, which does not change on rotation.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectDeviceClass,
  shouldUsePhoneShell,
  useDeviceShell,
  useKeyboardInsetCssVar,
  type DeviceClass,
  type DeviceEnv,
} from './useNotesViewport';

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipadLegacy:
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  // iPadOS 13+ Safari, a real Mac, and an iPhone on "Request Desktop Website" all send this.
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  androidPhone:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  headlessChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/130.0.0.0 Safari/537.36',
};

function env(partial: Partial<DeviceEnv> & { ua: string }): DeviceEnv {
  return { touchPoints: 0, coarse: false, screenW: 1920, screenH: 1080, ...partial };
}

describe('detectDeviceClass', () => {
  const cases: Array<{ name: string; env: DeviceEnv; expected: DeviceClass }> = [
    {
      name: 'iPhone, portrait screen',
      env: env({ ua: UA.iphone, touchPoints: 5, coarse: true, screenW: 393, screenH: 852 }),
      expected: 'phone',
    },
    {
      name: 'iPhone rotated to landscape (iOS still reports the portrait screen)',
      env: env({ ua: UA.iphone, touchPoints: 5, coarse: true, screenW: 393, screenH: 852 }),
      expected: 'phone',
    },
    {
      name: 'iPhone with a landscape-swapped screen',
      env: env({ ua: UA.iphone, touchPoints: 5, coarse: true, screenW: 932, screenH: 430 }),
      expected: 'phone',
    },
    {
      name: 'iPad with the legacy iPad UA',
      env: env({ ua: UA.ipadLegacy, touchPoints: 5, coarse: true, screenW: 820, screenH: 1180 }),
      expected: 'tablet',
    },
    {
      name: 'iPadOS Safari (Macintosh UA + touch points)',
      env: env({ ua: UA.macSafari, touchPoints: 5, coarse: true, screenW: 1032, screenH: 1376 }),
      expected: 'tablet',
    },
    {
      name: 'iPad mini (smallest iPad screen)',
      env: env({ ua: UA.macSafari, touchPoints: 5, coarse: true, screenW: 744, screenH: 1133 }),
      expected: 'tablet',
    },
    {
      name: 'iPhone on "Request Desktop Website" (Macintosh UA, phone screen)',
      env: env({ ua: UA.macSafari, touchPoints: 5, coarse: true, screenW: 430, screenH: 932 }),
      expected: 'phone',
    },
    {
      name: 'real Mac (no touch points)',
      env: env({ ua: UA.macSafari, touchPoints: 0, coarse: false, screenW: 1512, screenH: 982 }),
      expected: 'desktop',
    },
    {
      name: 'Android phone',
      env: env({ ua: UA.androidPhone, touchPoints: 5, coarse: true, screenW: 412, screenH: 915 }),
      expected: 'phone',
    },
    {
      name: 'Android phone in landscape (Android swaps the screen size)',
      env: env({ ua: UA.androidPhone, touchPoints: 5, coarse: true, screenW: 915, screenH: 412 }),
      expected: 'phone',
    },
    {
      name: 'unfolded foldable (still says Mobile, tablet-sized screen)',
      env: env({ ua: UA.androidPhone, touchPoints: 5, coarse: true, screenW: 673, screenH: 841 }),
      expected: 'tablet',
    },
    {
      name: 'Android tablet (no Mobile token)',
      env: env({ ua: UA.androidTablet, touchPoints: 5, coarse: true, screenW: 800, screenH: 1280 }),
      expected: 'tablet',
    },
    {
      name: 'unknown UA, coarse pointer, tablet-sized screen',
      env: env({ ua: UA.windowsChrome, touchPoints: 10, coarse: true, screenW: 1368, screenH: 912 }),
      expected: 'tablet',
    },
    {
      name: 'Playwright hasTouch at 390px with a Chrome UA (coarse, screen = viewport)',
      env: env({ ua: UA.headlessChrome, touchPoints: 1, coarse: true, screenW: 390, screenH: 844 }),
      expected: 'phone',
    },
    {
      name: 'Windows desktop with a mouse',
      env: env({ ua: UA.windowsChrome }),
      expected: 'desktop',
    },
    {
      name: 'touch laptop whose primary pointer is the trackpad',
      env: env({ ua: UA.windowsChrome, touchPoints: 10, coarse: false, screenW: 1536, screenH: 1024 }),
      expected: 'desktop',
    },
    {
      name: 'coarse pointer with an unknown screen size',
      env: env({ ua: UA.windowsChrome, coarse: true, screenW: 0, screenH: 0 }),
      expected: 'tablet',
    },
  ];

  it.each(cases)('$name -> $expected', ({ env: e, expected }) => {
    expect(detectDeviceClass(e)).toBe(expected);
  });
});

describe('shouldUsePhoneShell', () => {
  const cases: Array<{ name: string; device: DeviceClass; width: number; expected: boolean }> = [
    { name: 'phone portrait', device: 'phone', width: 393, expected: true },
    { name: 'phone landscape keeps the companion', device: 'phone', width: 852, expected: true },
    { name: 'iPad in Slide Over gets the editor', device: 'tablet', width: 375, expected: false },
    { name: 'iPad narrow window (320px)', device: 'tablet', width: 320, expected: false },
    { name: 'iPad full screen', device: 'tablet', width: 1180, expected: false },
    { name: 'desktop window at 360px falls back', device: 'desktop', width: 360, expected: true },
    { name: 'desktop window at 480px falls back', device: 'desktop', width: 480, expected: true },
    { name: 'desktop window at 481px', device: 'desktop', width: 481, expected: false },
    { name: 'desktop full HD', device: 'desktop', width: 1920, expected: false },
  ];

  it.each(cases)('$name', ({ device, width, expected }) => {
    expect(shouldUsePhoneShell(device, width)).toBe(expected);
  });

  it('keeps the Playwright phone checks on the companion whether or not touch reads as coarse', () => {
    for (const width of [360, 375, 390]) {
      for (const coarse of [true, false]) {
        const cls = detectDeviceClass(
          env({ ua: UA.headlessChrome, touchPoints: 1, coarse, screenW: width, screenH: 800 }),
        );
        expect(shouldUsePhoneShell(cls, width)).toBe(true);
      }
    }
  });
});

describe('useDeviceShell', () => {
  let host: HTMLDivElement;
  let root: Root;
  let renders = 0;
  let latest: ReturnType<typeof useDeviceShell> | null = null;

  function Probe() {
    renders += 1;
    latest = useDeviceShell();
    return null;
  }

  function setWidth(w: number) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    renders = 0;
    latest = null;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setWidth(1024);
  });

  it('re-renders only when the shell decision flips, not on every resize', () => {
    // jsdom: desktop UA, no touch, no matchMedia.
    setWidth(1280);
    act(() => root.render(React.createElement(Probe)));
    expect(latest).toEqual({ deviceClass: 'desktop', isPhoneShell: false });
    const afterMount = renders;

    for (const w of [1270, 1100, 900, 700, 520]) {
      setWidth(w);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
    }
    expect(renders).toBe(afterMount);

    setWidth(420);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(latest).toEqual({ deviceClass: 'desktop', isPhoneShell: true });
    const afterFlip = renders;
    expect(afterFlip).toBeGreaterThan(afterMount);

    // Further resizes on the same side of the threshold: React may call the component once
    // more before it settles on the bail-out, but not once per event.
    for (const w of [410, 400, 390, 380, 370, 360]) {
      setWidth(w);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
    }
    expect(renders - afterFlip).toBeLessThanOrEqual(1);
    expect(latest).toEqual({ deviceClass: 'desktop', isPhoneShell: true });
  });
});

describe('useKeyboardInsetCssVar', () => {
  let host: HTMLDivElement;
  let root: Root;
  let renders = 0;
  const vvListeners = new Map<string, Set<() => void>>();
  const vv = {
    width: 390,
    height: 844,
    offsetTop: 0,
    addEventListener: (type: string, cb: () => void) => {
      if (!vvListeners.has(type)) vvListeners.set(type, new Set());
      vvListeners.get(type)!.add(cb);
    },
    removeEventListener: (type: string, cb: () => void) => {
      vvListeners.get(type)?.delete(cb);
    },
  };

  function Probe() {
    renders += 1;
    useKeyboardInsetCssVar();
    return null;
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    renders = 0;
    vvListeners.clear();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
    document.documentElement.style.removeProperty('--notes-keyboard-inset-bottom');
    vi.restoreAllMocks();
  });

  it('writes the keyboard inset to the CSS variable without re-rendering', () => {
    act(() => root.render(React.createElement(Probe)));
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--notes-keyboard-inset-bottom')).toBe('0px');
    const afterMount = renders;

    // iOS keyboard opens: the visual viewport shrinks to 508px.
    vv.height = 508;
    act(() => vvListeners.get('resize')?.forEach((cb) => cb()));
    expect(style.getPropertyValue('--notes-keyboard-inset-bottom')).toBe('336px');

    // Small visual-viewport jitters (URL bar) are not a keyboard.
    vv.height = 790;
    act(() => vvListeners.get('scroll')?.forEach((cb) => cb()));
    expect(style.getPropertyValue('--notes-keyboard-inset-bottom')).toBe('0px');

    expect(renders).toBe(afterMount);
  });

  it('removes its listeners on unmount', () => {
    act(() => root.render(React.createElement(Probe)));
    expect(vvListeners.get('resize')?.size).toBe(1);
    act(() => root.unmount());
    expect(vvListeners.get('resize')?.size).toBe(0);
    expect(vvListeners.get('scroll')?.size).toBe(0);
    root = createRoot(host);
  });
});
