import { describe, it, expect, beforeEach } from 'vitest';
import { setRepository, readSetting } from '../repo';
import { createMemoryRepository } from '../repo/memoryRepository';
import type { Deck, Folder, SRSCard } from '../../types';
import { addDays, srsToday } from '../date';
import { getDeckCounts, getFolderCounts, getQueueCounts, findNextQueueItem } from '../counts';
import {
  VACATION_UNTIL_SETTING_KEY,
  readVacationUntil,
  writeVacationUntil,
  pauseNewCardsForDays,
  resumeNewCards,
  isVacationActive,
  getVacationStatus,
  computeBurnDownProjection,
  calculateCatchUpPlan,
} from './vacationBacklog';

const NOW = new Date(2026, 9, 24, 12, 0, 0).getTime();
const TODAY = srsToday(NOW);

function makeCard(over: Partial<SRSCard> = {}): SRSCard {
  return {
    id: Math.random().toString(36).slice(2),
    front: 'Q',
    back: 'A',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: TODAY,
    state: 'new',
    ...over,
  };
}

describe('vacationBacklog feature module & counts.ts enforcement (Item 9)', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
  });

  it('pauses new cards for N days via writeSetting("recall.vacation.until", YYYY-MM-DD) and resumes cleanly', () => {
    expect(readVacationUntil()).toBeNull();
    expect(isVacationActive(TODAY)).toBe(false);

    const until = pauseNewCardsForDays(7, TODAY);
    expect(until).toBe(addDays(TODAY, 7));
    expect(readSetting(VACATION_UNTIL_SETTING_KEY)).toBe(addDays(TODAY, 7));
    expect(isVacationActive(TODAY)).toBe(true);
    expect(isVacationActive(addDays(TODAY, 7))).toBe(true);
    expect(isVacationActive(addDays(TODAY, 8))).toBe(false);

    const status = getVacationStatus(TODAY);
    expect(status.active).toBe(true);
    expect(status.daysRemaining).toBe(7);

    resumeNewCards();
    expect(readVacationUntil()).toBeNull();
    expect(isVacationActive(TODAY)).toBe(false);

    writeVacationUntil('2026-10-30');
    expect(readVacationUntil()).toBe('2026-10-30');
  });

  it('enforces newAvailable = 0 in getQueueCounts, getDeckCounts, getFolderCounts, and findNextQueueItem while vacation is active without altering card data', () => {
    const folder: Folder = {
      id: 'f-1',
      name: 'AC116',
      deckIds: ['d-1'],
      createdAt: TODAY,
      settings: { newPerDay: 20 },
    };
    const newCard = makeCard({ id: 'c-new', state: 'new' });
    const revCard = makeCard({ id: 'c-rev', state: 'review', reps: 2, interval: 4, dueDate: TODAY });
    const deck: Deck = {
      id: 'd-1',
      name: 'Chapter 1',
      folderId: 'f-1',
      createdAt: NOW,
      updatedAt: NOW,
      settings: { newPerDay: 20, reviewsPerDay: 100 },
      daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      matchScores: [],
      cards: [newCard, revCard],
    };

    // Before vacation: 1 new + 1 review = 2 due
    const before = getQueueCounts([deck], [folder], NOW);
    expect(before.new).toBe(1);
    expect(before.review).toBe(1);
    expect(before.totalDue).toBe(2);

    // Activate vacation for 3 days
    pauseNewCardsForDays(3, TODAY);

    const duringQueue = getQueueCounts([deck], [folder], NOW);
    expect(duringQueue.new).toBe(0);
    expect(duringQueue.newTotal).toBe(1); // Card data untouched
    expect(duringQueue.review).toBe(1);
    expect(duringQueue.totalDue).toBe(1);

    const duringFolder = getFolderCounts(folder, [deck], NOW);
    expect(duringFolder.new).toBe(0);

    const duringDeck = getDeckCounts(deck, { folder, allDecksInFolder: [deck], now: NOW });
    expect(duringDeck.new).toBe(0);

    // findNextQueueItem serves due review card, but returns null when only new cards remain
    const firstNext = findNextQueueItem([deck], [folder], NOW);
    expect(firstNext?.card.id).toBe('c-rev');

    const deckOnlyNew: Deck = { ...deck, cards: [newCard] };
    expect(findNextQueueItem([deckOnlyNew], [folder], NOW)).toBeNull();
    expect(findNextQueueItem([deckOnlyNew], [folder], NOW, undefined, 'new')).toBeNull();

    // After vacation expires (+4 days), new cards are available again automatically
    const afterExpiryNow = NOW + 4 * 86_400_000;
    const afterQueue = getQueueCounts([deckOnlyNew], [folder], afterExpiryNow);
    expect(afterQueue.new).toBe(1);
  });

  it('computes shared burn-down projection and day-by-day catch-up plan spreading backlog over N days', () => {
    const burn = computeBurnDownProjection({
      currentDueCount: 90,
      effectiveBurnPace: 30,
      todayKey: TODAY,
      dayOffsets: [1, 2, 3, 7],
    });
    expect(burn.daysToZero).toBe(3);
    expect(burn.zeroDate).toBe(addDays(TODAY, 3));
    expect(burn.projectedByOffset[1]).toBe(60);
    expect(burn.projectedByOffset[2]).toBe(30);
    expect(burn.projectedByOffset[3]).toBe(0);

    const plan = calculateCatchUpPlan({
      dueBacklog: 50,
      spreadDays: 4,
      today: TODAY,
      scheduledByDate: {
        [addDays(TODAY, 1)]: 5,
      },
    });
    expect(plan.dueBacklog).toBe(50);
    expect(plan.spreadDays).toBe(4);
    expect(plan.dailyCatchUpQuota).toBe(13); // ceil(50 / 4) = 13
    expect(plan.days).toHaveLength(4);
    // Quotas across 4 days: 13, 13, 13, 11 (sums to 50)
    const sumQuotas = plan.days.reduce((s, d) => s + d.backlogQuota, 0);
    expect(sumQuotas).toBe(50);
    expect(plan.days[0].backlogQuota).toBe(13);
    expect(plan.days[0].projectedRemainingAfterDay).toBe(37);
    expect(plan.days[1].scheduledReviews).toBe(5);
    expect(plan.days[1].totalTargetForDay).toBe(18);
    expect(plan.days[3].backlogQuota).toBe(11);
    expect(plan.days[3].projectedRemainingAfterDay).toBe(0);
  });
});
