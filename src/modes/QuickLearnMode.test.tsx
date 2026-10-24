// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { QuickLearnMode } from './QuickLearnMode';
import { StoreProvider } from '../store/StoreContext';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setRepository } from '../lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeTestCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    lapses: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-24',
    state: 'new',
    createdAt: Date.now(),
  };
}

describe('QuickLearnMode Component', () => {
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

  it('renders unseen cards, allows flipping, and advances on decision', () => {
    const cards = [
      makeTestCard('c1', 'Cost of Sales Formula', 'Opening Inventory + Purchases - Closing Inventory'),
      makeTestCard('c2', 'Current Ratio Formula', 'Current Assets / Current Liabilities'),
    ];

    const deck: Deck = {
      id: 'd1',
      name: 'Accounting Standards',
      title: 'Accounting Standards',
      cards,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-24', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [deck],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);

    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(QuickLearnMode, {
            deck,
            onExit: () => {},
          }),
        ),
      );
    });

    expect(container.textContent).toContain('Cost of Sales Formula');
    expect(container.textContent).toContain('Card 1 of 2');

    // Click Got It for card 1
    const gotItBtn = container.querySelector('[data-testid="quick-learn-got-it"]') as HTMLButtonElement;
    expect(gotItBtn).not.toBeNull();

    act(() => {
      gotItBtn.click();
    });

    // Card 2 is now shown
    expect(container.textContent).toContain('Current Ratio Formula');
    expect(container.textContent).toContain('Card 2 of 2');

    // Click Not Yet for card 2
    const notYetBtn = container.querySelector('[data-testid="quick-learn-not-yet"]') as HTMLButtonElement;
    act(() => {
      notYetBtn.click();
    });

    // Session completes
    expect(container.textContent).toContain('Quick-Learn Complete');
    expect(container.textContent).toContain('Graduated (Got It)');
    expect(container.textContent).toContain('Needs Focus (Not Yet)');
  });
});
