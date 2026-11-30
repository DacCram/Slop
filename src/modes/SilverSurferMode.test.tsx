// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SilverSurferMode } from './SilverSurferMode';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';
import { writeSetting } from '../lib/repo';
import { GAME_BREAK_TIMER_KEY } from '../lib/games/gameBreakTimer';
import { GAME_OVER_HEADLINES, GAME_OVER_QUIPS, saveSilverSurferHighScore } from '../games/silver-surfer';
import type { Deck } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SilverSurferMode UI & True Clone Verification (Sections 1–9)', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockDeck: Deck = {
    id: 'deck-surfer',
    name: 'Orbital Mechanics',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'Delta-v',
        back: 'Impulse per unit of spacecraft mass needed to perform a maneuver',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'new',
      },
      {
        id: 'c2',
        front: 'Specific Impulse',
        back: 'How effectively a rocket uses propellant',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-16',
        state: 'new',
      },
    ],
  };

  beforeEach(() => {
    writeSetting(GAME_BREAK_TIMER_KEY, 'false');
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

  it('renders start screen with title "SILVER SURFER", tagline, controls footer, and starts on click or Space', () => {
    const onExit = vi.fn();

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
              onExit,
            }),
          ),
        ),
      );
    });

    // Check title layout, tagline, menu BEST, LOADING 100%, mute toggle, and controls footer
    expect(container.textContent).toContain('SILVER');
    expect(container.textContent).toContain('SURFER');
    expect(container.textContent).toContain('Traffic is a ground-level problem.');
    expect(container.textContent).toContain('PRESS SPACE TO START');
    expect(container.textContent).toContain('BEST 0');
    expect(container.textContent).toContain('W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E ROLL+TURN • R ROLL');
    expect(container.textContent).toContain('LOADING 100%');
    expect(container.querySelector('[data-testid="silversurfer-loading-label"]')).not.toBeNull();
    // Header owns mute/fullscreen while it is visible; the start overlay does not duplicate them
    expect(container.querySelector('[data-testid="silversurfer-start-mute-toggle"]')).toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-mute-toggle"]')).not.toBeNull();

    // Hub-only negative check: no tablist
    expect(container.querySelector('[role="tablist"]')).toBeNull();

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]');
    expect(startBtn).not.toBeNull();

    act(() => {
      startBtn?.click();
    });

    // Start screen dismissed
    expect(container.querySelector('[data-testid="silversurfer-start-screen"]')).toBeNull();

    // In play HUD
    expect(container.querySelector('[data-testid="silversurfer-score"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-air-meter"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-bolts-count"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-distance"]')).not.toBeNull();

    // On-screen touch controls: bottom-left ROLL L, ROLL, ◀, ▶; bottom-right ROLL R, DIVE, ACCELERATE, FLY
    expect(container.querySelector('[data-testid="silversurfer-roll-left"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-roll-inplace"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-steer-left"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-steer-right"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-roll-right"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-dive-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-accelerate-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-fly-btn"]')).not.toBeNull();

    // SRS disclaimer statement present
    expect(container.textContent).toContain('Games do not write ratings into your spaced-repetition (SRS) schedule');
  });

  it('toggles pause with P key or pause button and displays exact pause texts', () => {
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    // Start run
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
    });

    // Click pause button
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-pause-toggle"]')?.click();
    });

    expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).not.toBeNull();
    expect(container.textContent).toContain('PAUSED');
    expect(container.textContent).toContain('The traffic will wait. It always does.');
    expect(container.textContent).toContain('RESUME');
    expect(container.textContent).toContain('PRESS P TO RESUME');

    // Resume click grants 2.0s shield grace and shows SHIELD badge
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-resume-btn"]')?.click();
    });
    expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-invuln-badge"]')?.textContent).toContain('SHIELD');

    // P key toggles pause and resumes
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).toBeNull();
  });

  it('enforces 1 revive per run, renders Game Over stats with bestCombo, and persists BEST across remount', () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    }) as typeof requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCallbacks.delete(id);
    }) as typeof cancelAnimationFrame;

    let fakeNow = performance.now();
    try {
      saveSilverSurferHighScore(0, mockDeck.id);
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: true,
              }),
            ),
          ),
        );
      });

      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });

      const flushFrame = () => {
        fakeNow = Math.max(fakeNow, performance.now()) + 20;
        const pending = [...rafCallbacks.entries()];
        rafCallbacks.clear();
        for (const [, cb] of pending) cb(fakeNow);
      };

      // Step first frame so __silverSurferEngine is registered
      act(() => {
        flushFrame();
      });
      const eng = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      expect(eng).toBeTruthy();

      // Simulate having achieved x2 earlier (then reverted to x1), bolts & score, and place vehicle dead ahead for crash #1
      eng.bestCombo = 2;
      eng.multiplier = 1;
      eng.boltsCollected = 11;
      eng.score = 1350;
      eng.distPoints = 1240;
      eng.eventPoints = 110;
      eng.distance = 1240;
      eng.player.dist = 1240;
      eng.vehicles.push({
        id: 99999,
        type: 'sedan',
        lane: eng.player.lane,
        x: eng.player.x,
        y: 0,
        z: eng.player.dist + 0.5,
        speed: 12,
        flying: false,
        variant: 0,
      });

      act(() => {
        flushFrame();
      });

      // Crash #1 opens the 1-revive card modal
      const reviveModal = container.querySelector('[data-testid="silversurfer-revive-modal"]');
      expect(reviveModal).not.toBeNull();
      expect(reviveModal?.textContent).toContain('Answer 1 Card to Revive (1 revive per run)');

      // Complete revive correctly: HUD displays SHIELD 3.0S badge immediately
      act(() => {
        (window as unknown as { __silverSurferHandleReviveAnswer: (ok: boolean) => void }).__silverSurferHandleReviveAnswer(true);
      });
      expect(container.querySelector('[data-testid="silversurfer-revive-modal"]')).toBeNull();
      expect(eng.invuln).toBe(3);
      expect(container.querySelector('[data-testid="silversurfer-invuln-badge"]')?.textContent).toBe('SHIELD 3.0S');

      // Expire invuln and trigger crash #2: must go straight to Game Over (1 revive per run limit)
      eng.invuln = 0;
      eng.invulnerableTimer = 0;
      eng.vehicles.push({
        id: 100000,
        type: 'van',
        lane: eng.player.lane,
        x: eng.player.x,
        y: 0,
        z: eng.player.dist + 0.5,
        speed: 12,
        flying: false,
        variant: 0,
      });

      act(() => {
        flushFrame();
      });
      expect(container.querySelector('[data-testid="silversurfer-revive-modal"]')).toBeNull();
      const gameOverModal = container.querySelector('[data-testid="silversurfer-gameover-modal"]');
      expect(gameOverModal).not.toBeNull();
      const goText = gameOverModal?.textContent ?? '';
      expect(GAME_OVER_HEADLINES.some((h) => goText.includes(h))).toBe(true);
      expect(GAME_OVER_QUIPS.some((q) => goText.includes(q))).toBe(true);
      expect(container.querySelector('[data-testid="silversurfer-gameover-best"]')?.textContent).toContain('BEST');
      expect(container.querySelector('[data-testid="silversurfer-gameover-best-combo"]')?.textContent).toBe('x2');
      expect(container.querySelector('[data-testid="silversurfer-gameover-bolts"]')?.textContent).toBe('11');
      expect(container.querySelector('[data-testid="silversurfer-gameover-flightlog"]')?.textContent).toContain('MAX ALT');
      expect(container.querySelector('[data-testid="silversurfer-gameover-flightlog"]')?.textContent).toContain('SURFED');
      expect(goText).toContain('RETRY');
      expect(goText).toContain('SPACE TO GO AGAIN');

      // Unmount and remount to verify BEST persisted across reloads
      act(() => {
        root.unmount();
      });
      root = createRoot(container);
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: true,
              }),
            ),
          ),
        );
      });
      const startBest = container.querySelector('[data-testid="silversurfer-start-best"]');
      expect(startBest).not.toBeNull();
      expect(startBest?.textContent).toContain('BEST');

      // Test Night Mode toggle on start screen and via KeyN without resetting state (Starbase Night is default)
      const nightBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-night-toggle"]');
      expect(nightBtn?.textContent).toContain('NIGHT');
      act(() => {
        nightBtn?.click();
      });
      expect(nightBtn?.textContent).toContain('SUNSET');
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', bubbles: true }));
      });
      expect(nightBtn?.textContent).toContain('NIGHT');

      // Toggle Sunset ON before starting, start a fresh run, and verify selected scene stays active
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', bubbles: true }));
      });
      expect(nightBtn?.textContent).toContain('SUNSET');
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
      });
      expect(
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-pause-night-toggle"]')?.textContent,
      ).toContain('SCENE: SUNSET');
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
      });

      // Test Mute toggle & clean Exit to Hub callback
      const muteBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-mute-toggle"]');
      expect(muteBtn?.getAttribute('aria-label')).toBe('Mute Audio');
      act(() => {
        muteBtn?.click();
      });
      expect(muteBtn?.getAttribute('aria-label')).toBe('Unmute Audio');

      const exitSpy = vi.fn();
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: true,
                onExit: exitSpy,
              }),
            ),
          ),
        );
      });
      const exitBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-header-exit"]');
      expect(exitBtn).not.toBeNull();
      act(() => {
        exitBtn?.click();
      });
      expect(exitSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('displays active powerup pills and deploys reserve hoverboard charges via KeyB', () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    }) as typeof requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCallbacks.delete(id);
    }) as typeof cancelAnimationFrame;

    let fakeNow = performance.now();
    try {
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, { deck: mockDeck, enableFlashcards: false }),
            ),
          ),
        );
      });
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      const flushFrame = () => {
        fakeNow = Math.max(fakeNow, performance.now()) + 20;
        const pending = [...rafCallbacks.entries()];
        rafCallbacks.clear();
        for (const [, cb] of pending) cb(fakeNow);
      };
      act(() => {
        flushFrame();
      });

      const eng = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      eng.powers.magnet = 8.5;
      eng.hoverboardCharges = 1;
      eng.powerupBanner = { kind: 'magnet', title: 'COIN MAGNET', subtitle: 'ALL-LANE PULL', timer: 2.0 };
      act(() => {
        flushFrame();
      });

      expect(container.querySelector('[data-testid="silversurfer-powerup-magnet"]')?.textContent).toContain('MAGNET');
      expect(container.querySelector('[data-testid="silversurfer-powerup-banner"]')?.textContent).toContain('COIN MAGNET');
      expect(container.querySelector('[data-testid="silversurfer-hoverboard-btn"]')?.textContent).toContain('BOARD x1');

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', bubbles: true }));
      });
      expect(eng.powers.hoverboard).toBeGreaterThan(0);
      expect(eng.hoverboardCharges).toBe(0);
      expect(container.querySelector('[data-testid="silversurfer-powerup-hoverboard"]')?.textContent).toContain('BOARD');
      expect(container.querySelector('[data-testid="silversurfer-hoverboard-btn"]')).toBeNull();
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('auto-pauses on tab switch / window blur and supports mobile touch swipes and hold-to-boost', () => {
    vi.useFakeTimers();
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    }) as typeof requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCallbacks.delete(id);
    }) as typeof cancelAnimationFrame;

    let fakeNow = 1000;
    try {
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, { deck: mockDeck, enableFlashcards: false }),
            ),
          ),
        );
      });
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      const flushFrame = () => {
        fakeNow += 20;
        const pending = [...rafCallbacks.entries()];
        rafCallbacks.clear();
        for (const [, cb] of pending) cb(fakeNow);
      };
      act(() => {
        flushFrame();
      });

      const eng = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      const stage = container.querySelector<HTMLElement>('[data-testid="silversurfer-stage"]');
      expect(stage).not.toBeNull();

      // Mobile touch swipe left -> lane moves 2 -> 1
      const dispatchPointer = (type: string, x: number, y: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
          touches?: Array<{ identifier: number; clientX: number; clientY: number }>;
          changedTouches?: Array<{ identifier: number; clientX: number; clientY: number }>;
        };
        const pt = { identifier: 1, clientX: x, clientY: y };
        ev.touches = type === 'touchend' ? [] : [pt];
        ev.changedTouches = [pt];
        stage?.dispatchEvent(ev);
      };

      const startLane = eng.player.lane;
      act(() => {
        dispatchPointer('touchstart', 200, 300);
        dispatchPointer('touchmove', 150, 302);
        dispatchPointer('touchend', 150, 302);
        flushFrame();
      });
      expect(eng.player.lane).toBe(startLane - 1);

      // Mobile stationary hold >= 135 ms engages Accelerate / BOOST badge
      act(() => {
        dispatchPointer('touchstart', 180, 320);
        vi.advanceTimersByTime(180);
        flushFrame();
      });
      expect(eng.accelerating).toBe(true);
      expect(container.querySelector('[data-testid="silversurfer-boost-badge"]')?.textContent).toContain('BOOST');

      act(() => {
        dispatchPointer('touchend', 180, 320);
        flushFrame();
      });
      expect(eng.accelerating).toBe(false);

      // Mobile swipe up triggers Hop + Hold-to-Fly
      act(() => {
        dispatchPointer('touchstart', 180, 350);
        dispatchPointer('touchmove', 182, 295);
        flushFrame();
      });
      expect(eng.player.grounded).toBe(false);
      expect(eng.player.thrusting).toBe(true);
      act(() => {
        dispatchPointer('touchend', 182, 295);
      });

      // Tab-away (window blur) immediately pauses game & clears inputs
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).not.toBeNull();

      // Resume then verify document.visibilitychange when hidden also auto-pauses
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-resume-btn"]')?.click();
      });
      expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).toBeNull();

      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).not.toBeNull();
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      vi.useRealTimers();
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('enforces 1-flick=1-lane swipes, mid-air fast-fall slam, and independent multi-touch buttons', () => {
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    let rafId = 0;
    const rafCbs = new Map<number, FrameRequestCallback>();
    vi.useFakeTimers();
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafCbs.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCbs.delete(id);
    }) as typeof window.cancelAnimationFrame;

    const mkTouchEvent = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; target: EventTarget; clientX: number; clientY: number }>,
      changedTouches: Array<{ identifier: number; target: EventTarget; clientX: number; clientY: number }>,
    ) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, {
        touches: { value: touches },
        targetTouches: { value: touches },
        changedTouches: { value: changedTouches },
      });
      return ev;
    };

    let now = 1000;
    const tick = (frames: number, dtMs = 17) => {
      for (let i = 0; i < frames; i++) {
        now += dtMs;
        const batch = Array.from(rafCbs.values());
        rafCbs.clear();
        act(() => {
          vi.advanceTimersByTime(dtMs);
          batch.forEach((cb) => cb(now));
        });
      }
    };

    try {
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                onExit: vi.fn(),
              }),
            ),
          ),
        );
      });

      const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]');
      expect(startBtn).not.toBeNull();
      act(() => {
        startBtn!.click();
      });
      tick(3);

      const eng = (
        window as unknown as {
          __silverSurferEngine?: {
            invuln: number;
            accelerating: boolean;
            player: { lane: number; y: number; vy: number; grounded: boolean };
          };
        }
      ).__silverSurferEngine;
      expect(eng).toBeDefined();
      const stage = container.querySelector<HTMLElement>('[data-testid="silversurfer-stage"]')!;
      const boostBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-accelerate-btn"]')!;
      expect(stage).not.toBeNull();
      expect(boostBtn).not.toBeNull();

      // (a) Single 120px swipe left moves strictly 1 lane (startLane -> startLane - 1)
      eng!.invuln = 5;
      const startLane = eng!.player.lane;
      act(() => {
        const t0 = { identifier: 10, target: stage, clientX: 260, clientY: 400 };
        stage.dispatchEvent(mkTouchEvent('touchstart', [t0], [t0]));
      });
      act(() => {
        const t1 = { identifier: 10, target: stage, clientX: 140, clientY: 400 };
        stage.dispatchEvent(mkTouchEvent('touchmove', [t1], [t1]));
      });
      act(() => {
        const t2 = { identifier: 10, target: stage, clientX: 110, clientY: 400 };
        stage.dispatchEvent(mkTouchEvent('touchend', [], [t2]));
      });
      tick(2);
      expect(eng!.player.lane).toBe(startLane - 1);

      // (b) Quick mid-air swipe down (touchstart -> touchmove -> immediate touchend at y = 2.6) slams to ground
      eng!.player.y = 2.6;
      eng!.player.vy = 1;
      eng!.player.grounded = false;
      act(() => {
        const t0 = { identifier: 11, target: stage, clientX: 200, clientY: 300 };
        stage.dispatchEvent(mkTouchEvent('touchstart', [t0], [t0]));
        const t1 = { identifier: 11, target: stage, clientX: 200, clientY: 360 };
        stage.dispatchEvent(mkTouchEvent('touchmove', [t1], [t1]));
        stage.dispatchEvent(mkTouchEvent('touchend', [], [t1]));
      });
      tick(12);
      expect(eng!.player.grounded).toBe(true);

      // (c) Multi-touch independence: hold BOOST touch #1 while swiping left on stage touch #2 & releasing #2
      const boostTouch = { identifier: 1, target: boostBtn, clientX: 60, clientY: 640 };
      const swipeStart = { identifier: 2, target: stage, clientX: 260, clientY: 420 };
      const swipeEnd = { identifier: 2, target: stage, clientX: 180, clientY: 420 };
      const laneBeforeMulti = eng!.player.lane;
      act(() => {
        boostBtn.dispatchEvent(mkTouchEvent('touchstart', [boostTouch], [boostTouch]));
      });
      act(() => {
        stage.dispatchEvent(mkTouchEvent('touchstart', [boostTouch, swipeStart], [swipeStart]));
        stage.dispatchEvent(mkTouchEvent('touchmove', [boostTouch, swipeEnd], [swipeEnd]));
        stage.dispatchEvent(mkTouchEvent('touchend', [boostTouch], [swipeEnd]));
      });
      tick(3);
      expect(eng!.player.lane).toBe(laneBeforeMulti - 1);
      expect(eng!.accelerating).toBe(true);

      // Clean release of touch #1 stops accelerating
      act(() => {
        boostBtn.dispatchEvent(mkTouchEvent('touchend', [], [boostTouch]));
      });
      tick(2);
      expect(eng!.accelerating).toBe(false);
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      vi.useRealTimers();
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('toggles Coast/Starbase biome and HD/ECO quality and renders live MPH speed telemetry', () => {
    localStorage.removeItem('ss_biome');
    localStorage.removeItem('ss_quality');
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    const biomeBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-biome-toggle"]')!;
    const qualityBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-quality-toggle"]')!;
    const nightBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-night-toggle"]')!;
    expect(biomeBtn).not.toBeNull();
    expect(qualityBtn).not.toBeNull();
    expect(biomeBtn.textContent).toContain('STARBASE');
    expect(nightBtn.textContent).toContain('NIGHT');
    expect(qualityBtn.textContent).toContain('HD');

    act(() => {
      biomeBtn.click();
      qualityBtn.click();
    });
    expect(biomeBtn.textContent).toContain('COAST');
    expect(qualityBtn.textContent).toContain('4K');
    expect(localStorage.getItem('ss_quality')).toBe('4k');

    // Cycle through ECO and back to STARBASE + HD
    act(() => {
      biomeBtn.click();
      qualityBtn.click();
    });
    expect(biomeBtn.textContent).toContain('STARBASE');
    expect(qualityBtn.textContent).toContain('ECO');
    expect(localStorage.getItem('ss_quality')).toBe('eco');

    act(() => {
      qualityBtn.click();
    });
    expect(qualityBtn.textContent).toContain('HD');

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
    });

    const speedEl = container.querySelector('[data-testid="silversurfer-speed"]');
    expect(speedEl).not.toBeNull();
    expect(speedEl?.textContent).toContain('MPH');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-pause-night-toggle"]')?.textContent,
    ).toContain('SCENE: NIGHT');
  });

  it('supports KeyR quick restart on Game Over screen and updates career telemetry', () => {
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    let rafId = 0;
    const rafCbs = new Map<number, FrameRequestCallback>();
    vi.useFakeTimers();
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafCbs.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCbs.delete(id);
    }) as typeof window.cancelAnimationFrame;

    let now = 1000;
    const tick = (frames: number, dtMs = 17) => {
      for (let i = 0; i < frames; i++) {
        now += dtMs;
        const batch = Array.from(rafCbs.values());
        rafCbs.clear();
        act(() => {
          vi.advanceTimersByTime(dtMs);
          batch.forEach((cb) => cb(now));
        });
      }
    };

    try {
      localStorage.removeItem('recall.silversurfer.career');
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: false,
              }),
            ),
          ),
        );
      });

      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      tick(2);

      const e = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      const seed1 = e.worldSeed;
      e.invuln = 0;
      e.powers.hoverboard = 0;
      e.player.y = 0;
      e.player.grounded = true;
      e.vehicles = [
        { id: 9999, type: 'sedan', lane: e.player.lane, x: e.player.x, y: 0, z: e.player.dist + 0.4, speed: 0, flying: false, variant: 0 },
      ];
      tick(4);

      const modal = container.querySelector('[data-testid="silversurfer-gameover-modal"]');
      expect(modal).not.toBeNull();
      expect(modal?.textContent).toContain('SPACE TO GO AGAIN');
      const savedCareer = JSON.parse(localStorage.getItem('recall.silversurfer.career') || '{}');
      expect(savedCareer.runs).toBe(1);

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
      });
      tick(2);
      expect(container.querySelector('[data-testid="silversurfer-gameover-modal"]')).toBeNull();
      const e2 = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      expect(e2.state).toBe('running');
      expect(e2.worldSeed).not.toBe(seed1);
    } finally {
      vi.useRealTimers();
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('renders 2026 Roadster paint swatches on start screen and persists selected finish', () => {
    localStorage.removeItem('ss_roadster_paint');
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    const picker = container.querySelector('[data-testid="silversurfer-paint-picker"]');
    expect(picker).not.toBeNull();
    expect(picker?.textContent).toContain('Pearl White');

    const redBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-paint-swatch-red"]');
    expect(redBtn).not.toBeNull();
    act(() => {
      redBtn?.click();
    });
    expect(picker?.textContent).toContain('Ultra Red');
    expect(localStorage.getItem('ss_roadster_paint')).toBe('red');
  });

  it('cycles camera mode via button and KeyC across start/playing/paused and persists ss_camera_mode', () => {
    localStorage.removeItem('ss_camera_mode');
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    const camBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-camera-toggle"]');
    expect(camBtn).not.toBeNull();
    expect(camBtn?.textContent).toContain('CAM: CHASE');

    act(() => {
      camBtn?.click();
    });
    expect(camBtn?.textContent).toContain('CAM: WIDE');
    expect(localStorage.getItem('ss_camera_mode')).toBe('wide');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
    });
    expect(camBtn?.textContent).toContain('CAM: LOW');
    expect(localStorage.getItem('ss_camera_mode')).toBe('low');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
    });
    expect(camBtn?.textContent).toContain('CAM: CHASE');
    expect(localStorage.getItem('ss_camera_mode')).toBe('chase');

    // Start run, cycle camera during playing via KeyC, then inspect inside Pause overlay
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
    });
    expect(localStorage.getItem('ss_camera_mode')).toBe('wide');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    const pauseCamBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-camera-toggle"]');
    expect(pauseCamBtn?.textContent).toContain('CAM: WIDE');
    act(() => {
      pauseCamBtn?.click();
    });
    expect(pauseCamBtn?.textContent).toContain('CAM: LOW');
    expect(localStorage.getItem('ss_camera_mode')).toBe('low');
  });

  it('opens and closes the Flight Manual popover via silversurfer-manual-toggle on start and pause', () => {
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    expect(container.querySelector('[data-testid="silversurfer-flight-manual"]')).toBeNull();
    const startManualBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-manual-toggle"]');
    expect(startManualBtn).not.toBeNull();

    act(() => {
      startManualBtn?.click();
    });
    const manual = container.querySelector('[data-testid="silversurfer-flight-manual"]');
    expect(manual).not.toBeNull();
    expect(manual?.textContent).toContain('7.8m');
    expect(manual?.textContent).toContain('11–17.5m');
    expect(manual?.textContent).toContain('21.5m');
    expect(manual?.textContent).toContain('+30 AIR · OVERDRIVE');
    expect(manual?.textContent).toContain('Starship Surfing');
    expect(manual?.textContent).toContain('+12 AIR');
    expect(manual?.textContent).toContain('[B]');
    expect(manual?.textContent).toContain('[C]');

    act(() => {
      startManualBtn?.click();
    });
    expect(container.querySelector('[data-testid="silversurfer-flight-manual"]')).toBeNull();

    // Also accessible on Pause overlay and dismissible via Escape
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-manual-toggle"]')?.click();
    });
    expect(container.querySelector('[data-testid="silversurfer-flight-manual"]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="silversurfer-flight-manual"]')).toBeNull();
  });

  it('renders Altitude Tape, Stunt Callout, Overdrive, upgraded radar pips, and Game Over debrief telemetry', () => {
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    let rafId = 0;
    const rafCbs = new Map<number, FrameRequestCallback>();
    vi.useFakeTimers();
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafCbs.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCbs.delete(id);
    }) as typeof window.cancelAnimationFrame;

    let now = 1000;
    const tick = (frames: number, dtMs = 20) => {
      for (let i = 0; i < frames; i++) {
        now += dtMs;
        const batch = Array.from(rafCbs.values());
        rafCbs.clear();
        act(() => {
          vi.advanceTimersByTime(dtMs);
          batch.forEach((cb) => cb(now));
        });
      }
    };

    try {
      localStorage.removeItem('recall.silversurfer.career');
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: false,
              }),
            ),
          ),
        );
      });

      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      tick(2);

      // Compact radar is always rendered in playing mode; altitude tape hidden on ground
      expect(container.querySelector('[data-testid="silversurfer-lane-radar"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="silversurfer-altitude-tape"]')).toBeNull();

      const eng = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      eng.invuln = 5;
      eng.player.y = 12.5;
      eng.player.vy = 0;
      eng.player.grounded = false;
      eng.player.flown = true;
      eng.overdriveT = 2.0;
      eng.stuntCallout = {
        kind: 'ring',
        label: 'ORBITAL GATE',
        detail: '+30 AIR · +120',
        timer: 1.8,
      };
      eng.rings.push({ id: 901, lane: 1, x: -3.6, y: 14, z: eng.player.dist + 40 });
      eng.vehicles = [
        {
          id: 902,
          type: 'sedan',
          lane: 3,
          x: 3.6,
          y: 0,
          z: eng.player.dist + 30,
          speed: 12,
          flying: false,
          variant: 0,
        },
      ];
      tick(6);

      const tape = container.querySelector('[data-testid="silversurfer-altitude-tape"]');
      expect(tape).not.toBeNull();
      expect(tape?.textContent).toContain('22M');
      expect(tape?.textContent).toContain('SKY');

      const stunt = container.querySelector('[data-testid="silversurfer-stunt-callout"]');
      expect(stunt).not.toBeNull();
      expect(stunt?.textContent).toContain('ORBITAL GATE');
      expect(stunt?.textContent).toContain('+30 AIR · +120');

      expect(container.querySelector('[data-testid="silversurfer-overdrive-badge"]')?.textContent).toContain('OVERDRIVE');
      const radarText = container.querySelector('[data-testid="silversurfer-lane-radar"]')?.textContent ?? '';
      expect(radarText).toContain('◎');
      expect(radarText).toContain('▪');

      // Unified toast priority: Big Air supersedes Stunt Callout and has no animate-bounce
      eng.bigAirBanner = { seconds: 2.5, points: 200, timer: 2.0 };
      tick(1);
      const bigAir = container.querySelector('[data-testid="silversurfer-big-air-banner"]');
      expect(bigAir).not.toBeNull();
      expect(bigAir?.className).not.toContain('animate-bounce');
      expect(container.querySelector('[data-testid="silversurfer-stunt-callout"]')).toBeNull();

      // Trigger Game Over and verify upgraded 5-col debrief + career persistence
      eng.ringsCollected = 3;
      eng.roofBounces = 2;
      eng.nearMissCount = 4;
      eng.invuln = 0;
      eng.powers.hoverboard = 0;
      eng.player.y = 0;
      eng.player.grounded = true;
      eng.vehicles = [
        {
          id: 903,
          type: 'sedan',
          lane: eng.player.lane,
          x: eng.player.x,
          y: 0,
          z: eng.player.dist + 0.4,
          speed: 0,
          flying: false,
          variant: 0,
        },
      ];
      tick(4);

      const flightlog = container.querySelector('[data-testid="silversurfer-gameover-flightlog"]');
      expect(flightlog).not.toBeNull();
      expect(flightlog?.textContent).toContain('GATES');
      expect(flightlog?.textContent).toContain('BOUNCES');
      expect(flightlog?.textContent).toContain('CLOSE CALLS');
      expect(flightlog?.textContent).toContain('STUNTS & AIR');
      const savedCareer = JSON.parse(localStorage.getItem('recall.silversurfer.career') || '{}');
      expect(savedCareer.totalRings).toBe(3);
      expect(savedCareer.totalRoofBounces).toBe(2);
    } finally {
      vi.useRealTimers();
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  it('toggles edge-to-edge Fullscreen mode across button, HUD, KeyF and Escape without header clutter', () => {
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(SilverSurferMode, {
              deck: mockDeck,
            }),
          ),
        ),
      );
    });

    const modeEl = container.querySelector<HTMLElement>('[data-testid="silver-surfer-mode"]')!;
    const startFsBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-header-fullscreen-toggle"]')!;
    expect(container.querySelector('[data-testid="silversurfer-fullscreen-toggle"]')).toBeNull();
    expect(modeEl).not.toBeNull();
    expect(startFsBtn).not.toBeNull();
    expect(modeEl.className).not.toContain('fixed inset-0');
    expect(container.querySelector('header')).not.toBeNull();

    // Enter fullscreen from Start screen button
    act(() => {
      startFsBtn.click();
    });
    expect(modeEl.className).toContain('fixed inset-0 z-[100]');
    expect(container.querySelector('header')).toBeNull();

    // Start game and verify in-play HUD fullscreen toggle is visible & works
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
    });
    const hudFsBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-hud-fullscreen-toggle"]');
    expect(hudFsBtn).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-dive-btn"]')).not.toBeNull();

    // Exit fullscreen via Escape hotkey
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    });
    expect(modeEl.className).not.toContain('fixed inset-0');
    expect(container.querySelector('header')).not.toBeNull();

    // Re-enter via KeyF hotkey during active play and exit via Pause screen button
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true }));
    });
    expect(modeEl.className).toContain('fixed inset-0 z-[100]');
    expect(container.querySelector('header')).toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
    });
    const pauseFsBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-pause-fullscreen-toggle"]');
    expect(pauseFsBtn).not.toBeNull();
    act(() => {
      pauseFsBtn!.click();
    });
    expect(modeEl.className).not.toContain('fixed inset-0');
    expect(container.querySelector('header')).not.toBeNull();
  });

  it('never barrel-rolls on mobile swipe-down and reliably dives from ground, low hop, and mid-flight', () => {
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;
    let rafId = 0;
    const rafCbs = new Map<number, FrameRequestCallback>();
    vi.useFakeTimers();
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = ++rafId;
      rafCbs.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      rafCbs.delete(id);
    }) as typeof window.cancelAnimationFrame;

    const mkTouchEvent = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; target: EventTarget; clientX: number; clientY: number }>,
      changedTouches: Array<{ identifier: number; target: EventTarget; clientX: number; clientY: number }>,
    ) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, {
        touches: { value: touches },
        targetTouches: { value: touches },
        changedTouches: { value: changedTouches },
      });
      return ev;
    };

    let now = 1000;
    const tick = (frames: number, dtMs = 17) => {
      for (let i = 0; i < frames; i++) {
        now += dtMs;
        const batch = Array.from(rafCbs.values());
        rafCbs.clear();
        act(() => {
          vi.advanceTimersByTime(dtMs);
          batch.forEach((cb) => cb(now));
        });
      }
    };

    try {
      act(() => {
        root.render(
          createElement(
            StoreProvider,
            null,
            createElement(
              ToastProvider,
              null,
              createElement(SilverSurferMode, {
                deck: mockDeck,
                enableFlashcards: false,
              }),
            ),
          ),
        );
      });

      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-start-btn"]')?.click();
      });
      tick(2);

      const eng = (window as unknown as { __silverSurferEngine: any }).__silverSurferEngine;
      const stage = container.querySelector<HTMLElement>('[data-testid="silversurfer-stage"]')!;
      const flyBtn = container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-fly-btn"]')!;
      eng.invuln = 8;

      // (a) Swipe down while grounded must NOT barrel-roll upward
      expect(eng.player.grounded).toBe(true);
      act(() => {
        const t0 = { identifier: 20, target: stage, clientX: 195, clientY: 320 };
        stage.dispatchEvent(mkTouchEvent('touchstart', [t0], [t0]));
        const t1 = { identifier: 20, target: stage, clientX: 195, clientY: 390 };
        stage.dispatchEvent(mkTouchEvent('touchmove', [t1], [t1]));
      });
      tick(3);
      expect(eng.player.rollT).toBe(0);
      expect(eng.barrelRollsCount).toBe(0);
      expect(eng.player.grounded).toBe(true);
      expect(eng.player.y).toBe(0);
      act(() => {
        const t1 = { identifier: 20, target: stage, clientX: 195, clientY: 390 };
        stage.dispatchEvent(mkTouchEvent('touchend', [], [t1]));
      });
      tick(2);

      // (b) Swipe down at low altitude (y = 0.2 m, below old 0.35 m threshold) fast-falls & never rolls
      eng.player.grounded = false;
      eng.player.y = 0.2;
      eng.player.vy = 6.0;
      act(() => {
        const t0 = { identifier: 21, target: stage, clientX: 195, clientY: 300 };
        stage.dispatchEvent(mkTouchEvent('touchstart', [t0], [t0]));
        const t1 = { identifier: 21, target: stage, clientX: 195, clientY: 365 };
        stage.dispatchEvent(mkTouchEvent('touchmove', [t1], [t1]));
        stage.dispatchEvent(mkTouchEvent('touchend', [], [t1]));
      });
      tick(3);
      expect(eng.player.rollT).toBe(0);
      expect(eng.player.grounded).toBe(true);

      // (c) Multi-touch FLY button held + swipe down on stage overrides thrusters and slams down cleanly
      eng.player.grounded = false;
      eng.player.y = 6.5;
      eng.player.vy = 4.0;
      const flyTouch = { identifier: 31, target: flyBtn, clientX: 340, clientY: 640 };
      const swipe0 = { identifier: 32, target: stage, clientX: 180, clientY: 300 };
      const swipe1 = { identifier: 32, target: stage, clientX: 180, clientY: 380 };
      act(() => {
        flyBtn.dispatchEvent(mkTouchEvent('touchstart', [flyTouch], [flyTouch]));
      });
      tick(2);
      act(() => {
        stage.dispatchEvent(mkTouchEvent('touchstart', [flyTouch, swipe0], [swipe0]));
        stage.dispatchEvent(mkTouchEvent('touchmove', [flyTouch, swipe1], [swipe1]));
        stage.dispatchEvent(mkTouchEvent('touchend', [flyTouch], [swipe1]));
      });
      tick(18);
      expect(eng.player.grounded).toBe(true);
      expect(eng.player.rollT).toBe(0);

      act(() => {
        flyBtn.dispatchEvent(mkTouchEvent('touchend', [], [flyTouch]));
      });
    } finally {
      vi.useRealTimers();
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });
});

describe('keyCodeOf (iPad hardware keyboard fallback)', () => {
  it('derives codes from key when code is empty', async () => {
    const { keyCodeOf } = await import('./SilverSurferMode');
    expect(keyCodeOf({ code: '', key: ' ', location: 0 })).toBe('Space');
    expect(keyCodeOf({ code: '', key: 'a', location: 0 })).toBe('KeyA');
    expect(keyCodeOf({ code: '', key: 'ArrowLeft', location: 0 })).toBe('ArrowLeft');
    expect(keyCodeOf({ code: '', key: 'Shift', location: 2 })).toBe('ShiftRight');
    expect(keyCodeOf({ code: 'KeyW', key: 'w', location: 0 })).toBe('KeyW');
  });
});
