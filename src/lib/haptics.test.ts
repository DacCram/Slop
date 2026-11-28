// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { haptic, isHapticsEnabled, setHapticsEnabled, initMobileHaptics } from './haptics';

describe('Mobile Haptic Feedback Engine (src/lib/haptics.ts)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setHapticsEnabled(true);
  });

  it('defaults to enabled and persists user toggle preference in localStorage', () => {
    expect(isHapticsEnabled()).toBe(true);
    setHapticsEnabled(false);
    expect(isHapticsEnabled()).toBe(false);
    expect(window.localStorage.getItem('recall.haptics.enabled')).toBe('false');
    setHapticsEnabled(true);
    expect(isHapticsEnabled()).toBe(true);
  });

  it('triggers navigator.vibrate on touch-capable devices and respects disabled state', () => {
    const vibrateSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateSpy,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 5,
      configurable: true,
    });

    const fired = haptic('selection', { force: true });
    expect(fired).toBe(true);
    expect(vibrateSpy).toHaveBeenCalledWith(5);

    vibrateSpy.mockClear();
    setHapticsEnabled(false);
    expect(haptic('medium')).toBe(false);
    expect(vibrateSpy).not.toHaveBeenCalled();
  });

  it('falls back to in-viewport iOS Safari Taptic switch when navigator.vibrate is absent', () => {
    Object.defineProperty(navigator, 'vibrate', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 5,
      configurable: true,
    });

    initMobileHaptics();
    const fired = haptic('tap', { force: true });
    expect(fired).toBe(true);

    const switchInput = document.getElementById('recall-ios-haptic-switch') as HTMLInputElement | null;
    const switchLabel = document.querySelector('label[for="recall-ios-haptic-switch"]') as HTMLLabelElement | null;
    expect(switchInput).not.toBeNull();
    expect(switchInput?.hasAttribute('switch')).toBe(true);
    expect(switchLabel).not.toBeNull();
    expect(switchLabel?.style.bottom).toBe('1px');
    expect(switchLabel?.style.display).not.toBe('none');
  });

  it('triggers haptics on Safari user-agent even when maxTouchPoints is 0', () => {
    Object.defineProperty(navigator, 'vibrate', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 0,
      configurable: true,
    });
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      configurable: true,
    });

    const fired = haptic('selection', { force: true });
    expect(fired).toBe(true);
  });
});
