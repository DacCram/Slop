// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCompletedStudySessions,
  recordCompletedStudySession,
  shouldFadeKeyboardHints,
  SESSIONS_COMPLETED_KEY,
  isEndlessReviewEnabled,
  setEndlessReviewEnabled,
  resolvePresetCardLimit,
  shouldShowReviewCheckpoint,
  formatReviewCheckpointBanner,
  pickEndlessPracticeCard,
  pickEndlessGlobalPracticeItem,
  REVIEW_CHECKPOINT_INTERVAL,
} from './studySessions';
import { createMemoryRepository } from './repo/memoryRepository';
import { readSetting, setRepository } from './repo';
import type { Deck, SRSCard } from '../types';

const makeCard = (id: string, dueDate: string, easeFactor = 2.5, state: SRSCard['state'] = 'review'): SRSCard => ({
  id,
  front: `Q ${id}`,
  back: `A ${id}`,
  reps: 2,
  interval: 4,
  easeFactor,
  dueDate,
  state,
});

describe('studySessions helper', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('starts with 0 completed sessions by default', () => {
    expect(getCompletedStudySessions()).toBe(0);
    expect(shouldFadeKeyboardHints(0)).toBe(false);
  });

  it('increments sessions correctly and persists via repository settings', () => {
    expect(recordCompletedStudySession()).toBe(1);
    expect(getCompletedStudySessions()).toBe(1);
    expect(shouldFadeKeyboardHints(1)).toBe(false);

    expect(recordCompletedStudySession()).toBe(2);
    expect(getCompletedStudySessions()).toBe(2);
    expect(shouldFadeKeyboardHints(2)).toBe(false);

    expect(recordCompletedStudySession()).toBe(3);
    expect(getCompletedStudySessions()).toBe(3);
    expect(shouldFadeKeyboardHints(3)).toBe(true);
    expect(readSetting(SESSIONS_COMPLETED_KEY)).toBe('3');
  });

  it('correctly reports shouldFadeKeyboardHints for >= 3 sessions', () => {
    expect(shouldFadeKeyboardHints(2)).toBe(false);
    expect(shouldFadeKeyboardHints(3)).toBe(true);
    expect(shouldFadeKeyboardHints(10)).toBe(true);
  });

  it('persists endless review setting and resolves session preset limits', () => {
    // Endless is the default until a fixed-size session is explicitly chosen
    expect(isEndlessReviewEnabled()).toBe(true);
    setEndlessReviewEnabled(true);
    expect(isEndlessReviewEnabled()).toBe(true);
    setEndlessReviewEnabled(false);
    expect(isEndlessReviewEnabled()).toBe(false);

    expect(resolvePresetCardLimit('10', 50)).toBe(10);
    expect(resolvePresetCardLimit('20', 50)).toBe(20);
    expect(resolvePresetCardLimit('all', 50)).toBe(50);
    expect(resolvePresetCardLimit('5m', 50)).toBe(15);
    expect(resolvePresetCardLimit('15m', 50)).toBe(45);
    expect(resolvePresetCardLimit('endless', 50)).toBeUndefined();
    expect(resolvePresetCardLimit('custom', 50, 33)).toBe(33);
  });

  it('triggers checkpoint banner every N cards and formats accuracy summary without em dashes', () => {
    expect(REVIEW_CHECKPOINT_INTERVAL).toBe(20);
    expect(shouldShowReviewCheckpoint(0, 0, 20)).toBe(false);
    expect(shouldShowReviewCheckpoint(19, 0, 20)).toBe(false);
    expect(shouldShowReviewCheckpoint(20, 0, 20)).toBe(true);
    expect(shouldShowReviewCheckpoint(20, 20, 20)).toBe(false);
    expect(shouldShowReviewCheckpoint(40, 20, 20)).toBe(true);

    const text = formatReviewCheckpointBanner(20, { 1: 2, 2: 0, 3: 14, 4: 4 });
    expect(text).toBe('20 reviewed · 90% accuracy · pause and resume anytime');
    expect(text).not.toContain('\u2014');
  });

  it('picks practice-ahead cards in endless mode when due/new queues are exhausted', () => {
    const cards = [
      makeCard('c1', '2099-01-05', 2.5, 'review'),
      makeCard('c2', '2099-01-02', 2.1, 'review'),
      makeCard('c3', '2099-01-02', 1.8, 'review'),
    ];
    const picked = pickEndlessPracticeCard(cards, 'c3');
    expect(picked?.id).toBe('c2');

    const pickedWithoutAvoid = pickEndlessPracticeCard(cards);
    expect(pickedWithoutAvoid?.id).toBe('c3');

    const deck: Deck = {
      id: 'd1',
      name: 'Deck 1',
      createdAt: 1,
      updatedAt: 1,
      settings: { newPerDay: 20, reviewsPerDay: 50 },
      daily: { date: '2026-10-10', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards,
    };
    const globalPicked = pickEndlessGlobalPracticeItem([deck], 'c3');
    expect(globalPicked?.card.id).toBe('c2');
    expect(globalPicked?.deck.id).toBe('d1');
  });
});
