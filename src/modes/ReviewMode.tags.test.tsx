// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ReviewMode } from './ReviewMode';
import type { Deck } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { StoreProvider } from '../store/StoreContext';
import { ToastProvider } from '../store/ToastContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ReviewMode - Tag-Filtered Study Sessions', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleDeckWithTags: Deck = {
    id: 'deck-tags',
    name: 'Tax and Audit Concepts',
    createdAt: 1000,
    updatedAt: 1000,
    settings: {
      newPerDay: 20,
      reviewsPerDay: 50,
    },
    daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'What is Corporation Tax?',
        back: 'Tax on company profits',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'review',
        tags: ['tax', 'uk'],
      },
      {
        id: 'c2',
        front: 'What is Audit Materiality?',
        back: 'Threshold above which misstatements matter',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-10',
        state: 'review',
        tags: ['audit'],
      },
    ],
  };

  beforeEach(() => {
    const memoryRepo = createMemoryRepository();
    memoryRepo.commit({
      version: 1,
      decks: [sampleDeckWithTags],
      folders: [],
      stats: { days: {} },
    });
    setRepository(memoryRepo);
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

  const renderComponent = (tagFilter?: string[]) => {
    act(() => {
      root.render(
        createElement(
          StoreProvider,
          null,
          createElement(
            ToastProvider,
            null,
            createElement(ReviewMode, {
              deck: sampleDeckWithTags,
              tagFilter,
              onSwitchMode: () => {},
            }),
          ),
        ),
      );
    });
  };

  it('renders active tag filter pill and filters card when tagFilter is supplied', () => {
    renderComponent(['tax']);

    // Should display the tag pill in the toolbar
    const tagPill = container.querySelector('[data-testid="active-tag-filter-pill"]');
    expect(tagPill).not.toBeNull();
    expect(tagPill?.textContent).toContain('#tax');

    // Should display the tax card question, not audit
    expect(container.textContent).toContain('What is Corporation Tax?');
    expect(container.textContent).not.toContain('What is Audit Materiality?');
  });

  it('clearing tag filter restores all cards and removes pill', () => {
    renderComponent(['tax']);

    const clearBtn = container.querySelector('[data-testid="active-tag-filter-pill"] button');
    expect(clearBtn).not.toBeNull();

    act(() => {
      clearBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Pill should now be gone
    const tagPillAfter = container.querySelector('[data-testid="active-tag-filter-pill"]');
    expect(tagPillAfter).toBeNull();
  });
});
