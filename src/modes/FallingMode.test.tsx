// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FallingMode,
  loadFallingHighScore,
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
    name: 'Cost Accounting Terms',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      makeCard('c1', 'Sunk Cost', 'Cost already incurred that cannot be recovered.'),
      makeCard('c2', 'Opportunity Cost', 'The benefit foregone by choosing one alternative over another.'),
      makeCard('c3', 'Fixed Cost', 'A cost that does not change with the level of output.'),
      makeCard('c4', 'Variable Cost', 'A cost that varies in direct proportion to changes in activity.'),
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

  it('renders FallingMode with HUD, shields, defense line, and 4-choice strike options', () => {
    const deck = makeDeck();
    const handleExit = vi.fn();

    act(() => {
      root.render(
        createElement(FallingMode, {
          deck,
          onExit: handleExit,
        }),
      );
    });

    expect(container.querySelector('[data-testid="falling-mode"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="falling-score"]')?.textContent).toBe('0');
    expect(container.querySelector('[data-testid="falling-shields"]')?.textContent).toContain('3');
    expect(container.textContent).toContain('Falling Terms');
    expect(container.textContent).toContain('Wave 1');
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
});
