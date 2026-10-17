// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateFolderExamMetrics,
  buildExamStudyQueue,
  loadFolderExamConfig,
  saveFolderExamConfig,
  clearFolderExamConfig,
  type FolderExamConfig,
} from './examCountdown';
import type { Deck, Folder } from '../types';
import { setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';

describe('examCountdown logic', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  const mockFolder: Folder = {
    id: 'f-tax',
    name: 'Tax Law 2026',
    deckIds: ['deck-1', 'deck-2'],
    createdAt: '2026-01-01',
  };

  const mockDeck1: Deck = {
    id: 'deck-1',
    name: 'Corporate Tax',
    folderId: 'f-tax',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c1',
        front: 'VAT registration threshold',
        back: '£90,000',
        reps: 3,
        interval: 30,
        easeFactor: 2.5,
        dueDate: '2026-10-17',
        state: 'review',
      },
      {
        id: 'c2',
        front: 'Capital allowances annual investment allowance',
        back: '£1,000,000',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-17',
        state: 'new',
      },
    ],
  };

  const mockDeck2: Deck = {
    id: 'deck-2',
    name: 'Income Tax',
    folderId: 'f-tax',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-10-17', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [
      {
        id: 'c3',
        front: 'Personal allowance',
        back: '£12,570',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-17',
        state: 'new',
      },
    ],
  };

  it('calculates metrics for urgent exam within 7 days', () => {
    const config: FolderExamConfig = {
      folderId: 'f-tax',
      examName: 'Tax Law Final Exam',
      targetDate: '2026-10-22', // 5 days from 2026-10-17
      selectedDeckIds: ['deck-1', 'deck-2'],
    };

    const metrics = calculateFolderExamMetrics(config, [mockDeck1, mockDeck2], '2026-10-17');
    expect(metrics.daysRemaining).toBe(5);
    expect(metrics.isPast).toBe(false);
    expect(metrics.totalCards).toBe(3);
    expect(metrics.maturedCards).toBe(1);
    expect(metrics.newCards).toBe(2);
    expect(metrics.coveragePercent).toBe(33);
    // Unmastered = 2, days = 5 -> requiredDailyPace = ceil(2/5) = 1
    expect(metrics.requiredDailyPace).toBe(1);
    expect(metrics.examStatus).toBe('urgent');
  });

  it('calculates metrics for approaching exam between 8 and 21 days', () => {
    const config: FolderExamConfig = {
      folderId: 'f-tax',
      examName: 'Tax Law Midterm',
      targetDate: '2026-11-01', // 15 days from 2026-10-17
      selectedDeckIds: ['deck-1'],
    };

    const metrics = calculateFolderExamMetrics(config, [mockDeck1, mockDeck2], '2026-10-17');
    expect(metrics.daysRemaining).toBe(15);
    expect(metrics.totalCards).toBe(2); // Only deck-1
    expect(metrics.maturedCards).toBe(1);
    expect(metrics.coveragePercent).toBe(50);
    expect(metrics.examStatus).toBe('approaching');
  });

  it('calculates metrics for on-track exam > 21 days', () => {
    const config: FolderExamConfig = {
      folderId: 'f-tax',
      examName: 'Tax Law Comprehensive',
      targetDate: '2026-12-01', // 45 days
      selectedDeckIds: [],
    };

    const metrics = calculateFolderExamMetrics(config, [mockDeck1, mockDeck2], '2026-10-17');
    expect(metrics.daysRemaining).toBe(45);
    expect(metrics.examStatus).toBe('on-track');
  });

  it('builds an exam study queue prioritizing due reviews then new cards', () => {
    const config: FolderExamConfig = {
      folderId: 'f-tax',
      examName: 'Tax Law Final',
      targetDate: '2026-10-22',
      selectedDeckIds: ['deck-1', 'deck-2'],
    };

    const metrics = calculateFolderExamMetrics(config, [mockDeck1, mockDeck2], '2026-10-17');
    const queue = buildExamStudyQueue(metrics, '2026-10-17');

    // Due review card c1 should be first, followed by new cards c2, c3
    expect(queue).toEqual(['c1', 'c2', 'c3']);
  });

  it('saves, loads, and clears exam configuration via repository settings', () => {
    expect(loadFolderExamConfig('f-tax', mockFolder)).toBeNull();

    const config: FolderExamConfig = {
      folderId: 'f-tax',
      examName: 'Tax Law Final',
      targetDate: '2026-11-15',
      selectedDeckIds: ['deck-1'],
    };

    saveFolderExamConfig(config);
    const loaded = loadFolderExamConfig('f-tax', mockFolder);
    expect(loaded).toEqual(config);

    clearFolderExamConfig('f-tax');
    expect(loadFolderExamConfig('f-tax', mockFolder)).toBeNull();
  });

  it('falls back to folder.settings.examDate if setting is not saved in repo', () => {
    const folderWithLegacyExam: Folder = {
      ...mockFolder,
      settings: {
        examDate: '2026-12-25',
      },
    };

    const loaded = loadFolderExamConfig('f-tax', folderWithLegacyExam);
    expect(loaded).toEqual({
      folderId: 'f-tax',
      examName: 'Tax Law 2026 Exam',
      targetDate: '2026-12-25',
      selectedDeckIds: ['deck-1', 'deck-2'],
    });
  });
});
