// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SRSCard } from '../types';
import { ExamCramModal } from './ExamCramModal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string, opts: Partial<SRSCard> = {}): SRSCard {
  return {
    id,
    front,
    back,
    reps: 1,
    lapses: 1,
    interval: 1,
    easeFactor: 2.2,
    testMisses: 1,
    state: 'review',
    dueDate: '2026-10-24',
    createdAt: Date.now(),
    ...opts,
  };
}

describe('ExamCramModal', () => {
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

  it('renders countdown header, card content, flips, and handles nailed decision', () => {
    const cards = [
      makeCard('c1', 'IAS 37 Contingent Liability', 'Possible obligation whose existence depends on future events', { testMisses: 2 }),
      makeCard('c2', 'IAS 38 Development Criteria', 'PIRATE criteria for capitalization', { lapses: 3 }),
    ];

    const handleComplete = vi.fn();

    act(() => {
      root.render(
        createElement(ExamCramModal, {
          cards,
          daysRemaining: 3,
          examName: 'AC101',
          isOpen: true,
          onClose: () => {},
          onDrillComplete: handleComplete,
        }),
      );
    });

    expect(container.textContent).toContain('AC101 · Exam in 3 days: 2 priority cards');
    expect(container.textContent).toContain('IAS 38 Development Criteria');

    // Click Nailed It for card 1
    const nailedBtn = container.querySelector('[data-testid="cram-nailed-btn"]') as HTMLButtonElement;
    act(() => {
      nailedBtn.click();
    });

    // Card 2 is shown
    expect(container.textContent).toContain('IAS 37 Contingent Liability');

    // Click Nailed It for card 2
    const nailedBtn2 = container.querySelector('[data-testid="cram-nailed-btn"]') as HTMLButtonElement;
    act(() => {
      nailedBtn2.click();
    });

    expect(container.textContent).toContain('Exam Cram Drill Complete');
    expect(handleComplete).toHaveBeenCalledWith(2);
  });
});
