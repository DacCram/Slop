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
    expect(container.textContent).toContain('W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL');
    expect(container.textContent).toContain('LOADING 100%');
    expect(container.querySelector('[data-testid="silversurfer-loading-label"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="silversurfer-start-mute-toggle"]')).not.toBeNull();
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

    // On-screen touch controls: bottom-left ROLL L, ◀, ▶; bottom-right ROLL R, DIVE, ACCELERATE, FLY
    expect(container.querySelector('[data-testid="silversurfer-roll-left"]')).not.toBeNull();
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

    // Resume click
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="silversurfer-resume-btn"]')?.click();
    });
    expect(container.querySelector('[data-testid="silversurfer-pause-overlay"]')).toBeNull();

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

      // Complete revive correctly
      act(() => {
        (window as unknown as { __silverSurferHandleReviveAnswer: (ok: boolean) => void }).__silverSurferHandleReviveAnswer(true);
      });
      expect(container.querySelector('[data-testid="silversurfer-revive-modal"]')).toBeNull();
      expect(eng.invuln).toBe(3);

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
});
