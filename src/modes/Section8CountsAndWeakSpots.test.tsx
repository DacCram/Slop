// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DashboardHome } from './DashboardHome';
import { Sidebar } from '../components/Sidebar';
import { StudyHistorySection } from '../components/StudyHistorySection';
import { WeakSpotsModal } from '../components/WeakSpotsModal';
import { getWeakSpotCards, getWeakSpotsNudgeSummary } from '../lib/features/weak';
import { calculateReviewForecast } from '../lib/counts';
import { srsToday } from '../lib/date';
import type { Deck, SRSCard, Folder } from '../types';
import { setRepository } from '../lib/repo';
import { createMemoryRepository } from '../lib/repo/memoryRepository';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Section 8: Counting Model, Due Wording, Weak Spots', () => {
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

  describe('Item 1: Counting Model', () => {
    it('uses ONE definition of "reviewed" (SRS grades) and labels secondary activity as "Study activity", never "reviewed"', () => {
      const today = srsToday();
      const cardWithSrsReview: SRSCard = {
        id: 'c1',
        front: 'Debit',
        back: 'Left',
        reps: 2,
        interval: 1,
        easeFactor: 2.5,
        dueDate: today,
        state: 'review',
        history: [{ t: Date.now(), r: 3, ivl: 1, ef: 2.5, s: 'review' }],
      };

      const deck: Deck = {
        id: 'deck-1',
        name: 'Test Accounting',
        cards: [cardWithSrsReview],
        settings: { newPerDay: 20, reviewsPerDay: 200 },
        daily: { date: today, newDone: 0, reviewDone: 1, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: 1000,
        updatedAt: 1000,
      };

      // statsDays has 5 total activities (e.g. from learn, games, tests), but only 1 SRS grade in card history
      act(() => {
        root.render(
          createElement(DashboardHome, {
            decks: [deck],
            folders: [],
            activeFolderId: null,
            statsDays: { [today]: 5 },
            onOpenDeck: vi.fn(),
            onOpenGlobalSRS: vi.fn(),
            onSelectFolder: vi.fn(),
            onNewFolder: vi.fn(),
            onImport: vi.fn(),
            onDeckSettings: vi.fn(),
            onAssignFolder: vi.fn(),
          })
        );
      });

      const homeCounts = container.querySelector('[data-testid="home-study-counts"]');
      expect(homeCounts).not.toBeNull();
      // Headline reviewed count must strictly be 1 (SRS grade)
      expect(homeCounts?.textContent).toContain('Reviewed today: 1 card');
      // Secondary count must use "Study activity: 5" and NEVER the word "reviewed"
      expect(homeCounts?.textContent).toContain('Study activity: 5');
      expect(homeCounts?.textContent).not.toContain('5 cards reviewed');
    });

    it('in Sidebar, selected day uses "reviewed" only for SRS grades and "Study activity" for total covered', () => {
      const today = srsToday();
      const cardWithSrsReview: SRSCard = {
        id: 'c1',
        front: 'Debit',
        back: 'Left',
        reps: 2,
        interval: 1,
        easeFactor: 2.5,
        dueDate: today,
        state: 'review',
        history: [{ t: Date.now(), r: 3, ivl: 1, ef: 2.5, s: 'review' }],
      };

      const deck: Deck = {
        id: 'deck-1',
        name: 'Test Accounting',
        cards: [cardWithSrsReview],
        settings: { newPerDay: 20, reviewsPerDay: 200 },
        daily: { date: today, newDone: 0, reviewDone: 1, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: 1000,
        updatedAt: 1000,
      };

      act(() => {
        root.render(
          createElement(Sidebar, {
            decks: [deck],
            folders: [],
            currentView: 'home',
            activeFolderId: null,
            statsDays: { [today]: 8 },
            onNavigate: vi.fn(),
            onSelectFolder: vi.fn(),
            onNewFolder: vi.fn(),
            onEditFolder: vi.fn(),
          })
        );
      });

      // Find the habit dot button for today and click it
      const habitButtons = container.querySelectorAll('button[aria-label*="reviewed"]');
      expect(habitButtons.length).toBeGreaterThan(0);
      const todayButton = habitButtons[habitButtons.length - 1] as HTMLButtonElement;
      act(() => {
        todayButton.click();
      });

      const sidebarText = container.textContent || '';
      expect(sidebarText).toContain('1 card reviewed');
      expect(sidebarText).toContain('Study activity: 8');
      expect(sidebarText).not.toContain('8 cards reviewed');
    });

    it('in History, never displays "No review logs yet" when cards have reviews outside 8-week window', () => {
      // Review was 12 weeks ago (outside 8-week window)
      const pastTimestamp = Date.now() - 12 * 7 * 24 * 60 * 60 * 1000;
      const cardWithPastReview: SRSCard = {
        id: 'c1',
        front: 'Asset',
        back: 'Economic resource',
        reps: 3,
        interval: 30,
        easeFactor: 2.5,
        dueDate: srsToday(pastTimestamp),
        state: 'review',
        history: [{ t: pastTimestamp, r: 4, ivl: 30, ef: 2.5, s: 'review' }],
      };

      const deck: Deck = {
        id: 'deck-history',
        name: 'History Test Deck',
        cards: [cardWithPastReview],
        settings: { newPerDay: 20, reviewsPerDay: 200 },
        daily: { date: srsToday(), newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: 1000,
        updatedAt: 1000,
      };

      act(() => {
        root.render(
          createElement(StudyHistorySection, {
            cards: [cardWithPastReview],
            decks: [deck],
            statsDays: {},
            now: Date.now(),
          })
        );
      });

      const text = container.textContent || '';
      // Must NOT claim "No review logs yet"
      expect(text).not.toContain('No review logs yet');
      expect(text).toContain('No reviews in past 8 weeks');

      // Click "Intervals / Pace" tab to view per-deck retention panel
      const intervalsBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.includes('Intervals')
      );
      expect(intervalsBtn).toBeDefined();
      act(() => {
        intervalsBtn?.click();
      });

      const intervalsText = container.textContent || '';
      expect(intervalsText).toContain('No reviews in past 30 days');
    });
  });

  describe('Item 2: Weak Spots Unified Definition & Counts', () => {
    it('unifies weak spots count across Home nudge, Test setup scope, and Weak Spots dialog', () => {
      // 1. SRS lapse card
      const lapseCard: SRSCard = {
        id: 'c-lapse',
        front: 'Lapse Card',
        back: 'Answer',
        reps: 2,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-15',
        lapses: 2,
        state: 'review',
      };
      // 2. Learning difficulty card (low ease)
      const lowEaseCard: SRSCard = {
        id: 'c-ease',
        front: 'Low Ease Card',
        back: 'Answer',
        reps: 3,
        interval: 2,
        easeFactor: 1.9,
        dueDate: '2026-10-15',
        lapses: 0,
        state: 'review',
      };
      // 3. Learning step card
      const learningCard: SRSCard = {
        id: 'c-learn',
        front: 'Learning Step Card',
        back: 'Answer',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: '2026-10-15',
        state: 'learning',
        step: 1,
      };
      // 4. Game miss card
      const gameMissCard: SRSCard = {
        id: 'c-game',
        front: 'Game Miss Card',
        back: 'Answer',
        reps: 2,
        interval: 2,
        easeFactor: 2.5,
        dueDate: '2026-10-15',
        state: 'review',
        gameMisses: 2,
      };
      // 5. Pristine mastered card
      const cleanCard: SRSCard = {
        id: 'c-clean',
        front: 'Clean Card',
        back: 'Answer',
        reps: 5,
        interval: 25,
        easeFactor: 2.6,
        dueDate: '2026-10-25',
        lapses: 0,
        state: 'review',
      };

      const allCards = [lapseCard, lowEaseCard, learningCard, gameMissCard, cleanCard];
      const deck: Deck = {
        id: 'deck-weak',
        name: 'Weak Spots Deck',
        cards: allCards,
        settings: { newPerDay: 20, reviewsPerDay: 200 },
        daily: { date: '2026-10-15', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: 1000,
        updatedAt: 1000,
      };

      // Test engine counts
      const weakSpotsEngineList = getWeakSpotCards(allCards);
      const homeSummary = getWeakSpotsNudgeSummary(allCards);
      expect(weakSpotsEngineList.length).toBe(4);
      expect(homeSummary.count).toBe(4);

      // Render WeakSpotsModal
      const onStudy = vi.fn();
      act(() => {
        root.render(
          createElement(WeakSpotsModal, {
            open: true,
            decks: [deck],
            onClose: vi.fn(),
            onStudyWeakSpots: onStudy,
          })
        );
      });

      const modalText = document.body.textContent || '';
      // Modal subtitle must list all three sources
      expect(modalText).toContain('Identified from SRS lapses, learning difficulty, and game misses');
      // Count in dialog must match (4 cards identified)
      expect(modalText).toContain('4 cards identified');
      expect(modalText).toContain('Study Weak Spots (4)');

      // Clicking Study Weak Spots invokes onStudyWeakSpots with the 4 cards
      const studyBtn = document.body.querySelector('[data-testid="study-weak-spots-btn"]') as HTMLButtonElement;
      expect(studyBtn).not.toBeNull();
      act(() => {
        studyBtn.click();
      });
      expect(onStudy).toHaveBeenCalledTimes(1);
      const studied = onStudy.mock.calls[0][0] as SRSCard[];
      expect(studied.length).toBe(4);
    });
  });

  describe('Item 3: Due Wording & Forecast Bar', () => {
    it('populates newCount, learningCount, and reviewCount on ForecastDay and renders 3 separate segments for today', () => {
      const today = srsToday();
      const dueReviewCard: SRSCard = {
        id: 'c-rev',
        front: 'Rev Front',
        back: 'Rev Back',
        reps: 2,
        interval: 1,
        easeFactor: 2.5,
        dueDate: today,
        state: 'review',
      };
      const learningCard: SRSCard = {
        id: 'c-learn',
        front: 'Learn Front',
        back: 'Learn Back',
        reps: 1,
        interval: 1,
        easeFactor: 2.5,
        dueDate: today,
        state: 'learning',
        dueAt: Date.now() - 1000,
      };
      const newCard: SRSCard = {
        id: 'c-new',
        front: 'New Front',
        back: 'New Back',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: today,
        state: 'new',
      };

      const folder: Folder = {
        id: 'folder-test',
        name: 'Financial Accounting Course',
        color: 'sky',
        deckIds: ['deck-forecast'],
        createdAt: new Date(1000).toISOString(),
      };

      const deck: Deck = {
        id: 'deck-forecast',
        folderId: 'folder-test',
        name: 'Forecast Test',
        cards: [dueReviewCard, learningCard, newCard],
        settings: { newPerDay: 20, reviewsPerDay: 200 },
        daily: { date: today, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
        matchScores: [],
        createdAt: 1000,
        updatedAt: 1000,
      };

      const forecast = calculateReviewForecast([deck], [folder], today, Date.now());
      const day0 = forecast.days[0];
      expect(day0.isToday).toBe(true);
      expect(day0.reviewCount).toBe(1);
      expect(day0.learningCount).toBe(1);
      expect(day0.newCount).toBe(1);
      expect(day0.count).toBe(3);

      act(() => {
        root.render(
          createElement(DashboardHome, {
            decks: [deck],
            folders: [folder],
            activeFolderId: null,
            statsDays: {},
            onOpenDeck: vi.fn(),
            onOpenGlobalSRS: vi.fn(),
            onSelectFolder: vi.fn(),
            onNewFolder: vi.fn(),
            onImport: vi.fn(),
            onDeckSettings: vi.fn(),
            onAssignFolder: vi.fn(),
          })
        );
      });

      // Today's forecast bar aria-label must show separate labelled segments
      const todayBar = container.querySelector('div[aria-label^="Today"]');
      expect(todayBar).not.toBeNull();
      const ariaLabel = todayBar?.getAttribute('aria-label') || '';
      expect(ariaLabel).toContain('1 due reviews · 1 learning · 1 new');

      // The deck badge title distinguishes daily limit vs total unseen
      const newBadge = container.querySelector('div[title*="unseen total"]');
      expect(newBadge).not.toBeNull();
      expect(newBadge?.getAttribute('title')).toContain('1 new today · 1 unseen total');
    });
  });
});
