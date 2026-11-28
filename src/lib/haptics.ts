/**
 * src/lib/haptics.ts
 *
 * Zero-overhead mobile haptic feedback utility with first-class iOS Safari support.
 * - Uses navigator.vibrate on Android / supporting mobile browsers.
 * - Uses the canonical iOS 17.4+/18+ `<label><input type="checkbox" switch></label>`
 *   WebKit Taptic Engine trigger executed synchronously inside trusted `touchend` /
 *   `click` user gestures (`ios-haptics` technique).
 * - Unlocks a shared Web Audio API context on first touch and fires a 3ms
 *   Apple-style Taptic impulse transient (`240Hz -> 75Hz`) so iOS Safari always
 *   delivers immediate tactile/acoustic micro-feedback.
 * - Respects `prefers-reduced-motion: reduce` and user setting (`recall.haptics.enabled`).
 */

import { readSetting, writeSetting } from './repo';

export type HapticPattern =
  | 'tap'
  | 'light'
  | 'selection'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error';

const SETTING_HAPTICS_ENABLED = 'recall.haptics.enabled';
const MIN_INTERVAL_MS = 24;
const IOS_SWITCH_ID = 'recall-ios-haptic-switch';

const VIBRATE_PATTERNS: Record<HapticPattern, number | number[]> = {
  selection: 5,
  tap: 8,
  light: 8,
  medium: 14,
  heavy: 22,
  success: [10, 36, 14],
  warning: [16, 44, 12],
  error: [22, 40, 22],
};

let lastFiredAt = 0;
let cachedEnabled: boolean | null = null;
let reducedMotionMedia: MediaQueryList | null = null;
let iosSwitchLabel: HTMLLabelElement | null = null;
let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let mobileDelegationInitialized = false;
let isInsideInternalClick = false;

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  if (!reducedMotionMedia) {
    reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  }
  return reducedMotionMedia.matches;
}

export function isHapticsEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  if (typeof window === 'undefined') return false;
  try {
    const raw = readSetting(SETTING_HAPTICS_ENABLED);
    cachedEnabled = raw === null ? true : raw !== 'false';
  } catch {
    cachedEnabled = true;
  }
  return cachedEnabled;
}

export function setHapticsEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  if (typeof window === 'undefined') return;
  try {
    writeSetting(SETTING_HAPTICS_ENABLED, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors in private mode
  }
}

export function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined') {
    if (navigator.maxTouchPoints > 0) return true;
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua)) return true;
    // Detect Safari (iOS & macOS Force Touch trackpad / WebKit switch support)
    if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR/i.test(ua)) return true;
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches;
  }
  return false;
}

function ensurePersistentIosSwitch(): HTMLLabelElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (iosSwitchLabel && document.body.contains(iosSwitchLabel)) {
    return iosSwitchLabel;
  }
  try {
    const existing = document.querySelector(`label[for="${IOS_SWITCH_ID}"]`) as HTMLLabelElement | null;
    if (existing) {
      iosSwitchLabel = existing;
      return existing;
    }

    const label = document.createElement('label');
    label.htmlFor = IOS_SWITCH_ID;
    label.setAttribute('aria-hidden', 'true');
    label.setAttribute('data-haptic-engine', 'ios-switch');
    // Crucial for WebKit iOS Safari 17.4+ / 18+: element MUST NOT be display:none,
    // otherwise WebKit skips the layout/render object and suppresses the Taptic Engine.
    label.style.position = 'fixed';
    label.style.bottom = '1px';
    label.style.left = '1px';
    label.style.width = '1px';
    label.style.height = '1px';
    label.style.opacity = '0.001';
    label.style.pointerEvents = 'none';
    label.style.overflow = 'hidden';
    label.style.zIndex = '-1';

    const input = document.createElement('input');
    input.id = IOS_SWITCH_ID;
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    input.style.width = '1px';
    input.style.height = '1px';
    input.style.opacity = '0.001';
    input.style.pointerEvents = 'none';

    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitchLabel = label;
    return label;
  } catch {
    return null;
  }
}

function unlockAndGetAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    if (!audioUnlocked && sharedAudioCtx) {
      const silentBuf = sharedAudioCtx.createBuffer(1, 1, 22050);
      const src = sharedAudioCtx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(sharedAudioCtx.destination);
      src.start(0);
      audioUnlocked = true;
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function fireWebAudioTactilePulse(pattern: HapticPattern): void {
  const ctx = unlockAndGetAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Crisp 3.5ms Apple Taptic-style impulse (220Hz -> 68Hz pitch drop)
    const durationSec = pattern === 'heavy' || pattern === 'error' ? 0.006 : pattern === 'medium' ? 0.0045 : 0.0032;
    const startFreq = pattern === 'selection' || pattern === 'light' ? 240 : 195;
    const endFreq = 62;
    const peakGain = pattern === 'heavy' || pattern === 'error' ? 0.22 : pattern === 'selection' ? 0.11 : 0.16;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + durationSec);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.0006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.0005);
  } catch {
    // Ignore audio context restrictions
  }
}

function fireIosSwitchTaptic(pattern: HapticPattern = 'tap'): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    isInsideInternalClick = true;
    // 1. Canonical ios-haptics ephemeral switch click (works in iOS Safari 17.4+ & 18+)
    // Element must be rendered in viewport (not display:none) so WebKit creates a RenderSwitch.
    const ephemeralLabel = document.createElement('label');
    ephemeralLabel.ariaHidden = 'true';
    ephemeralLabel.setAttribute('data-haptic-engine', 'ios-switch');
    ephemeralLabel.style.position = 'fixed';
    ephemeralLabel.style.bottom = '1px';
    ephemeralLabel.style.left = '1px';
    ephemeralLabel.style.width = '1px';
    ephemeralLabel.style.height = '1px';
    ephemeralLabel.style.opacity = '0.001';
    ephemeralLabel.style.pointerEvents = 'none';
    ephemeralLabel.style.overflow = 'hidden';
    ephemeralLabel.style.zIndex = '-1';

    const ephemeralInput = document.createElement('input');
    ephemeralInput.type = 'checkbox';
    ephemeralInput.setAttribute('switch', '');
    ephemeralInput.style.width = '1px';
    ephemeralInput.style.height = '1px';
    ephemeralInput.style.opacity = '0.001';
    ephemeralLabel.appendChild(ephemeralInput);

    document.body.appendChild(ephemeralLabel);
    ephemeralLabel.click();
    ephemeralLabel.remove();

    // 2. Also toggle persistent rendered switch node
    const persistent = ensurePersistentIosSwitch();
    if (persistent) {
      persistent.click();
    }

    // 3. Multi-pulse patterns (success / warning / error) fire a second Taptic beat
    if (pattern === 'success' || pattern === 'warning' || pattern === 'error') {
      setTimeout(() => {
        try {
          isInsideInternalClick = true;
          persistent?.click();
          fireWebAudioTactilePulse(pattern);
        } catch {} finally {
          isInsideInternalClick = false;
        }
      }, pattern === 'success' ? 65 : 80);
    }

    // 3. Fire crisp Web Audio Taptic impulse
    fireWebAudioTactilePulse(pattern);
    return true;
  } catch {
    return false;
  } finally {
    isInsideInternalClick = false;
  }
}

/**
 * Triggers a non-blocking haptic pulse on mobile / touch devices.
 * Safe to call in any event handler on desktop or SSR (no-op).
 */
export function haptic(pattern: HapticPattern = 'tap', options?: { force?: boolean }): boolean {
  if (isInsideInternalClick) return false;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!options?.force && (!isHapticsEnabled() || isReducedMotion())) return false;

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!options?.force && now - lastFiredAt < MIN_INTERVAL_MS) return false;
  lastFiredAt = now;

  try {
    if (typeof navigator.vibrate === 'function') {
      const didVibrate = navigator.vibrate(VIBRATE_PATTERNS[pattern] ?? 8);
      if (didVibrate) return true;
    }
    if (isCoarsePointerDevice()) {
      return fireIosSwitchTaptic(pattern);
    }
  } catch {
    // Ignore restricted/unsupported environments
  }
  return false;
}

/**
 * Registers a delegated listener on document so that interactive taps on iOS Safari
 * trigger the Taptic switch inside a synchronous trusted user activation gesture
 * (`touchend` / `click`).
 */
export function initMobileHaptics(): void {
  if (mobileDelegationInitialized || typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }
  mobileDelegationInitialized = true;

  const interactiveSelector =
    'button, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], a[href], summary, input[type="checkbox"], input[type="radio"], .liquid-glass-deck-card';

  let touchStartX = 0;
  let touchStartY = 0;

  document.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches && e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
      unlockAndGetAudioContext();
    },
    { passive: true, capture: true },
  );

  const handleTrustedActivation = (event: Event) => {
    if (isInsideInternalClick) return;
    if (!isCoarsePointerDevice() || !isHapticsEnabled() || isReducedMotion()) return;

    if (event.type === 'touchend' && 'changedTouches' in event) {
      const te = event as TouchEvent;
      if (te.changedTouches && te.changedTouches.length === 1) {
        const dx = Math.abs(te.changedTouches[0].clientX - touchStartX);
        const dy = Math.abs(te.changedTouches[0].clientY - touchStartY);
        if (dx > 12 || dy > 12) return; // User was scrolling/swiping, not tapping
      }
    }

    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('[data-haptic-engine="ios-switch"]')) return;

    const interactive = target.closest(interactiveSelector) as HTMLElement | null;
    if (!interactive) return;
    if ((interactive as HTMLButtonElement).disabled || interactive.getAttribute('aria-disabled') === 'true') {
      return;
    }

    const customPattern = (interactive.getAttribute('data-haptic') as HapticPattern | null) || 'selection';
    haptic(customPattern);
  };

  if (document.body) {
    ensurePersistentIosSwitch();
  } else {
    window.addEventListener('DOMContentLoaded', () => ensurePersistentIosSwitch(), { once: true });
  }

  document.addEventListener('pointerup', handleTrustedActivation, { passive: true, capture: true });
  document.addEventListener('touchend', handleTrustedActivation, { passive: true, capture: true });
  document.addEventListener('click', handleTrustedActivation, { capture: true });
}
