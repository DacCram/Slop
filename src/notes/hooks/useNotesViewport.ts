import { useEffect, useState } from 'react';

export type ViewportTier = 'compact' | 'split' | 'tablet' | 'wide';

export interface NotesViewportInfo {
  width: number;
  height: number;
  tier: ViewportTier;
  keyboardInset: number;
}

export function classifyViewportTier(width: number): ViewportTier {
  if (width < 480) return 'compact';
  if (width < 768) return 'split';
  if (width < 1100) return 'tablet';
  return 'wide';
}

/** What kind of device the app runs on. Unlike the viewport tier, this does not change when a
 *  phone rotates or an iPad window is resized, so the shell no longer flips (and unmounts the
 *  editor or the phone reader) mid-session. */
export type DeviceClass = 'phone' | 'tablet' | 'desktop';

export interface DeviceEnv {
  ua: string;
  touchPoints: number;
  /** `(pointer: coarse)` matches: the primary pointer is a finger. */
  coarse: boolean;
  /** window.screen size in CSS px. iOS always reports it in portrait and Android swaps it on
   *  rotation, so only the short side is used. */
  screenW: number;
  screenH: number;
}

/** A touch device whose screen's short side is below this is a phone (largest iPhone: 440px,
 *  smallest iPad: 744px, unfolded foldables: about 670px and up). */
export const PHONE_MAX_SHORT_SIDE = 600;
/** Desktop windows at or below this width keep the phone companion. The Playwright checks
 *  (360/375/390 px, Chrome UA, hasTouch) rely on it. Tablets never fall back. */
export const DESKTOP_PHONE_FALLBACK_MAX_WIDTH = 480;

export function readDeviceEnv(): DeviceEnv {
  if (typeof window === 'undefined') {
    return { ua: '', touchPoints: 0, coarse: false, screenW: 1280, screenH: 800 };
  }
  let coarse = false;
  try {
    coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  } catch {
    coarse = false;
  }
  const nav = window.navigator;
  const scr = window.screen;
  return {
    ua: nav?.userAgent || '',
    touchPoints: nav?.maxTouchPoints || 0,
    coarse,
    screenW: scr?.width || window.innerWidth,
    screenH: scr?.height || window.innerHeight,
  };
}

export function detectDeviceClass(env: DeviceEnv = readDeviceEnv()): DeviceClass {
  const { ua } = env;
  const shortSide = Math.min(env.screenW, env.screenH);
  const knownShortSide = Number.isFinite(shortSide) && shortSide > 0;
  if (/iPad/.test(ua)) return 'tablet';
  // iPadOS 13+ Safari sends a Macintosh UA; only touch support tells it apart from a Mac. An
  // iPhone on "Request Desktop Website" sends the same UA, but its screen is phone-sized
  // (the smallest iPad's short side is 744px).
  if (/Macintosh/.test(ua) && env.touchPoints > 1) {
    return knownShortSide && shortSide < PHONE_MAX_SHORT_SIDE ? 'phone' : 'tablet';
  }
  if (/iPhone|iPod/.test(ua)) return 'phone';
  if (/Android/.test(ua)) {
    // Android phones say "Mobile" and tablets don't. An unfolded foldable still says
    // "Mobile" but has a tablet-sized screen.
    if (!/Mobile/.test(ua)) return 'tablet';
    return knownShortSide && shortSide >= PHONE_MAX_SHORT_SIDE ? 'tablet' : 'phone';
  }
  if (env.coarse) {
    return knownShortSide && shortSide < PHONE_MAX_SHORT_SIDE ? 'phone' : 'tablet';
  }
  return 'desktop';
}

/** Phones always get the read-only MobileShell, in portrait and landscape. Tablets always get
 *  the editor, even in Slide Over or a narrow window. Desktop windows narrower than 480px
 *  keep the phone companion. */
export function shouldUsePhoneShell(deviceClass: DeviceClass, windowWidth: number): boolean {
  if (deviceClass === 'phone') return true;
  if (deviceClass === 'tablet') return false;
  return windowWidth <= DESKTOP_PHONE_FALLBACK_MAX_WIDTH;
}

export interface DeviceShellInfo {
  deviceClass: DeviceClass;
  isPhoneShell: boolean;
}

function readDeviceShell(): DeviceShellInfo {
  const deviceClass = detectDeviceClass();
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  return { deviceClass, isPhoneShell: shouldUsePhoneShell(deviceClass, width) };
}

/**
 * Device class plus the phone-shell decision. Re-checked on resize and orientation change,
 * but state only changes (and the caller only re-renders) when one of the two values flips,
 * so dragging a desktop window edge no longer re-renders the whole app.
 */
export function useDeviceShell(): DeviceShellInfo {
  const [info, setInfo] = useState<DeviceShellInfo>(readDeviceShell);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const next = readDeviceShell();
      setInfo((prev) =>
        prev.deviceClass === next.deviceClass && prev.isPhoneShell === next.isPhoneShell
          ? prev
          : next,
      );
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return info;
}

export function useIsPhoneShell(): boolean {
  return useDeviceShell().isPhoneShell;
}

function measureKeyboardInset(): number {
  const vv = window.visualViewport;
  const rawInset = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
  return rawInset > 100 ? Math.round(rawInset) : 0;
}

function writeKeyboardInsetVar(inset: number): void {
  document.documentElement.style.setProperty('--notes-keyboard-inset-bottom', `${inset}px`);
}

/**
 * Keeps the `--notes-keyboard-inset-bottom` CSS variable in step with the iOS software
 * keyboard without holding any React state, so the component that mounts it never
 * re-renders because of a resize or a visualViewport scroll.
 */
export function useKeyboardInsetCssVar(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let last = -1;
    const update = () => {
      const inset = measureKeyboardInset();
      if (inset === last) return;
      last = inset;
      writeKeyboardInsetVar(inset);
    };
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);
}

/**
 * Tracks live iPad Split View / Slide Over / Stage Manager window dimensions
 * and iOS software keyboard inset without clamping standalone PWA bottom clearance.
 * Bails out of the state update when nothing changed, so visualViewport scroll events
 * do not re-render the caller.
 */
export function useNotesViewport(): NotesViewportInfo {
  const [info, setInfo] = useState<NotesViewportInfo>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1180;
    const h = typeof window !== 'undefined' ? window.innerHeight : 820;
    return {
      width: w,
      height: h,
      tier: classifyViewportTier(w),
      keyboardInset: 0,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv?.width ?? window.innerWidth);
      const h = Math.round(vv?.height ?? window.innerHeight);
      const keyboardInset = measureKeyboardInset();

      writeKeyboardInsetVar(keyboardInset);

      setInfo((prev) =>
        prev.width === w && prev.height === h && prev.keyboardInset === keyboardInset
          ? prev
          : {
              width: w,
              height: h,
              tier: classifyViewportTier(w),
              keyboardInset,
            },
      );
    };

    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);

  return info;
}
