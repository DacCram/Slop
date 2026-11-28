// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck, SRSCard } from '../types';
import { BounceMatchMode } from './BounceMatchMode';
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
    state: 'review',
    dueDate: '2026-11-15',
    createdAt: Date.now(),
  };
}

function makeDeck(cards: SRSCard[]): Deck {
  return {
    id: 'deck-bm-test',
    name: 'Accounting Terms',
    title: 'Accounting Terms',
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function mockMatchMedia(reducedMotion: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  });
}

describe('BounceMatchMode Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleCards: SRSCard[] = [
    makeCard('c1', 'Asset', 'Economic resource controlled by the entity'),
    makeCard('c2', 'Liability', 'Present obligation of the entity'),
    makeCard('c3', 'Equity', 'Residual interest after deducting liabilities'),
    makeCard('c4', 'Revenue', 'Inflow of economic benefits from operations'),
    makeCard('c5', 'Expense', 'Outflow of economic benefits in the period'),
    makeCard('c6', 'Drawings', 'Owner withdrawals that reduce equity in the business'),
    makeCard('c7', 'Prepaid Expense', 'Advance payment recorded as an asset until consumed'),
    makeCard('c8', 'Accrued Revenue', 'Revenue earned before cash has been received'),
    makeCard('c9', 'Working Capital', 'Current assets minus current liabilities'),
    makeCard('c10', 'Trial Balance', 'Schedule listing ledger debit and credit balances'),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function findCorrectAndWrongButtons(cards: SRSCard[], expectedOptionCount = 6) {
    const keyEl = container.querySelector('[data-testid="bouncematch-key-term"]');
    const keyText = keyEl?.textContent || '';
    const matchedCard = [...cards]
      .sort((a, b) => b.front.length - a.front.length)
      .find((c) => keyText.includes(c.front));
    expect(matchedCard).toBeDefined();

    const optionBtns = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid^="bouncematch-option-"]'),
    );
    expect(optionBtns).toHaveLength(expectedOptionCount);

    const correctBtn = optionBtns.find((btn) => btn.textContent?.includes(matchedCard!.back));
    const wrongBtn = optionBtns.find((btn) => !btn.textContent?.includes(matchedCard!.back));
    expect(correctBtn).toBeDefined();
    expect(wrongBtn).toBeDefined();
    return { matchedCard: matchedCard!, optionBtns, correctBtn: correctBtn!, wrongBtn: wrongBtn! };
  }

  it('defaults to 6 options and shows guard message with fallback option switcher when deck is smaller than option count', () => {
    const smallDeck = makeDeck(sampleCards.slice(0, 5));

    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck: smallDeck,
          onExit: () => {},
        }),
      );
    });

    const msg = container.querySelector('[data-testid="bouncematch-min-cards-msg"]');
    expect(msg).not.toBeNull();
    expect(msg?.textContent).toContain('Bounce Match needs at least 6 cards in the deck');
    expect(container.querySelector('[data-testid="bouncematch-play-area"]')).toBeNull();

    // 5-card deck still allows quick-switching to 4 options right from the guard
    const switchTo4 = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-guard-options-4"]');
    expect(switchTo4).not.toBeNull();
    act(() => {
      switchTo4?.click();
    });
    expect(container.querySelector('[data-testid="bouncematch-play-area"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid^="bouncematch-option-"]')).toHaveLength(4);
  });

  it('scores, shows streak and bonus from Round 1, never repeats terms across 10 rounds, and lets pause menu change option count', () => {
    const deck = makeDeck(sampleCards);

    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck,
          onExit: () => {},
        }),
      );
    });

    expect(container.querySelector('[data-testid="bouncematch-round"]')?.textContent).toContain(
      'Round 1 of 10',
    );
    expect(container.querySelector('[data-testid="bouncematch-streak"]')?.textContent).toContain('streak 0');

    // Default renders 6 options (1 correct + 5 distractors)
    const { matchedCard: firstCard, correctBtn } = findCorrectAndWrongButtons(sampleCards, 6);

    act(() => {
      correctBtn.click();
    });

    expect(correctBtn.getAttribute('data-state')).toBe('correct');
    expect(container.querySelector('[data-testid="bouncematch-score"]')?.textContent).toBe('100');
    expect(container.querySelector('[data-testid="bouncematch-streak"]')?.textContent).toContain('+100, streak 1');

    // Advances to Round 2 with a different key term after short success animation
    act(() => {
      vi.advanceTimersByTime(420);
    });

    expect(container.querySelector('[data-testid="bouncematch-round"]')?.textContent).toContain(
      'Round 2 of 10',
    );
    const nextKeyText = container.querySelector('[data-testid="bouncematch-key-term"]')?.textContent || '';
    expect(nextKeyText).not.toContain(firstCard.front);

    // Pause menu allows changing options to 8
    const pauseBtn = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-pause-btn"]')!;
    act(() => {
      pauseBtn.click();
    });
    const opt8Btn = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-pause-options-8"]')!;
    act(() => {
      opt8Btn.click();
    });
    expect(container.querySelectorAll('[data-testid^="bouncematch-option-"]')).toHaveLength(8);
  });

  it('shakes and disables wrong option, displays teaching note below arena, resets streak, and completes round cleanly', () => {
    const deck = makeDeck(sampleCards);

    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck,
          onExit: () => {},
        }),
      );
    });

    // Build a 1-streak first on Round 1
    const r1 = findCorrectAndWrongButtons(sampleCards, 6);
    act(() => {
      r1.correctBtn.click();
      vi.advanceTimersByTime(420);
    });
    expect(container.querySelector('[data-testid="bouncematch-streak"]')?.textContent).toContain('streak 1');

    // On Round 2, click a wrong option
    const r2 = findCorrectAndWrongButtons(sampleCards, 6);
    act(() => {
      r2.wrongBtn.click();
    });

    expect(r2.wrongBtn.getAttribute('data-state')).toBe('wrong');
    expect(r2.wrongBtn.disabled).toBe(true);
    expect(r2.wrongBtn.className).toContain('bouncematch-shake');
    expect(container.querySelector('[data-testid="bouncematch-wrong-note"]')?.textContent).toContain(r2.matchedCard.front);
    // Wrong option remains visible in the play area and round continues with streak reset to 0
    expect(container.querySelectorAll('[data-testid^="bouncematch-option-"]')).toHaveLength(6);
    expect(container.querySelector('[data-testid="bouncematch-streak"]')?.textContent).toContain('streak 0');
    expect(container.querySelector('[data-testid="bouncematch-round"]')?.textContent).toContain(
      'Round 2 of 10',
    );

    // Player now taps the correct option and advances with 50 recovery points
    act(() => {
      r2.correctBtn.click();
      vi.advanceTimersByTime(420);
    });

    expect(container.querySelector('[data-testid="bouncematch-score"]')?.textContent).toBe('150');
    expect(container.querySelector('[data-testid="bouncematch-wrong-note"]')).toBeNull();
    expect(container.querySelector('[data-testid="bouncematch-round"]')?.textContent).toContain(
      'Round 3 of 10',
    );
  });

  it('renders a static grid with 6 options when prefers-reduced-motion is enabled and completes small decks early without repeating terms', () => {
    mockMatchMedia(true);
    const sixCardDeck = makeDeck(sampleCards.slice(0, 6));

    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck: sixCardDeck,
          onExit: () => {},
        }),
      );
    });

    const playArea = container.querySelector('[data-testid="bouncematch-play-area"]');
    expect(playArea?.getAttribute('data-layout')).toBe('grid');
    expect(playArea?.className).toContain('grid-cols-2');
    expect(container.querySelector('[data-testid="bouncematch-round"]')?.textContent).toContain(
      'Round 1 of 6',
    );

    const options = container.querySelectorAll<HTMLButtonElement>('[data-testid^="bouncematch-option-"]');
    expect(options).toHaveLength(6);
    for (const opt of options) {
      expect(opt.style.left).toBe('');
      expect(opt.style.top).toBe('');
    }

    // Play all 6 unique rounds and confirm zero repeats + clean early summary
    const askedTerms = new Set<string>();
    for (let r = 1; r <= 6; r++) {
      const roundData = findCorrectAndWrongButtons(sampleCards.slice(0, 6), 6);
      expect(askedTerms.has(roundData.matchedCard.front)).toBe(false);
      askedTerms.add(roundData.matchedCard.front);
      act(() => {
        roundData.correctBtn.click();
        vi.advanceTimersByTime(420);
      });
    }
    expect(askedTerms.size).toBe(6);
    expect(container.querySelector('[data-testid="bouncematch-summary"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="bouncematch-early-end-note"]')?.textContent).toContain(
      '6 distinct terms',
    );
  });

  it('pauses both movement and timer on Pause, and restarts both on Resume', () => {
    const rafCallbacks: Array<(ts: number) => void> = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const deck = makeDeck(sampleCards);
    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck,
          onExit: () => {},
        }),
      );
    });

    const opt0 = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-option-0"]')!;
    const initialLeft = opt0.style.left;

    // Drive two animation frames + 1.2s timer
    act(() => {
      const cb1 = rafCallbacks.shift();
      cb1?.(100);
      const cb2 = rafCallbacks.shift();
      cb2?.(140);
      vi.advanceTimersByTime(1200);
    });

    expect(opt0.style.left).not.toBe(initialLeft);
    expect(container.querySelector('[data-testid="bouncematch-timer"]')?.textContent).toBe('0:01');

    // Pause game
    const pauseBtn = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-pause-btn"]')!;
    act(() => {
      pauseBtn.click();
    });

    expect(container.querySelector('[data-testid="bouncematch-paused-overlay"]')).not.toBeNull();
    const pausedLeft = opt0.style.left;
    const pausedTimer = container.querySelector('[data-testid="bouncematch-timer"]')?.textContent;

    // Advance fake timers while paused: timer and positions must not change
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(opt0.style.left).toBe(pausedLeft);
    expect(container.querySelector('[data-testid="bouncematch-timer"]')?.textContent).toBe(pausedTimer);

    // Resume via Pause/Resume toggle
    act(() => {
      pauseBtn.click();
    });
    expect(container.querySelector('[data-testid="bouncematch-paused-overlay"]')).toBeNull();

    // Advance rAF and timer after resume: both resume moving & counting
    act(() => {
      const cbResume1 = rafCallbacks.pop();
      cbResume1?.(5000);
      const cbResume2 = rafCallbacks.pop();
      cbResume2?.(5040);
      vi.advanceTimersByTime(1200);
    });

    expect(opt0.style.left).not.toBe(pausedLeft);
    expect(container.querySelector('[data-testid="bouncematch-timer"]')?.textContent).toBe('0:02');
  });

  it('highlights the key term and tracks pointer cursor spotlight like flashcards', () => {
    const formattedCards: SRSCard[] = sampleCards.map((c, idx) =>
      idx === 0
        ? makeCard(c.id, `==${c.front}==`, `**${c.front}**: ${c.back}`)
        : makeCard(c.id, `==${c.front}==`, `**${c.front}**: ${c.back}`),
    );

    act(() => {
      root.render(
        createElement(BounceMatchMode, {
          deck: makeDeck(formattedCards),
          initialOptionCount: 4,
          onExit: () => {},
        }),
      );
    });

    const termHighlight = container.querySelector('[data-testid="bouncematch-term-highlight"]');
    expect(termHighlight).not.toBeNull();
    expect(termHighlight?.tagName).toBe('MARK');

    const opt0 = container.querySelector<HTMLButtonElement>('[data-testid="bouncematch-option-0"]')!;
    expect(opt0.querySelector('[data-testid="bouncematch-card-spotlight"]')).not.toBeNull();
    expect(opt0.querySelector('strong')).not.toBeNull();

    // Mock bounding rect and dispatch pointermove & pointerleave
    vi.spyOn(opt0, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      width: 200,
      height: 100,
      right: 300,
      bottom: 150,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });

    const EventCtor = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent;
    act(() => {
      opt0.dispatchEvent(new EventCtor('pointermove', { bubbles: true, clientX: 150, clientY: 125 }));
    });
    expect(opt0.style.getPropertyValue('--glare-x')).toBe('25.0%');
    expect(opt0.style.getPropertyValue('--glare-y')).toBe('75.0%');
    expect(opt0.style.getPropertyValue('--glare-opacity')).toBe('1');

    act(() => {
      opt0.dispatchEvent(
        new EventCtor('pointerout', { bubbles: true, relatedTarget: document.body }),
      );
      opt0.dispatchEvent(new EventCtor('pointercancel', { bubbles: true }));
    });
    expect(opt0.style.getPropertyValue('--glare-opacity')).toBe('0');
  });
});
