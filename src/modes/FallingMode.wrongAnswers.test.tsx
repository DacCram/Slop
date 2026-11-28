// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FallingMode } from './FallingMode';
import type { Deck, SRSCard } from '../types';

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
    dueDate: '2026-11-15',
    state: 'review',
  };
}

function makeLongDeck(): Deck {
  return {
    id: 'deck-falling-wrong',
    name: 'Accounting Long Prompts',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      makeCard(
        'c1',
        'What is the statement of financial position in accrual accounting when classifying all assets and claims?',
        'The balance sheet summarizing assets, liabilities, and equity at a specific point in time under GAAP.',
      ),
      makeCard(
        'c2',
        'What is the quick acid test liquidity ratio excluding inventory and prepaid expenses?',
        'Cash plus marketable securities plus receivables divided by current liabilities.',
      ),
      makeCard(
        'c3',
        'What is bad debt expense under the allowance method of accounts receivable?',
        'Estimated uncollectible credit sales recognized in the same period as revenue.',
      ),
      makeCard(
        'c4',
        'What is accumulated depreciation on the classified balance sheet?',
        'A contra-asset account capturing cumulative depreciation charged against fixed assets.',
      ),
    ],
  };
}

describe('FallingMode wrong answer handling and non-truncated text', () => {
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

  it('marks wrong Strike choices disabled with inline feedback, keeps round alive, and removes line-clamp truncation', () => {
    const deck = makeLongDeck();
    act(() => {
      root.render(createElement(FallingMode, { deck }));
    });

    const promptEl = container.querySelector('[data-testid="falling-target-prompt"]')!;
    expect(promptEl.className).not.toContain('line-clamp');

    const capsuleEl = container.querySelector('[data-testid="falling-capsule"]')!;
    const capsuleSpan = capsuleEl.querySelector('span');
    expect(capsuleSpan?.className).not.toContain('line-clamp');

    const promptText = promptEl.textContent?.trim() ?? '';
    const matchedCard = deck.cards.find(
      (c) => c.front === promptText || c.back === promptText,
    )!;
    const expectedAnswer =
      matchedCard.front === promptText ? matchedCard.back : matchedCard.front;

    const optionButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid^="falling-strike-option-"]'),
    );
    expect(optionButtons.length).toBeGreaterThanOrEqual(4);
    for (const btn of optionButtons) {
      expect(btn.innerHTML).not.toContain('line-clamp');
    }

    const wrongBtn = optionButtons.find(
      (btn) => !(btn.textContent ?? '').includes(expectedAnswer),
    )!;
    const rightBtn = optionButtons.find((btn) =>
      (btn.textContent ?? '').includes(expectedAnswer),
    )!;

    act(() => {
      wrongBtn.click();
    });

    expect(wrongBtn.disabled).toBe(true);
    expect(wrongBtn.getAttribute('aria-invalid')).toBe('true');
    expect(wrongBtn.className).toContain('bouncematch-shake');
    const feedback = container.querySelector('[data-testid="falling-wrong-feedback"]');
    expect(feedback?.textContent).toContain('Wrong choice');
    const toast = container.querySelector('[data-testid="falling-toast"]');
    expect(toast?.textContent).toContain('Strike Missed');

    // Correct button remains enabled and resolves the capsule
    expect(rightBtn.disabled).toBe(false);
    act(() => {
      rightBtn.click();
    });
    expect(container.querySelector('[data-testid="falling-wrong-feedback"]')).toBeNull();
  });

  it('rejects stopword and wrong Type-In submissions with visible feedback instead of silently dropping them', () => {
    const deck = makeLongDeck();
    act(() => {
      root.render(createElement(FallingMode, { deck }));
    });

    const switchBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Switch to Type-In'),
    )!;
    act(() => {
      switchBtn.click();
    });

    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="falling-type-input"]',
    )!;
    const form = input.closest('form')!;
    const setInputValue = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // Stopword "the" appears in prompts, yet must not falsely clear the target
    act(() => {
      setInputValue('the');
    });
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(
      container.querySelector('[data-testid="falling-wrong-feedback"]')?.textContent,
    ).toContain('No match for "the"');

    // Unrelated wrong answer shows feedback too
    act(() => {
      setInputValue('wrong answer xyz');
    });
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(
      container.querySelector('[data-testid="falling-wrong-feedback"]')?.textContent,
    ).toContain('No match for "wrong answer xyz"');
    expect(container.querySelector('[data-testid="falling-toast"]')?.textContent).toContain(
      'No matching term',
    );
  });
});
