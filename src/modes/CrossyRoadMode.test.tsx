// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CrossyRoadMode,
  generateLane,
  checkLaneCollision,
  loadRoadsterHighScore,
  saveRoadsterHighScore,
  isRoadsterIncentiveEnabled,
  setRoadsterIncentiveEnabled,
  isRoadsterFlashcardsEnabled,
  setRoadsterFlashcardsEnabled,
  ROADSTER_INCENTIVE_KEY,
} from './CrossyRoadMode';
import { writeSetting } from '../lib/repo';
import {
  buildMultipleChoiceOptions,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { createDemoDeck } from '../lib/storage';
import type { Deck, SRSCard } from '../types';



(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
  };
}

function makeDeck(): Deck {
  return {
    id: 'deck-crossy-test',
    name: 'Accounting Cyber-Grid',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      makeCard('c1', 'Asset Definition', 'Future economic benefit controlled by the entity.'),
      makeCard('c2', 'Liability Definition', 'Present obligation arising from past events.'),
    ],
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

function installDeterministicFrames(startMs = 1000) {
  let now = startMs;
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const rafSpy = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
  const cafSpy = vi
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id: number) => {
      callbacks.delete(id);
    });
  const getCtxSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);

  return {
    stepFrames(count: number, msPerFrame = 16) {
      for (let i = 0; i < count; i++) {
        now += msPerFrame;
        const batch = Array.from(callbacks.entries());
        callbacks.clear();
        for (const [, cb] of batch) {
          cb(now);
        }
      }
    },
    restore() {
      perfSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      getCtxSpy.mockRestore();
    },
  };
}

describe('CrossyRoadMode Engine & Components', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  it('generates safe plaza lanes and obstacle lanes with deterministic patterns', () => {
    const lane0 = generateLane(0);
    expect(lane0.type).toBe('plaza');
    expect(lane0.obstacles.length).toBe(0);

    const lane10 = generateLane(10, 42);
    expect(['plaza', 'highway', 'hyperloop', 'canal', 'hazard']).toContain(lane10.type);
    expect(lane10.index).toBe(10);
  });

  it('detects highway collision and allows safe clearance in gaps', () => {
    const highwayLane = generateLane(4, 999);
    highwayLane.type = 'highway';
    highwayLane.obstacles = [
      { x: 3, width: 1.5, kind: 'semi', color: '#6366f1' },
    ];

    // Col 3 hits obstacle (3..4.5)
    const hit = checkLaneCollision(highwayLane, 3);
    expect(hit.crashed).toBe(true);
    expect(hit.reason).toContain('Cyber-Semi');

    // Col 0 is clear
    const clear = checkLaneCollision(highwayLane, 0);
    expect(clear.crashed).toBe(false);
  });

  it('requires a barge to cross plasma canals safely', () => {
    const canalLane = generateLane(5, 777);
    canalLane.type = 'canal';
    canalLane.speed = 2.0;
    canalLane.obstacles = [
      { x: 4, width: 2.0, kind: 'barge', color: '#10b981' },
    ];

    // Center on barge (col 4 -> center 4.5 is within 3.85..6.15)
    const onBarge = checkLaneCollision(canalLane, 4);
    expect(onBarge.crashed).toBe(false);
    expect(onBarge.bargeCarrySpeed).toBe(2.0);

    // Dropping in water (col 0)
    const inChasm = checkLaneCollision(canalLane, 0);
    expect(inChasm.crashed).toBe(true);
    expect(inChasm.reason).toContain('Plasma Canal');
  });

  it('persists and retrieves high scores safely through repo interface', () => {
    const saved = saveRoadsterHighScore(42);
    expect(saved).toBeGreaterThanOrEqual(42);
    expect(loadRoadsterHighScore()).toBe(saved);
  });

  it('defaults roadster study incentive setting to OFF (false) for new users when unset and toggles ON/OFF safely', () => {
    writeSetting(ROADSTER_INCENTIVE_KEY, null);
    expect(isRoadsterIncentiveEnabled()).toBe(false);

    setRoadsterIncentiveEnabled(true);
    expect(isRoadsterIncentiveEnabled()).toBe(true);

    setRoadsterIncentiveEnabled(false);
    expect(isRoadsterIncentiveEnabled()).toBe(false);

    setRoadsterIncentiveEnabled(true);
    expect(isRoadsterIncentiveEnabled()).toBe(true);

    setRoadsterIncentiveEnabled(null);
    expect(isRoadsterIncentiveEnabled()).toBe(false);
  });

  it('toggles roadster flashcards / pure arcade setting safely', () => {
    setRoadsterFlashcardsEnabled(false);
    expect(isRoadsterFlashcardsEnabled()).toBe(false);
    setRoadsterFlashcardsEnabled(true);
    expect(isRoadsterFlashcardsEnabled()).toBe(true);
  });

  it('supports toggling pure arcade mode (no flashcards) via HUD button and prop', () => {
    setRoadsterFlashcardsEnabled(true);
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadMode, {
          deck,
        }),
      );
    });

    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-flashcards-toggle"]',
    );
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn?.textContent).toContain('Cards: On');

    const checkpointPill = container.querySelector(
      '[data-testid="roadster-next-checkpoint"]',
    );
    expect(checkpointPill?.textContent).toContain('Next Flashcard in 15 hops');

    const optionsBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-options-menu"]',
    );
    if (optionsBtn) {
      act(() => {
        optionsBtn.click();
      });
    }

    const shuffleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-shuffle-toggle"]',
    );
    expect(shuffleBtn?.disabled).toBe(false);

    // Toggle to Pure Arcade (Cards: Off)
    act(() => {
      toggleBtn?.click();
    });

    expect(toggleBtn?.textContent).toContain('Cards: Off');
    expect(checkpointPill?.textContent).toContain('Next Supercharger in 15 hops');
    expect(shuffleBtn?.disabled).toBe(true);
    expect(isRoadsterFlashcardsEnabled()).toBe(false);

    // Toggle back to Flashcards On
    act(() => {
      toggleBtn?.click();
    });

    expect(toggleBtn?.textContent).toContain('Cards: On');
    expect(checkpointPill?.textContent).toContain('Next Flashcard in 15 hops');
    expect(shuffleBtn?.disabled).toBe(false);
    expect(isRoadsterFlashcardsEnabled()).toBe(true);
  });

  it('respects enableFlashcards=false prop to launch directly in Pure Arcade mode', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadMode, {
          deck,
          enableFlashcards: false,
        }),
      );
    });

    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-flashcards-toggle"]',
    );
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn?.textContent).toContain('Cards: Off');

    const checkpointPill = container.querySelector(
      '[data-testid="roadster-next-checkpoint"]',
    );
    expect(checkpointPill?.textContent).toContain('Next Supercharger in 15 hops');
  });

  it('renders CrossyRoadMode with Liquid Glass HUD, Fleet Selector, canvas, and controls', () => {
    const deck = makeDeck();
    const handleExit = vi.fn();
    const handleSwitchMode = vi.fn();

    act(() => {
      root.render(
        createElement(CrossyRoadMode, {
          deck,
          onExit: handleExit,
          onSwitchMode: handleSwitchMode,
        }),
      );
    });

    expect(container.querySelector('[data-testid="crossy-road-mode"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="roadster-canvas"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="roadster-score"]')?.textContent).toBe('0');
    expect(container.querySelector('[data-testid="roadster-shields"]')).toBeNull();
    expect(container.querySelector('[data-testid="roadster-stage-label"]')?.textContent).toBe(
      'STAGE 01: THE OUTER HIGHWAY',
    );
    expect(container.querySelector('[data-testid="roadster-multiplier"]')?.textContent).toContain(
      'MULTIPLIER x1.0',
    );
    expect(container.querySelector('[data-testid="roadster-controls-banner"]')?.textContent).toContain(
      'TAP / SPACE to Hop • SWIPE or ARROWS to Steer',
    );

    // SpaceX / Tesla Fleet selector buttons in overflow options menu
    const optionsMenuBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-options-menu"]',
    );
    if (optionsMenuBtn) {
      act(() => {
        optionsMenuBtn.click();
      });
    }

    const fleetSelector = container.querySelector('[data-testid="roadster-fleet-selector"]');
    expect(fleetSelector).not.toBeNull();
    expect(fleetSelector?.className).not.toContain('hidden');

    const cybertruckBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="roadster-vehicle-cybertruck"]',
    );
    expect(cybertruckBtn).not.toBeNull();
    act(() => {
      cybertruckBtn?.click();
    });
    expect(container.textContent).toContain('Cybertruck');
    expect(cybertruckBtn?.className).toContain('text-[#0a0c10]');
    expect(cybertruckBtn?.className).toContain('font-semibold');

    // Next flashcard progress indicator is present in consolidated HUD
    const nextCheckpoint = container.querySelector('[data-testid="roadster-next-checkpoint"]');
    expect(nextCheckpoint).not.toBeNull();
    expect(nextCheckpoint?.textContent).toContain('15');

    const hopBtn = container.querySelector('button[aria-label="Hop Forward"]');
    expect(hopBtn).not.toBeNull();
    expect(hopBtn?.className).toContain('text-[#0a0c10]');
    expect(hopBtn?.className).toContain('font-semibold');
    expect(hopBtn?.className).toContain('h-11');

    // Zero em dashes in any UI copy
    expect(container.textContent).not.toContain(String.fromCharCode(0x2014));
  });

  it('randomizes the correct answer position across options rather than always returning the first option', () => {
    const { deck } = createDemoDeck();
    const correctIndices: number[] = [];
    for (let i = 0; i < 40; i++) {
      const card = deck.cards[i % deck.cards.length];
      const resolved = resolvePromptAndAnswer(card, 'smart', true);
      const mc = buildMultipleChoiceOptions(card, deck.cards, resolved.answerSide, i + 1);
      correctIndices.push(mc.correctIndex);
      // Ensure the correct answer is indeed located at correctIndex
      expect(mc.options[mc.correctIndex]).toBe(mc.correctText);
      expect(mc.options.length).toBe(4);
    }

    // Verify that the answer is not always the first option (index 0)
    const uniquePositions = new Set(correctIndices);
    expect(uniquePositions.size).toBeGreaterThanOrEqual(3);
    const zeroCount = correctIndices.filter((idx) => idx === 0).length;
    // Over 40 trials, index 0 should appear a reasonable fraction (not all 40)
    expect(zeroCount).toBeLessThan(30);
    expect(zeroCount).toBeGreaterThan(0);
  });

  it('renders header with relative z-50 above stage relative z-10 and right-aligned StudySourceSelector', () => {
    const deck = makeDeck();
    const handleExit = vi.fn();
    const handleSwitchMode = vi.fn();
    const handleSelectSource = vi.fn();

    act(() => {
      root.render(
        createElement(CrossyRoadMode, {
          deck,
          onExit: handleExit,
          onSwitchMode: handleSwitchMode,
          onSelectSource: handleSelectSource,
        }),
      );
    });

    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('relative');
    expect(header?.className).toContain('z-50');

    const stageCanvas = container.querySelector('[data-testid="roadster-canvas"]');
    expect(stageCanvas).not.toBeNull();
    const stageWrapper = stageCanvas?.closest('.relative.z-10');
    expect(stageWrapper).not.toBeNull();

    // StudySourceSelector trigger is rendered in header
    const sourceSelectorTrigger = container.querySelector('button[aria-label="Change study source set or folder"]') as HTMLButtonElement;
    expect(sourceSelectorTrigger).not.toBeNull();

    // Click to open dropdown
    act(() => {
      sourceSelectorTrigger.click();
    });

    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).not.toBeNull();
    expect(listbox.className).toContain('right-0');
    expect(listbox.className).toContain('z-[100]');
  });

  it('explains multiplier growth, cosmetic vehicle skins, and Pure Arcade mode', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(CrossyRoadMode, {
          deck,
        }),
      );
    });

    const multiplierBadge = container.querySelector('[data-testid="roadster-multiplier"]');
    expect(multiplierBadge).not.toBeNull();
    expect(multiplierBadge?.getAttribute('title')).toContain('+0.2x per FSD Chip');
    expect(multiplierBadge?.getAttribute('title')).toContain('+0.5x per 15-hop Checkpoint');

    const rulesSpan = container.querySelector('[data-testid="roadster-multiplier-rules"]');
    expect(rulesSpan).not.toBeNull();
    expect(rulesSpan?.textContent).toContain('Multiplier: +0.2x/chip · +0.5x/checkpoint');

    // Open options menu
    const optionsMenuBtn = container.querySelector<HTMLButtonElement>('[data-testid="roadster-options-menu"]');
    expect(optionsMenuBtn).not.toBeNull();
    act(() => {
      optionsMenuBtn?.click();
    });

    expect(container.textContent).toContain('Vehicle skins are cosmetic only and do not alter speed, handling, or hitboxes');
  });

  it('queues smart directional combos and executes queued hops with zero dead ground frames', () => {
    const frames = installDeterministicFrames();
    try {
      const deck = makeDeck();
      act(() => {
        root.render(createElement(CrossyRoadMode, { deck }));
      });

      const eng = (window as unknown as { __roadsterEngine: any }).__roadsterEngine;
      expect(eng).toBeDefined();
      eng.invulnerableTimer = 99;
      for (const r of [0, 1, 2, 3]) {
        const lane = eng.lanes.get(r);
        if (lane) {
          lane.type = 'plaza';
          lane.trees = [];
          lane.obstacles = [];
        }
      }

      // Rapid Left then Up dodge tap combo in the same frame preserves both in FIFO order
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
      });
      expect(eng.inputQueue).toEqual([
        [0, -1],
        [1, 0],
      ]);

      // First tick executes processInputQueue BEFORE advancing hopProgress (zero latency!)
      act(() => {
        frames.stepFrames(1, 16);
      });
      expect(eng.hopToRow).toBe(0);
      expect(eng.hopToCol).toBe(3);
      expect(eng.hopProgress).toBeGreaterThan(0);
      expect(eng.renderCol).toBeLessThan(4);
      expect(eng.inputQueue).toEqual([[1, 0]]);

      // Advance past 190ms hop duration (16 + 12*16 = 208ms) -> Left finishes mid-frame and carries dt directly into Up!
      act(() => {
        frames.stepFrames(12, 16);
      });
      expect(eng.playerRow).toBe(0);
      expect(eng.playerCol).toBe(3);
      expect(eng.hopToRow).toBe(1);
      expect(eng.hopToCol).toBe(3);
      expect(eng.hopProgress).toBeGreaterThan(0);
      expect(eng.hopProgress).toBeLessThan(1);
      expect(eng.renderRow).toBeGreaterThan(0);

      // Finish second hop cleanly
      act(() => {
        frames.stepFrames(13, 16);
      });
      expect(eng.playerRow).toBe(1);
      expect(eng.playerCol).toBe(3);
      expect(eng.hopProgress).toBe(1);
    } finally {
      frames.restore();
    }
  });

  it('triggers boundary micro-bump without 190ms lockout so immediate valid hop executes cleanly', () => {
    const frames = installDeterministicFrames();
    try {
      const deck = makeDeck();
      act(() => {
        root.render(createElement(CrossyRoadMode, { deck }));
      });

      const eng = (window as unknown as { __roadsterEngine: any }).__roadsterEngine;
      eng.invulnerableTimer = 99;
      eng.playerCol = 0;
      eng.renderCol = 0;
      eng.hopFromCol = 0;
      eng.hopToCol = 0;
      const lane1 = eng.lanes.get(1);
      if (lane1) {
        lane1.type = 'plaza';
        lane1.trees = [];
        lane1.obstacles = [];
      }

      // Attempt left at col 0 -> boundary bump + facing update, NO 190ms hop lockout
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft' }));
        frames.stepFrames(1, 16);
      });
      expect(eng.facingAngle).toBeCloseTo(-Math.PI / 2, 4);
      expect(eng.hopProgress).toBe(1);
      expect(eng.bumpTimer).toBeGreaterThan(0);

      // Immediately press ArrowUp on next frame without waiting 190ms -> starts forward hop right away
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
        frames.stepFrames(1, 16);
      });
      expect(eng.hopToRow).toBe(1);
      expect(eng.hopToCol).toBe(0);
      expect(eng.hopProgress).toBeGreaterThan(0);
      expect(eng.hopProgress).toBeLessThan(1);
    } finally {
      frames.restore();
    }
  });

  it('supports Pause/Resume via HUD toggle, P/Escape hotkeys, and window blur auto-pause', () => {
    const frames = installDeterministicFrames();
    try {
      const deck = makeDeck();
      act(() => {
        root.render(createElement(CrossyRoadMode, { deck }));
      });

      const eng = (window as unknown as { __roadsterEngine: any }).__roadsterEngine;
      eng.invulnerableTimer = 99;

      const pauseBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="roadster-pause-toggle"]',
      );
      expect(pauseBtn).not.toBeNull();
      expect(pauseBtn?.className).toContain('h-9');
      expect(pauseBtn?.className).toContain('rounded-full');

      // Pause with P key
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
      });
      expect(container.querySelector('[data-testid="roadster-pause-modal"]')).not.toBeNull();

      // Input ignored while paused
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        frames.stepFrames(1, 16);
      });
      expect(eng.hopToRow).toBe(0);

      // Resume with Escape key
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(container.querySelector('[data-testid="roadster-pause-modal"]')).toBeNull();

      // Window blur auto-pauses and clears crouch
      eng.isPreparingHop = true;
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      expect(eng.isPreparingHop).toBe(false);
      expect(container.querySelector('[data-testid="roadster-pause-modal"]')).not.toBeNull();

      // Resume via button
      const resumeBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="roadster-resume-button"]',
      );
      act(() => {
        resumeBtn?.click();
      });
      expect(container.querySelector('[data-testid="roadster-pause-modal"]')).toBeNull();
    } finally {
      frames.restore();
    }
  });

  it('preserves active run progress on vehicle fleet swap, supports hold-to-crouch touch posie, swipe >= 18px, and 400ms crash beat', () => {
    const frames = installDeterministicFrames();
    try {
      const deck = makeDeck();
      act(() => {
        root.render(createElement(CrossyRoadMode, { deck }));
      });

      const eng = (window as unknown as { __roadsterEngine: any }).__roadsterEngine;
      eng.invulnerableTimer = 99;
      for (const r of [1, 2, 3]) {
        const lane = eng.lanes.get(r);
        if (lane) {
          lane.type = 'plaza';
          lane.trees = [];
          lane.obstacles = [];
        }
      }

      const canvas = container.querySelector<HTMLCanvasElement>('[data-testid="roadster-canvas"]')!;
      const makePtr = (type: string, x: number, y: number, pointerId = 7) => {
        const Ctor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
        const ev = new Ctor(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
        Object.defineProperty(ev, 'pointerId', { value: pointerId });
        Object.defineProperty(ev, 'pointerType', { value: 'touch' });
        return ev;
      };

      // Hold-to-crouch on canvas waits calmly in crouch for 400ms without auto-lunging
      act(() => {
        canvas.dispatchEvent(makePtr('pointerdown', 200, 300));
        frames.stepFrames(25, 16);
      });
      expect(eng.isPreparingHop).toBe(true);
      expect(eng.playerRow).toBe(0);
      expect(eng.hopToRow).toBe(0);

      // Releasing tap triggers ONE forward hop
      act(() => {
        canvas.dispatchEvent(makePtr('pointerup', 200, 300));
        frames.stepFrames(13, 16);
      });
      expect(eng.isPreparingHop).toBe(false);
      expect(eng.playerRow).toBe(1);
      expect(eng.maxRowReached).toBe(1);

      // Swipe >= 18px right immediately triggers ONE directional hop & releases crouch
      act(() => {
        canvas.dispatchEvent(makePtr('pointerdown', 200, 300, 8));
        canvas.dispatchEvent(makePtr('pointermove', 224, 302, 8));
        canvas.dispatchEvent(makePtr('pointerup', 224, 302, 8));
        frames.stepFrames(13, 16);
      });
      expect(eng.playerRow).toBe(1);
      expect(eng.playerCol).toBe(5);

      // Swap vehicle mid-run: progress MUST be preserved (no reset to row 0)
      const optionsBtn = container.querySelector<HTMLButtonElement>('[data-testid="roadster-options-menu"]');
      act(() => {
        optionsBtn?.click();
      });
      const starshipBtn = container.querySelector<HTMLButtonElement>('[data-testid="roadster-vehicle-starship"]');
      act(() => {
        starshipBtn?.click();
      });

      const engAfterSwap = (window as unknown as { __roadsterEngine: any }).__roadsterEngine;
      expect(engAfterSwap).toBe(eng);
      expect(engAfterSwap.playerRow).toBe(1);
      expect(engAfterSwap.playerCol).toBe(5);
      expect(engAfterSwap.maxRowReached).toBe(1);
      expect(engAfterSwap.vehicleId).toBe('starship');

      // Verify ~400ms crash beat runs before opening Revive Quiz modal
      eng.invulnerableTimer = 0;
      const lane1 = eng.lanes.get(1);
      lane1.type = 'highway';
      lane1.speed = 0;
      lane1.obstacles = [{ x: 4.7, width: 1.15, kind: 'coupe', color: '#e11d48' }];
      act(() => {
        frames.stepFrames(1, 16);
      });
      expect(eng.crashType).toBe('impact');
      expect(container.querySelector('[data-testid="roadster-revive-modal"]')).toBeNull();

      // Advance 400ms (26 * 16ms = 416ms) -> Revive modal opens after crash beat
      act(() => {
        frames.stepFrames(26, 16);
      });
      expect(container.querySelector('[data-testid="roadster-revive-modal"]')).not.toBeNull();
    } finally {
      frames.restore();
    }
  });
});


