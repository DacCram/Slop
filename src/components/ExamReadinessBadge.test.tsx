// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ExamReadinessBadge } from './ExamReadinessBadge';
import type { Folder, SRSCard } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ExamReadinessBadge Component (Exam mode)', () => {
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

  const mockFolder: Folder = {
    id: 'f-1',
    name: 'Financial Accounting',
    deckIds: ['d-1'],
    createdAt: '2026-01-01',
    settings: {
      newPerDay: 20,
      examDate: '2026-12-03',
    },
  };

  const mockCards: SRSCard[] = [
    // 2 mature cards (reps >= 2, interval >= 7)
    { id: 'c-1', front: 'Q1', back: 'A1', reps: 3, interval: 10, easeFactor: 2.5, dueDate: '2026-10-20', state: 'review' },
    { id: 'c-2', front: 'Q2', back: 'A2', reps: 2, interval: 7, easeFactor: 2.5, dueDate: '2026-10-22', state: 'review' },
    // 1 learning card
    { id: 'c-3', front: 'Q3', back: 'A3', reps: 1, interval: 3, easeFactor: 2.5, dueDate: '2026-10-15', state: 'learning' },
    // 1 new card
    { id: 'c-4', front: 'Q4', back: 'A4', reps: 0, interval: 0, easeFactor: 2.5, dueDate: '2026-10-13', state: 'new' },
  ];

  it('renders exam plan, projected finish, and readiness percentage', () => {
    act(() => {
      root.render(
        createElement(ExamReadinessBadge, {
          folder: mockFolder,
          cards: mockCards,
          today: '2026-10-13',
        })
      );
    });

    const text = container.textContent || '';
    // Exam date & plan
    expect(text).toContain('Exam');
    expect(text).toContain('3 Dec');
    // Readiness: 2 out of 4 cards = 50%
    expect(text).toContain('50%');
    expect(text).toContain('Ready');
    // Readiness tooltip definition
    const tooltip = container.querySelector('[data-testid="readiness-tooltip"]');
    expect(tooltip?.getAttribute('title')).toContain('reps ≥ 2 and interval ≥ 7');
  });

  it('renders contextual warnings when exam date is in the past', () => {
    const pastFolder: Folder = {
      ...mockFolder,
      settings: { ...mockFolder.settings, examDate: '2026-10-01' },
    };

    act(() => {
      root.render(
        createElement(ExamReadinessBadge, {
          folder: pastFolder,
          cards: mockCards,
          today: '2026-10-13',
        })
      );
    });

    const text = container.textContent || '';
    expect(text).toContain('Exam date is in the past');
  });

  it('returns null if folder has no examDate set', () => {
    const noExamFolder: Folder = {
      ...mockFolder,
      settings: { newPerDay: 20 },
    };

    act(() => {
      root.render(
        createElement(ExamReadinessBadge, {
          folder: noExamFolder,
          cards: mockCards,
          today: '2026-10-13',
        })
      );
    });

    expect(container.textContent).toBe('');
  });
});
