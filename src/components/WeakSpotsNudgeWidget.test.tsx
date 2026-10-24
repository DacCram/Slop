// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WeakSpotsNudgeWidget } from './WeakSpotsNudgeWidget';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';
import { setFeatureEnabled } from '../lib/features/featureSettings';
import type { SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(over: Partial<SRSCard> = {}): SRSCard {
  return {
    id: over.id ?? 'c-1',
    front: over.front ?? 'Dr Cash £500 | Cr Revenue £500',
    back: over.back ?? 'Cash revenue entry',
    reps: over.reps ?? 1,
    interval: over.interval ?? 2,
    easeFactor: over.easeFactor ?? 2.5,
    dueDate: over.dueDate ?? '2026-10-15',
    state: over.state ?? 'review',
    lapses: over.lapses ?? 0,
    ...over,
  };
}

describe('WeakSpotsNudgeWidget (Item 18)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setRepository(createMemoryRepository());
    setFeatureEnabled('weakSpots', true);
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

  it('formats nudge copy as "3 cards need attention · 5 min fix" and launches weak spots on click', () => {
    const cards: SRSCard[] = [
      makeCard({ id: 'w1', front: 'IAS 16 Revaluation Reserve', lapses: 4, easeFactor: 1.7 }),
      makeCard({ id: 'w2', front: 'IFRS 15 5-Step Model', lapses: 2, easeFactor: 2.1 }),
      makeCard({ id: 'w3', front: 'Accrued Expense Adjustment', testMisses: 1, easeFactor: 2.4 }),
      makeCard({ id: 'ok', front: 'Basic Accounting Equation', lapses: 0, easeFactor: 2.5 }),
    ];

    const onOpenWeakSpots = vi.fn();

    act(() => {
      root.render(
        createElement(WeakSpotsNudgeWidget, {
          cards,
          onOpenWeakSpots,
        }),
      );
    });

    const widget = container.querySelector('[data-testid="weak-spots-nudge-widget"]');
    expect(widget).not.toBeNull();
    const text = widget?.textContent || '';
    expect(text).toContain('3 cards need attention · 5 min fix');
    expect(text).toContain('1 leech');
    expect(text).toContain('IAS 16 Revaluation Reserve');
    expect(text).not.toContain('\u2014');

    const actionBtn = container.querySelector(
      '[data-testid="weak-spots-nudge-action"]',
    ) as HTMLButtonElement | null;
    expect(actionBtn).not.toBeNull();

    act(() => {
      actionBtn?.click();
    });

    expect(onOpenWeakSpots).toHaveBeenCalledTimes(1);
  });

  it('renders singular copy "1 card needs attention · 2 min fix" when 1 weak spot exists', () => {
    const cards: SRSCard[] = [
      makeCard({ id: 'w1', front: 'Deferred Tax Liability', lapses: 2, easeFactor: 2.0 }),
    ];

    act(() => {
      root.render(
        createElement(WeakSpotsNudgeWidget, {
          cards,
          onOpenWeakSpots: vi.fn(),
        }),
      );
    });

    expect(container.textContent).toContain('1 card needs attention · 2 min fix');
  });

  it('renders an honest empty state when 0 cards need attention', () => {
    const cards: SRSCard[] = [
      makeCard({ id: 'ok1', lapses: 0, easeFactor: 2.5 }),
    ];

    act(() => {
      root.render(
        createElement(WeakSpotsNudgeWidget, {
          cards,
          onOpenWeakSpots: vi.fn(),
        }),
      );
    });

    const text = container.textContent || '';
    expect(text).toContain('No weak spots detected');
    expect(text).not.toContain('\u2014');
  });

  it('respects the weakSpots feature setting and renders nothing when disabled', () => {
    setFeatureEnabled('weakSpots', false);
    const cards: SRSCard[] = [
      makeCard({ id: 'w1', lapses: 5, easeFactor: 1.6 }),
    ];

    act(() => {
      root.render(
        createElement(WeakSpotsNudgeWidget, {
          cards,
          onOpenWeakSpots: vi.fn(),
        }),
      );
    });

    expect(container.querySelector('[data-testid="weak-spots-nudge-widget"]')).toBeNull();
  });
});
