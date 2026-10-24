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

    expect(container.textContent).toContain('SCORE');
    expect(container.textContent).toContain('Wave 1');

    const input = container.querySelector('[data-testid="typerush-input"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    act(() => {
      input.value = 'Asset';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
});
