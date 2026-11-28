/**
 * src/lib/fsrsMigration.ts
 *
 * Full-Site FSRS Porting and Lossless SM-2 Reversion Engine.
 *
 * Requirements (Section 2 Step 3 & Step 4):
 *   - Pre-flight list of every deck with card counts, current scheduler, and count of cards with SM-2 history.
 *   - Explicit confirmation showing total decks and cards affected.
 *   - Porting preserves existing SM-2 state in `card.sm2`.
 *   - CRITICAL: Porting does NOT rewrite due dates at port time (gentle migration).
 *   - Optional, OFF-by-default "rescheduleNow" flag with warning.
 *   - Fully reversible: restoring SM-2 restores exact stored SM-2 state without recomputation.
 */

import type { Deck, Folder, SRSCard } from '../types';
import {
  countSm2CardsPendingBridge,
  DEFAULT_DESIRED_RETENTION,
  deriveFsrsStateFromSm2Card,
  ensureSm2State,
  fsrsNextInterval,
  getDeckScheduler,
  getGlobalDesiredRetention,
  setDeckDesiredRetention,
  setDeckScheduler,
  type SchedulerType,
} from './fsrs';
import { dayStartTimestamp, toDateStr } from './date';

export interface DeckMigrationPreview {
  deckId: string;
  deckName: string;
  folderName?: string;
  totalCards: number;
  currentScheduler: SchedulerType;
  sm2HistoryCards: number;
}

export interface MigrationSummary {
  decks: DeckMigrationPreview[];
  totalDecks: number;
  totalCards: number;
  totalSm2Cards: number;
}

export function getMigrationSummary(
  decks: readonly Deck[],
  folders: readonly Folder[] = [],
): MigrationSummary {
  const folderMap = new Map<string, string>();
  for (const f of folders) {
    folderMap.set(f.id, f.name);
  }

  const previews: DeckMigrationPreview[] = decks.map((deck) => {
    const currentScheduler = getDeckScheduler(deck.id, deck.settings);
    const sm2HistoryCards = countSm2CardsPendingBridge(deck.cards);
    return {
      deckId: deck.id,
      deckName: deck.name || 'Untitled Deck',
      folderName: deck.folderId ? folderMap.get(deck.folderId) : undefined,
      totalCards: deck.cards.filter((c) => !c.hidden).length,
      currentScheduler,
      sm2HistoryCards,
    };
  });

  const totalDecks = previews.length;
  const totalCards = previews.reduce((sum, d) => sum + d.totalCards, 0);
  const totalSm2Cards = previews.reduce((sum, d) => sum + d.sm2HistoryCards, 0);

  return {
    decks: previews,
    totalDecks,
    totalCards,
    totalSm2Cards,
  };
}

export interface PortResult {
  updatedDecks: Deck[];
  affectedDecksCount: number;
  affectedCardsCount: number;
}

/**
 * Ports all decks to FSRS.
 * Preserves SM-2 state in `card.sm2` and derives initial FSRS stability and difficulty.
 * Does NOT rewrite due dates unless explicitly requested via `rescheduleNow: true`.
 */
export function portAllDecksToFsrs(
  decks: readonly Deck[],
  options?: {
    rescheduleNow?: boolean;
    desiredRetention?: number;
    now?: number;
  },
): PortResult {
  const targetRetention = options?.desiredRetention ?? getGlobalDesiredRetention();
  const now = options?.now ?? Date.now();
  let affectedCardsCount = 0;
  let affectedDecksCount = 0;

  const updatedDecks: Deck[] = decks.map((deck) => {
    affectedDecksCount++;
    const prevScheduler = getDeckScheduler(deck.id, deck.settings);
    const prevRetention = deck.settings.desiredRetention ?? DEFAULT_DESIRED_RETENTION;
    const sameFsrsConfig =
      prevScheduler === 'fsrs' && Math.abs(prevRetention - targetRetention) < 0.001;

    setDeckScheduler(deck.id, 'fsrs');
    setDeckDesiredRetention(deck.id, targetRetention);

    const updatedCards: SRSCard[] = deck.cards.map((card) => {
      // 1. Preserve isolated SM-2 state
      const sm2 = ensureSm2State(card);
      const hadExistingFsrs = Boolean(card.fsrs && card.fsrs.reps > 0);

      // 2. Initialize FSRS state if not yet set
      let fsrs = card.fsrs;
      if (!fsrs) {
        affectedCardsCount++;
        const bridged = deriveFsrsStateFromSm2Card(card);
        const stability = Math.max(0.4, bridged.stability || card.interval || 0.4);
        const difficulty = bridged.difficulty;

        fsrs = {
          stability,
          difficulty,
          state: card.state === 'review' ? 'Review' : card.state === 'learning' ? 'Learning' : 'New',
          lapses: card.lapses ?? 0,
          reps: card.reps,
          lastReview: card.lastReviewed,
          due: card.dueAt ?? (card.dueDate ? new Date(card.dueDate).getTime() : now),
          scheduledDays: card.interval,
          learningSteps: card.step,
        };
      }

      // CRITICAL: gentle migration preserves existing due date and interval unless rescheduleNow ticked
      let interval = card.interval;
      let dueDate = card.dueDate;
      if (
        options?.rescheduleNow &&
        fsrs.state === 'Review' &&
        fsrs.stability > 0 &&
        !(hadExistingFsrs && sameFsrsConfig)
      ) {
        const nextInterval = Math.max(1, fsrsNextInterval(fsrs.stability, targetRetention));
        const anchorMs =
          fsrs.lastReview ??
          card.lastReviewed ??
          (card.dueDate && card.interval > 0
            ? dayStartTimestamp(card.dueDate) - card.interval * 86_400_000
            : undefined);
        if (typeof anchorMs === 'number' && Number.isFinite(anchorMs) && anchorMs > 0) {
          const dueMs = anchorMs + nextInterval * 86_400_000;
          interval = nextInterval;
          dueDate = toDateStr(new Date(dueMs));
          fsrs = {
            ...fsrs,
            scheduledDays: nextInterval,
            due: dueMs,
          };
        }
      }

      return {
        ...card,
        fsrs,
        sm2,
        interval,
        dueDate,
      };
    });

    return {
      ...deck,
      settings: {
        ...deck.settings,
        scheduler: 'fsrs',
        desiredRetention: targetRetention,
      },
      cards: updatedCards,
      updatedAt: now,
    };
  });

  return {
    updatedDecks,
    affectedDecksCount,
    affectedCardsCount,
  };
}

export interface RevertResult {
  updatedDecks: Deck[];
  affectedDecksCount: number;
  restoredCardsCount: number;
}

/**
 * Reverts all decks to SM-2.
 * Restores exact stored SM-2 state from `card.sm2` without recomputing.
 */
export function revertAllDecksToSm2(
  decks: readonly Deck[],
  now: number = Date.now(),
): RevertResult {
  let restoredCardsCount = 0;
  let affectedDecksCount = 0;

  const updatedDecks: Deck[] = decks.map((deck) => {
    affectedDecksCount++;
    setDeckScheduler(deck.id, 'sm2');

    const updatedCards: SRSCard[] = deck.cards.map((card) => {
      if (card.sm2) {
        restoredCardsCount++;
        return {
          ...card,
          reps: card.sm2.reps,
          interval: card.sm2.interval,
          easeFactor: card.sm2.easeFactor,
          dueDate: card.sm2.dueDate,
          state: card.sm2.state,
          lapses: card.sm2.lapses,
          step: card.sm2.step,
          dueAt: card.sm2.dueAt,
          relearning: card.sm2.relearning,
          lastReviewed: card.sm2.lastReviewed,
          // card.fsrs is retained losslessly for future switches
        };
      }
      return card;
    });

    return {
      ...deck,
      settings: {
        ...deck.settings,
        scheduler: 'sm2',
      },
      cards: updatedCards,
      updatedAt: now,
    };
  });

  return {
    updatedDecks,
    affectedDecksCount,
    restoredCardsCount,
  };
}
