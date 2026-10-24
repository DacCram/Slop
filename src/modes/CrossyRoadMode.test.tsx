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

    // SpaceX / Tesla Fleet selector buttons (consolidated in top HUD without canvas overlap)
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
});


