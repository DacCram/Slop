// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { TypeRushMode } from './TypeRushMode';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setRepository } from '../lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    dueDate: '2026-10-24',
    state: 'review',
    createdAt: Date.now(),
  };
}

describe('TypeRushMode Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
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

  it('renders HUD, input box, and accepts typed term input', () => {
    const cards = [
      makeCard('c1', 'Asset', 'Resource controlled by the entity resulting from past events'),
    ];

    const deck: Deck = {
      id: 'd1',
      name: 'Accounting Fundamentals',
      title: 'Accounting Fundamentals',
      cards,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    };

    act(() => {
      root.render(
        createElement(TypeRushMode, {
          deck,
          onExit: () => {},
        }),
      );
    });

    expect(container.textContent).toContain('Start Type Rush');
    expect(container.textContent).toContain('Scoring Breakdown');
    expect(container.textContent).toContain('Games do not change SRS intervals; misses are listed in Weak Spots');

    // Click Start Type Rush button
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="typerush-start-btn"]');
    expect(startBtn).not.toBeNull();
    act(() => {
      startBtn?.click();
    });

    expect(container.textContent).toContain('SCORE');
    expect(container.textContent).toContain('Wave 1');
    expect(container.textContent).toContain('Games do not change SRS intervals; misses are listed in Weak Spots');

    const input = container.querySelector('[data-testid="typerush-input"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    act(() => {
      input.value = 'Asset';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  it('discards keystrokes that arrived before catch completed', () => {
    const cards = [
      makeCard('c1', 'Cash', 'Current asset'),
      makeCard('c2', 'Debt', 'Current liability'),
    ];

    const deck: Deck = {
      id: 'd1',
      name: 'Speed',
      cards,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
    };

    act(() => {
      root.render(
        createElement(TypeRushMode, {
          deck,
          onExit: () => {},
        }),
      );
    });

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="typerush-start-btn"]');
    act(() => {
      startBtn?.click();
    });

    const input = container.querySelector('[data-testid="typerush-input"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    const setInputValue = (val: string, timeStamp?: number) => {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeSetter?.call(input, val);
      const ev = new Event('input', { bubbles: true });
      if (timeStamp !== undefined) {
        Object.defineProperty(ev, 'timeStamp', { value: timeStamp });
      }
      input.dispatchEvent(ev);
    };

    // Type active falling term to catch it
    const targetTerm = container.textContent?.includes('Current asset') ? 'Cash' : 'Debt';
    act(() => {
      setInputValue(targetTerm, 100);
    });

    // Keystroke arriving immediately (or timestamped before catch completed) is discarded
    act(() => {
      setInputValue('X', 50);
    });

    expect(input.value).toBe('');
  });
});
