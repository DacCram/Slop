// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FallingMode,
  loadFallingHighScore,
  resolveFallingCapsuleSides,
  saveFallingHighScore,
} from './FallingMode';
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
    id: 'deck-falling-test',
    name: 'Cost & Audit Terms',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      makeCard(
        'c1',
        'Business Risk',
        'Business risk is the risk that an entity fails to achieve its business objectives or execute its strategies effectively.',
      ),
      makeCard(
        'c2',
        'Opportunity Cost',
        'The benefit foregone by choosing one alternative course of action over the next best alternative.',
      ),
      makeCard(
        'c3',
        'Fixed Cost',
        'A cost that does not change in total within the relevant range despite changes in the level of output.',
      ),
      makeCard(
        'c4',
        'Variable Cost',
        'A cost that varies in direct proportion to changes in the level of operational activity or volume.',
      ),
    ],
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('FallingMode (Falling Terms Arcade Game)', () => {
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

  it('persists and loads Falling Terms high scores through repo interface', () => {
    const saved = saveFallingHighScore(120);
    expect(saved).toBeGreaterThanOrEqual(120);
    expect(loadFallingHighScore()).toBe(saved);
  });

  it('always assigns opposite card sides to the falling capsule prompt and 4 strike options', () => {
    const deck = makeDeck();
    for (const card of deck.cards) {
      const resolved = resolveFallingCapsuleSides(card);
      expect(resolved.promptSide).toBe('front');
      expect(resolved.answerSide).toBe('back');
      expect(resolved.promptText).toBe(card.front);
      expect(resolved.answerText).toBe(card.back);
      expect(resolved.promptText).not.toBe(resolved.answerText);
    }
  });

  it('renders FallingMode with an active capsule immediately and distinct prompt vs strike options', () => {
    const deck = makeDeck();
    const handleExit = vi.fn();
    const handleSyncSrs = vi.fn();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
          onExit: handleExit,
          onSyncSrs: handleSyncSrs,
        }),
      );
    });

    expect(container.querySelector('[data-testid="falling-mode"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="falling-score"]')?.textContent).toBe('0');
    expect(container.querySelector('[data-testid="falling-shields"]')?.textContent).toContain('3');
    expect(container.textContent).toContain('Falling Terms');
    expect(container.textContent).toContain('Wave 1');

    // Immediate capsule spawn on mount
    const capsuleEl = container.querySelector('[data-testid="falling-capsule"]');
    expect(capsuleEl).not.toBeNull();
    const targetPromptEl = container.querySelector('[data-testid="falling-target-prompt"]');
    expect(targetPromptEl).not.toBeNull();
    const promptText = targetPromptEl?.textContent?.trim() ?? '';
    expect(promptText.length).toBeGreaterThan(0);

    // 4 Strike options are immediately rendered and show definitions (never the same text as promptText)
    const optionButtons = [0, 1, 2, 3].map((i) =>
      container.querySelector<HTMLButtonElement>(`[data-testid="falling-strike-option-${i}"]`),
    );
    expect(optionButtons.every((b) => b !== null)).toBe(true);
    for (const btn of optionButtons) {
      expect(btn?.textContent).not.toBe(promptText);
    }

    // Find the matching card and click the correct definition option to destroy the capsule
    const targetCard = deck.cards.find((c) => c.front === promptText)!;
    expect(targetCard).toBeDefined();
    const correctBtn = optionButtons.find((b) =>
      b?.textContent?.includes(targetCard.back),
    );
    expect(correctBtn).toBeDefined();

    act(() => {
      correctBtn?.click();
    });

    // Score increments, game does NOT log SRS reviews (isolating retention stats), and a new capsule is immediately available
    const updatedScore = Number(
      container.querySelector('[data-testid="falling-score"]')?.textContent ?? '0',
    );
    expect(updatedScore).toBeGreaterThan(0);
    expect(handleSyncSrs).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="falling-capsule"]')).not.toBeNull();
  });

  it('switches between 4-choice strike and type-to-destroy command bar', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
        }),
      );
    });

    const switchBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Switch to Type-In'),
    );
    expect(switchBtn).toBeTruthy();

    act(() => {
      switchBtn?.click();
    });

    expect(container.querySelector('[data-testid="falling-type-input"]')).not.toBeNull();
  });

  it('renders and activates Freeze and Zap power-ups from HUD and hotkeys', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
        }),
      );
    });

    const freezeBtn = container.querySelector<HTMLButtonElement>('[data-testid="falling-powerup-freeze"]');
    const zapBtn = container.querySelector<HTMLButtonElement>('[data-testid="falling-powerup-zap"]');

    expect(freezeBtn).not.toBeNull();
    expect(zapBtn).not.toBeNull();

    // Trigger Freeze
    act(() => {
      freezeBtn?.click();
    });

    expect(container.textContent).toContain('FROZEN');

    // Trigger Zap
    act(() => {
      zapBtn?.click();
    });

    expect(container.textContent).toContain('Zap');
  });

  it('advances wave count after 6 cleared terms, updates falling-wave-badge, triggers wave announcement, and escalates strike option density', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
        }),
      );
    });

    const waveBadge = container.querySelector('[data-testid="falling-wave-badge"]');
    expect(waveBadge).not.toBeNull();
    expect(waveBadge?.textContent).toContain('Wave 1');

    // Wave 1 renders 4 strike options (3 distractors + 1 correct)
    const wave1Options = container.querySelectorAll('[data-testid^="falling-strike-option-"]');
    expect(wave1Options.length).toBe(4);

    // Simulate clearing 6 terms
    for (let i = 0; i < 6; i++) {
      const zapBtn = container.querySelector<HTMLButtonElement>('[data-testid="falling-powerup-zap"]');
      if (zapBtn && !zapBtn.disabled) {
        act(() => {
          zapBtn.click();
        });
      } else {
        // Find correct strike option
        const targetPrompt = container.querySelector('[data-testid="falling-target-prompt"]')?.textContent?.trim() ?? '';
        const targetCard = deck.cards.find((c) => c.front === targetPrompt || c.back === targetPrompt);
        const options = Array.from(
          container.querySelectorAll<HTMLButtonElement>('[data-testid^="falling-strike-option-"]'),
        );
        const match = options.find((btn) => targetCard && (btn?.textContent?.includes(targetCard.front) || btn?.textContent?.includes(targetCard.back)));
        act(() => {
          (match || options[0])?.click();
        });
      }
    }

    // Wave 2 is reached and rendered in the HUD badge + wave-up banner, and strike options escalate to 5 choices (4 distractors)
    expect(container.querySelector('[data-testid="falling-wave-badge"]')?.textContent).toContain('Wave 2');
    expect(container.querySelector('[data-testid="falling-wave-banner"]')?.textContent).toContain('Wave 2');
    const wave2Options = container.querySelectorAll('[data-testid^="falling-strike-option-"]');
    expect(wave2Options.length).toBe(5);
  });

  it('displays combo formula, rules bar, and discoverable powerup tooltips', () => {
    const deck = makeDeck();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
        }),
      );
    });

    const formula = container.querySelector('[data-testid="falling-combo-formula"]');
    expect(formula).not.toBeNull();
    expect(formula?.textContent).toContain('12 base × combo');

    const rulesBar = container.querySelector('[data-testid="falling-rules-bar"]');
    expect(rulesBar).not.toBeNull();
    expect(rulesBar?.textContent).toContain('Rules: 12 base × combo multiplier');
    expect(rulesBar?.textContent).toContain('Freeze [F] halts 5s');

    const freezeBtn = container.querySelector<HTMLButtonElement>('[data-testid="falling-powerup-freeze"]');
    expect(freezeBtn?.getAttribute('title')).toContain('Freeze power-up: halts all falling capsules');

    const zapBtn = container.querySelector<HTMLButtonElement>('[data-testid="falling-powerup-zap"]');
    expect(zapBtn?.getAttribute('title')).toContain('Zap power-up: vaporizes lowest falling capsule');

    const shieldsSpan = container.querySelector('[data-testid="falling-shields"]');
    expect(shieldsSpan?.getAttribute('title')).toContain('Defense Shields: absorbs 1 capsule impact');
  });
});
