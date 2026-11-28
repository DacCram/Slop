import type { AppData, DailyCounters, Deck, Folder, ReviewLogEntry, SRSCard } from '../../types';
import { toDateStr, srsToday } from '../date';
import type { Repository } from '../repo/types';
import {
  createHLC,
  formatHLC,
  tickHLC,
} from '../sync-core/hlc';
import {
  applyChangeset,
  computeChangeset,
} from '../sync-core/merge';
import {
  isSchedulingCorrupt,
  projectCardScheduling,
  rebuildCardScheduling,
} from '../sync-core/replay';
import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
  SyncState,
} from '../sync-core/types';
import { uid } from '../util';
import { getApiEndpoint } from './endpoint';
import { getTombstonedDemoDeckIds, repairFoldersAndDemoDeck } from '../repair';

export type SyncStatusState = 'synced' | 'syncing' | 'offline' | 'error' | 'reconnect-needed';

export interface SyncStatusInfo {
  state: SyncStatusState;
  lastSyncedAt: number | null;
  pendingCount: number;
  errorMessage?: string;
  reconnectReason?: string;
}

export interface SyncAdapterOptions {
  repository: Repository;
  endpoint?: string;
  authToken?: string | null;
  deviceId?: string;
  now?: () => number;
  fetchFn?: typeof fetch;
  retryBaseMs?: number;
  retryMaxMs?: number;
  debounceMs?: number;
  minSyncIntervalMs?: number;
  maxDebounceWaitMs?: number;
  enableLeaderElection?: boolean;
}

export type BeforeRiskyHook = () => Promise<void> | void;
export type AfterSyncHook = (result: {
  success: boolean;
  appliedCounts?: Record<string, number>;
}) => Promise<void> | void;

/**
 * Returns true if the local deck list contains only the untouched default Demo Deck
 * with zero review progress across all cards. Used to prevent pushing a fresh browser's
 * virgin Demo Deck to D1 on initial cloud sync and to replace it cleanly when remote decks arrive.
 */
export function isVirginDefaultDeckList(decks: Deck[]): boolean {
  if (!Array.isArray(decks) || decks.length !== 1) return false;
  const deck = decks[0];
  if (
    deck.source !== 'gemini-notebook-accounting-demo.csv' &&
    deck.name !== 'Financial Accounting Fundamentals'
  ) {
    return false;
  }
  return (deck.cards ?? []).every(
    (c) => (c.reps ?? 0) === 0 && (c.fsrs?.reps ?? 0) === 0 && (c.history?.length ?? 0) === 0,
  );
}

/**
 * Converts local AppData to a pure SyncState representation.
 * Preserves existing HLC clocks and detects changes/tombstones against previous state.
 */
export function appDataToSyncState(
  data: AppData,
  prevState: SyncState | null,
  nodeId: string,
  wallTime: number = Date.now(),
): SyncState {
  let clock = prevState ? tickHLC(prevState.clock, wallTime) : createHLC(nodeId, wallTime, 0);

  const folders = new Map<string, SyncFolderRecord>(prevState?.folders);
  const decks = new Map<string, SyncDeckRecord>(prevState?.decks);
  const cards = new Map<string, SyncCardRecord>(prevState?.cards);
  const reviewLogs = new Map<string, SyncReviewLogRecord>(prevState?.reviewLogs);

  // 1. Ingest Folders
  const liveFolderIds = new Set<string>();
  for (const f of data.folders ?? []) {
    liveFolderIds.add(f.id);
    const existing = folders.get(f.id);
    if (!existing) {
      clock = tickHLC(clock, wallTime);
      const hlc = formatHLC(clock);
      folders.set(f.id, {
        id: f.id,
        name: f.name,
        nameUpdatedAt: hlc,
        description: f.description,
        color: f.color,
        settings: f.settings
          ? {
              newPerDay: f.settings.newPerDay,
              newPerDayUpdatedAt: hlc,
              examDate: f.settings.examDate,
              examDateUpdatedAt: hlc,
              ...(f.settings.deckOrder !== undefined
                ? { deckOrder: f.settings.deckOrder, deckOrderUpdatedAt: hlc }
                : {}),
            }
          : undefined,
        updatedAt: hlc,
        deleted: false,
      });
    } else {
      let changed = false;
      let nameHlc = existing.nameUpdatedAt;
      if (existing.name !== f.name || existing.description !== f.description || existing.color !== f.color) {
        clock = tickHLC(clock, wallTime);
        nameHlc = formatHLC(clock);
        changed = true;
      }
      let settingsHlc = existing.settings?.newPerDayUpdatedAt;
      let examDateHlc = existing.settings?.examDateUpdatedAt;
      let deckOrderHlc = existing.settings?.deckOrderUpdatedAt;
      if (f.settings?.newPerDay !== existing.settings?.newPerDay) {
        clock = tickHLC(clock, wallTime);
        settingsHlc = formatHLC(clock);
        changed = true;
      }
      if (f.settings?.examDate !== existing.settings?.examDate) {
        clock = tickHLC(clock, wallTime);
        examDateHlc = formatHLC(clock);
        changed = true;
      }
      if (JSON.stringify(f.settings?.deckOrder) !== JSON.stringify(existing.settings?.deckOrder)) {
        clock = tickHLC(clock, wallTime);
        deckOrderHlc = formatHLC(clock);
        changed = true;
      }
      if (existing.deleted) {
        clock = tickHLC(clock, wallTime);
        changed = true;
      }
      if (changed) {
        const updateHlc = formatHLC(clock);
        folders.set(f.id, {
          ...existing,
          name: f.name,
          nameUpdatedAt: nameHlc,
          description: f.description,
          color: f.color,
          settings: f.settings
            ? {
                newPerDay: f.settings.newPerDay,
                newPerDayUpdatedAt: settingsHlc ?? updateHlc,
                examDate: f.settings.examDate,
                examDateUpdatedAt: examDateHlc ?? updateHlc,
                ...(f.settings.deckOrder !== undefined
                  ? {
                      deckOrder: f.settings.deckOrder,
                      deckOrderUpdatedAt: deckOrderHlc ?? updateHlc,
                    }
                  : {}),
              }
            : undefined,
          updatedAt: updateHlc,
          deleted: false,
          deletedAt: undefined,
        });
      }
    }
  }

  // Tombstone deleted folders
  if (prevState) {
    for (const [id, f] of folders.entries()) {
      if (!liveFolderIds.has(id) && !f.deleted) {
        clock = tickHLC(clock, wallTime);
        const delHlc = formatHLC(clock);
        folders.set(id, {
          ...f,
          deleted: true,
          deletedAt: delHlc,
          updatedAt: delHlc,
        });
      }
    }
  }

  // 2. Ingest Decks
  const tombstonedIds = new Set(getTombstonedDemoDeckIds());
  const liveDeckIds = new Set<string>();
  for (const d of data.decks) {
    if (tombstonedIds.has(d.id)) continue;
    liveDeckIds.add(d.id);
    const existing = decks.get(d.id);
    if (!existing) {
      clock = tickHLC(clock, wallTime);
      const hlc = formatHLC(clock);
      decks.set(d.id, {
        id: d.id,
        name: d.name,
        nameUpdatedAt: hlc,
        folderId: d.folderId,
        folderIdUpdatedAt: hlc,
        description: d.description,
        settings: {
          newPerDay: d.settings?.newPerDay ?? 20,
          newPerDayUpdatedAt: hlc,
          reviewsPerDay: d.settings?.reviewsPerDay ?? 50,
          reviewsPerDayUpdatedAt: hlc,
          scheduler: d.settings?.scheduler,
          schedulerUpdatedAt: hlc,
          desiredRetention: d.settings?.desiredRetention,
          desiredRetentionUpdatedAt: hlc,
          overrideGlobal: d.settings?.overrideGlobal,
          overrideGlobalUpdatedAt: hlc,
        },
        matchScores: d.matchScores,
        updatedAt: hlc,
        deleted: false,
      });
    } else {
      let changed = false;
      let nameHlc = existing.nameUpdatedAt;
      if (existing.name !== d.name || (existing.description ?? undefined) !== (d.description ?? undefined)) {
        clock = tickHLC(clock, wallTime);
        nameHlc = formatHLC(clock);
        changed = true;
      }
      let folderHlc = existing.folderIdUpdatedAt;
      if ((existing.folderId ?? undefined) !== (d.folderId ?? undefined)) {
        clock = tickHLC(clock, wallTime);
        folderHlc = formatHLC(clock);
        changed = true;
      }
      let settings = existing.settings;
      if (
        (d.settings?.newPerDay !== undefined && d.settings.newPerDay !== existing.settings.newPerDay) ||
        (d.settings?.reviewsPerDay !== undefined && d.settings.reviewsPerDay !== existing.settings.reviewsPerDay)
      ) {
        clock = tickHLC(clock, wallTime);
        const sHlc = formatHLC(clock);
        settings = {
          ...settings,
          newPerDay: d.settings?.newPerDay ?? existing.settings.newPerDay,
          newPerDayUpdatedAt: sHlc,
          reviewsPerDay: d.settings?.reviewsPerDay ?? existing.settings.reviewsPerDay,
          reviewsPerDayUpdatedAt: sHlc,
        };
        changed = true;
      }
      if (d.settings?.scheduler !== undefined && d.settings.scheduler !== existing.settings?.scheduler) {
        clock = tickHLC(clock, wallTime);
        const schedHlc = formatHLC(clock);
        settings = {
          ...settings,
          scheduler: d.settings?.scheduler,
          schedulerUpdatedAt: schedHlc,
        };
        changed = true;
      }
      if (d.settings?.desiredRetention !== undefined && d.settings.desiredRetention !== existing.settings?.desiredRetention) {
        clock = tickHLC(clock, wallTime);
        const retHlc = formatHLC(clock);
        settings = {
          ...settings,
          desiredRetention: d.settings?.desiredRetention,
          desiredRetentionUpdatedAt: retHlc,
        };
        changed = true;
      }
      if (d.settings?.overrideGlobal !== undefined && d.settings.overrideGlobal !== existing.settings?.overrideGlobal) {
        clock = tickHLC(clock, wallTime);
        const overHlc = formatHLC(clock);
        settings = {
          ...settings,
          overrideGlobal: d.settings?.overrideGlobal,
          overrideGlobalUpdatedAt: overHlc,
        };
        changed = true;
      }
      const existingScores = existing.matchScores ?? [];
      const dScores = d.matchScores ?? [];
      if (JSON.stringify(dScores) !== JSON.stringify(existingScores)) {
        clock = tickHLC(clock, wallTime);
        changed = true;
      }
      if (existing.deleted) {
        clock = tickHLC(clock, wallTime);
        changed = true;
      }
      if (changed) {
        const updateHlc = formatHLC(clock);
        decks.set(d.id, {
          ...existing,
          name: d.name,
          nameUpdatedAt: nameHlc,
          folderId: d.folderId,
          folderIdUpdatedAt: folderHlc,
          description: d.description,
          settings,
          matchScores: d.matchScores ?? existing.matchScores,
          updatedAt: updateHlc,
          deleted: false,
          deletedAt: undefined,
        });
      }
    }

    // 3. Ingest Cards in this Deck
    const liveCardIds = new Set<string>();
    for (const c of d.cards) {
      liveCardIds.add(c.id);
      const existing = cards.get(c.id);

      // Ingest reviews from card history (idempotent, index-independent)
      const cardLogs: SyncReviewLogRecord[] = [];
      if (c.history) {
        c.history.forEach((rev) => {
          const logId = `${c.id}-${rev.t}`;
          const alreadyLogged =
            reviewLogs.has(logId) ||
            Array.from(reviewLogs.values()).some(
              (l) => l.cardId === c.id && l.reviewedAt === rev.t,
            );
          if (!alreadyLogged) {
            clock = tickHLC(clock, wallTime);
            const logHlc = formatHLC(clock);
            reviewLogs.set(logId, {
              id: logId,
              cardId: c.id,
              reviewedAt: rev.t,
              rating: rev.r,
              interval: rev.ivl,
              easeFactor: rev.ef,
              stateBefore: rev.s as any,
              hlc: logHlc,
              stability: rev.stability,
              difficulty: rev.difficulty,
              scheduledDays: rev.scheduledDays,
              scheduler: rev.scheduler,
            });
          }
        });
      }
      const cardResetAt = c.resetAt ?? existing?.resetAt ?? 0;
      for (const l of reviewLogs.values()) {
        if (l.cardId === c.id && l.reviewedAt > cardResetAt) cardLogs.push(l);
      }

      if (!existing) {
        clock = tickHLC(clock, wallTime);
        const hlc = formatHLC(clock);
        let initialCard: SyncCardRecord = {
          id: c.id,
          deckId: d.id,
          front: c.front,
          back: c.back,
          tags: c.tags ?? [],
          imageUrl: c.imageUrl,
          answerImageUrl: c.answerImageUrl,
          questionImageUrl: c.questionImageUrl,
          contentUpdatedAt: hlc,
          starred: c.starred ?? false,
          hidden: c.hidden ?? false,
          flagsUpdatedAt: hlc,
          testMisses: c.testMisses,
          gameMisses: c.gameMisses,
          reps: c.reps,
          interval: c.interval,
          easeFactor: c.easeFactor,
          dueDate: c.dueDate,
          state: c.state,
          step: c.step,
          dueAt: c.dueAt,
          relearning: c.relearning,
          lapses: c.lapses ?? 0,
          lastReviewed: c.lastReviewed,
          resetAt: c.resetAt,
          updatedAt: hlc,
          deleted: false,
          fsrs: c.fsrs,
          sm2: c.sm2,
        };
        if (cardLogs.length > 0) {
          if (isSchedulingCorrupt(initialCard, cardLogs.length)) {
            initialCard = rebuildCardScheduling(initialCard, cardLogs);
          } else {
            initialCard = projectCardScheduling(initialCard, cardLogs);
          }
        }
        cards.set(c.id, initialCard);
      } else {
        // Self-heal if existing state has corrupted scheduling from an earlier sync loop
        let baseExisting = existing;
        let healedScheduling = false;
        if (cardLogs.length > 0 && isSchedulingCorrupt(existing, cardLogs.length)) {
          baseExisting = rebuildCardScheduling(existing, cardLogs);
          healedScheduling = true;
        }

        const effectiveCard =
          cardLogs.length > 0 &&
          isSchedulingCorrupt(
            {
              ...baseExisting,
              reps: c.reps,
              interval: c.interval,
              easeFactor: c.easeFactor,
            },
            cardLogs.length,
          )
            ? {
                ...c,
                reps: baseExisting.reps,
                interval: baseExisting.interval,
                easeFactor: baseExisting.easeFactor,
                dueDate: baseExisting.dueDate,
                state: baseExisting.state,
                step: baseExisting.step,
                dueAt: baseExisting.dueAt,
                relearning: baseExisting.relearning,
                lapses: baseExisting.lapses,
                lastReviewed: baseExisting.lastReviewed,
              }
            : c;

        let contentChanged = false;
        let flagsChanged = false;
        let schedulingChanged = healedScheduling;

        if (
          baseExisting.front !== effectiveCard.front ||
          baseExisting.back !== effectiveCard.back ||
          baseExisting.deckId !== d.id ||
          baseExisting.imageUrl !== effectiveCard.imageUrl ||
          baseExisting.answerImageUrl !== effectiveCard.answerImageUrl ||
          baseExisting.questionImageUrl !== effectiveCard.questionImageUrl ||
          JSON.stringify(baseExisting.tags) !== JSON.stringify(effectiveCard.tags ?? [])
        ) {
          contentChanged = true;
        }

        if (
          baseExisting.starred !== (effectiveCard.starred ?? false) ||
          baseExisting.hidden !== (effectiveCard.hidden ?? false)
        ) {
          flagsChanged = true;
        }

        if (
          baseExisting.reps !== effectiveCard.reps ||
          baseExisting.interval !== effectiveCard.interval ||
          baseExisting.easeFactor !== effectiveCard.easeFactor ||
          baseExisting.dueDate !== effectiveCard.dueDate ||
          baseExisting.state !== effectiveCard.state ||
          (effectiveCard.resetAt ?? 0) !== (baseExisting.resetAt ?? 0) ||
          (effectiveCard.testMisses !== undefined &&
            effectiveCard.testMisses !== baseExisting.testMisses) ||
          (effectiveCard.gameMisses !== undefined &&
            effectiveCard.gameMisses !== baseExisting.gameMisses)
        ) {
          schedulingChanged = true;
        }

        const fsrsChanged = JSON.stringify(baseExisting.fsrs) !== JSON.stringify(effectiveCard.fsrs);
        const sm2Changed = JSON.stringify(baseExisting.sm2) !== JSON.stringify(effectiveCard.sm2);

        if (contentChanged || flagsChanged || schedulingChanged || fsrsChanged || sm2Changed || baseExisting.deleted) {
          clock = tickHLC(clock, wallTime);
          const updateHlc = formatHLC(clock);
          const nextResetAt = effectiveCard.resetAt ?? baseExisting.resetAt;
          const isFreshReset = nextResetAt !== undefined && effectiveCard.lastReviewed === undefined;
          let updatedCard: SyncCardRecord = {
            ...baseExisting,
            deckId: d.id,
            front: effectiveCard.front,
            back: effectiveCard.back,
            tags: effectiveCard.tags ?? [],
            imageUrl: effectiveCard.imageUrl,
            answerImageUrl: effectiveCard.answerImageUrl,
            questionImageUrl: effectiveCard.questionImageUrl,
            contentUpdatedAt: contentChanged ? updateHlc : baseExisting.contentUpdatedAt,
            starred: effectiveCard.starred ?? false,
            hidden: effectiveCard.hidden ?? false,
            flagsUpdatedAt: flagsChanged ? updateHlc : baseExisting.flagsUpdatedAt,
            testMisses: effectiveCard.testMisses ?? baseExisting.testMisses,
            gameMisses: effectiveCard.gameMisses ?? baseExisting.gameMisses,
            reps: effectiveCard.reps,
            interval: effectiveCard.interval,
            easeFactor: effectiveCard.easeFactor,
            dueDate: effectiveCard.dueDate,
            state: effectiveCard.state,
            step: effectiveCard.step,
            dueAt: effectiveCard.dueAt,
            relearning: effectiveCard.relearning,
            lapses: effectiveCard.lapses ?? 0,
            lastReviewed: effectiveCard.lastReviewed,
            resetAt: nextResetAt,
            lastReplayedReviewId: isFreshReset ? undefined : baseExisting.lastReplayedReviewId,
            updatedAt: updateHlc,
            deleted: false,
            deletedAt: undefined,
            fsrs: isFreshReset ? undefined : (effectiveCard.fsrs ?? baseExisting.fsrs),
            sm2: isFreshReset ? undefined : (effectiveCard.sm2 ?? baseExisting.sm2),
          };
          if (cardLogs.length > 0) {
            updatedCard = projectCardScheduling(updatedCard, cardLogs);
          }
          cards.set(c.id, updatedCard);
        }
      }
    }

    // Tombstone deleted cards in this deck
    if (prevState) {
      for (const [id, c] of cards.entries()) {
        if (c.deckId === d.id && !liveCardIds.has(id) && !c.deleted) {
          clock = tickHLC(clock, wallTime);
          const delHlc = formatHLC(clock);
          cards.set(id, {
            ...c,
            deleted: true,
            deletedAt: delHlc,
            updatedAt: delHlc,
          });
        }
      }
    }
  }

  // Tombstone deleted decks and their cards
  if (prevState) {
    for (const [id, d] of decks.entries()) {
      if ((!liveDeckIds.has(id) || tombstonedIds.has(id)) && !d.deleted) {
        clock = tickHLC(clock, wallTime);
        const delHlc = formatHLC(clock);
        decks.set(id, {
          ...d,
          deleted: true,
          deletedAt: delHlc,
          updatedAt: delHlc,
        });
        // Soft-delete cards in deleted deck
        for (const [cid, c] of cards.entries()) {
          if (c.deckId === id && !c.deleted) {
            cards.set(cid, {
              ...c,
              deleted: true,
              deletedAt: delHlc,
              updatedAt: delHlc,
            });
          }
        }
      }
    }
  }

  return {
    nodeId,
    clock,
    cursor: { hlc: formatHLC(clock), wallTime },
    folders,
    decks,
    cards,
    reviewLogs,
  };
}

/**
 * Converts a merged SyncState back into clean, coherent AppData.
 */
export function syncStateToAppData(
  state: SyncState,
  prevData?: AppData,
  remoteStats?: Record<string, number>,
): AppData {
  // Collect active cards grouped by deckId
  const cardsByDeck = new Map<string, SRSCard[]>();
  for (const c of state.cards.values()) {
    if (!c.deleted) {
      const resetAt = c.resetAt ?? 0;
      const rawLogs = Array.from(state.reviewLogs.values())
        .filter((l) => l.cardId === c.id && l.reviewedAt > resetAt)
        .sort((a, b) => a.reviewedAt - b.reviewedAt);

      const seenReviewTimes = new Set<number>();
      const cardLogs = rawLogs.filter((l) => {
        if (seenReviewTimes.has(l.reviewedAt)) return false;
        seenReviewTimes.add(l.reviewedAt);
        return true;
      });

      const history: ReviewLogEntry[] = cardLogs.map((l) => ({
        t: l.reviewedAt,
        r: l.rating,
        ivl: l.interval,
        ef: l.easeFactor,
        s: l.stateBefore,
        stability: l.stability,
        difficulty: l.difficulty,
        scheduledDays: l.scheduledDays,
        scheduler: l.scheduler,
      }));

      const projected =
        cardLogs.length > 0
          ? isSchedulingCorrupt(c, cardLogs.length)
            ? rebuildCardScheduling(c, cardLogs)
            : projectCardScheduling(c, cardLogs)
          : c;

      let cardDueDate = projected.dueDate;
      let cardDueAt = projected.dueAt;
      if (projected.fsrs?.due) {
        const fsrsDate = toDateStr(new Date(projected.fsrs.due));
        if (projected.state === 'review') {
          cardDueDate = fsrsDate;
        } else if (projected.state === 'learning') {
          cardDueAt = projected.fsrs.due;
          cardDueDate = fsrsDate;
        }
      }

      const card: SRSCard = {
        id: projected.id,
        front: projected.front,
        back: projected.back,
        tags: projected.tags,
        imageUrl: projected.imageUrl,
        answerImageUrl: projected.answerImageUrl,
        questionImageUrl: projected.questionImageUrl,
        testMisses: projected.testMisses,
        gameMisses: projected.gameMisses,
        starred: projected.starred,
        hidden: projected.hidden,
        reps: projected.reps,
        interval: projected.interval,
        easeFactor: projected.easeFactor,
        dueDate: cardDueDate,
        state: projected.state,
        step: projected.step,
        dueAt: cardDueAt,
        relearning: projected.relearning,
        lapses: projected.lapses,
        lastReviewed: projected.lastReviewed,
        resetAt: projected.resetAt,
        history: history.length > 0 ? history : undefined,
        fsrs: projected.fsrs,
        sm2: projected.sm2,
      };

      const existingCards = cardsByDeck.get(c.deckId) ?? [];
      existingCards.push(card);
      cardsByDeck.set(c.deckId, existingCards);
    }
  }

  const todayStr = srsToday(Date.now());

  // Collect active decks
  const decks: Deck[] = [];
  for (const d of state.decks.values()) {
    if (!d.deleted) {
      const prevDeck = prevData?.decks.find((x) => x.id === d.id);
      const deckCards = cardsByDeck.get(d.id) ?? [];
      const cardIdsInDeck = new Set(deckCards.map((c) => c.id));

      // Reconcile today's daily counters using authoritative synced review logs
      let todayNewDone = 0;
      let todayReviewDone = 0;
      for (const log of state.reviewLogs.values()) {
        if (cardIdsInDeck.has(log.cardId) && srsToday(log.reviewedAt) === todayStr) {
          if (log.stateBefore === 'new') todayNewDone++;
          else if (log.stateBefore === 'review') todayReviewDone++;
        }
      }

      const prevDaily = prevDeck?.daily?.date === todayStr ? prevDeck.daily : null;
      const daily: DailyCounters = {
        date: todayStr,
        newDone: Math.max(prevDaily?.newDone ?? 0, todayNewDone),
        reviewDone: Math.max(prevDaily?.reviewDone ?? 0, todayReviewDone),
        newBonus: prevDaily?.newBonus ?? 0,
        reviewBonus: prevDaily?.reviewBonus ?? 0,
      };

      decks.push({
        id: d.id,
        folderId: d.folderId,
        name: d.name,
        description: d.description,
        createdAt: prevDeck?.createdAt ?? Date.now(),
        updatedAt: prevDeck?.updatedAt ?? Date.now(),
        settings: {
          newPerDay: d.settings?.newPerDay ?? prevDeck?.settings?.newPerDay ?? 20,
          reviewsPerDay: d.settings?.reviewsPerDay ?? prevDeck?.settings?.reviewsPerDay ?? 50,
          scheduler: d.settings?.scheduler ?? prevDeck?.settings?.scheduler,
          desiredRetention: d.settings?.desiredRetention ?? prevDeck?.settings?.desiredRetention,
          overrideGlobal: d.settings?.overrideGlobal ?? prevDeck?.settings?.overrideGlobal,
        },
        daily,
        matchScores: d.matchScores ?? prevDeck?.matchScores ?? [],
        cards: deckCards,
      });
    }
  }

  // Collect active folders with derived deckIds
  const folders: Folder[] = [];
  for (const f of state.folders.values()) {
    if (!f.deleted) {
      const folderDeckIds = decks.filter((d) => d.folderId === f.id).map((d) => d.id);
      const prevFolder = prevData?.folders?.find((x) => x.id === f.id);
      folders.push({
        id: f.id,
        name: f.name,
        description: f.description,
        color: f.color,
        deckIds: folderDeckIds,
        settings:
          f.settings?.newPerDay !== undefined ||
          f.settings?.examDate !== undefined ||
          f.settings?.deckOrder !== undefined
            ? {
                newPerDay: f.settings?.newPerDay,
                examDate: f.settings?.examDate,
                ...(f.settings?.deckOrder !== undefined ? { deckOrder: f.settings.deckOrder } : {}),
              }
            : undefined,
        createdAt: prevFolder?.createdAt ?? new Date().toISOString(),
      });
    }
  }

  // Reconcile stats.days across all synced review logs, remote stats, and local study sessions
  const reviewCountsByDay: Record<string, number> = {};
  for (const log of state.reviewLogs.values()) {
    const day = srsToday(log.reviewedAt);
    reviewCountsByDay[day] = (reviewCountsByDay[day] || 0) + 1;
  }

  const mergedStatsDays: Record<string, number> = { ...(prevData?.stats?.days ?? {}) };
  for (const [day, count] of Object.entries(reviewCountsByDay)) {
    mergedStatsDays[day] = Math.max(mergedStatsDays[day] || 0, count);
  }
  if (remoteStats && typeof remoteStats === 'object') {
    for (const [day, count] of Object.entries(remoteStats)) {
      if (typeof count === 'number') {
        mergedStatsDays[day] = Math.max(mergedStatsDays[day] || 0, count);
      }
    }
  }

  const rawAppData: AppData = {
    version: 1,
    folders,
    decks,
    stats: { days: mergedStatsDays },
  };
  return repairFoldersAndDemoDeck(rawAppData).data;
}

export const SETTING_SYNC_CURSOR = 'recall.sync.cursor';
export const SETTING_SYNC_STATE = 'recall.sync.state';
export const SETTING_LAST_SYNCED_SETTINGS = 'recall.sync.last_settings';
export const LEADER_LOCK_TTL_MS = 15_000;
export const LEADER_HEARTBEAT_MS = 5_000;

interface LeaderLockRecord {
  tabId: string;
  expiresAt: number;
}

type SyncBroadcastMessage =
  | { type: 'dirty'; tabId: string }
  | { type: 'sync-request'; tabId: string }
  | { type: 'synced'; tabId: string; lastSyncedAt: number; cursor: SyncCursor | null }
  | { type: 'leader-stepdown'; tabId: string };

export class CloudSyncAdapter {
  private static memoryLeaderLocks = new Map<string, LeaderLockRecord>();

  private repository: Repository;
  private endpoint: string;
  private authToken: string | null;
  private deviceId: string;
  private getNow: () => number;
  private fetchFn: typeof fetch;
  private retryBaseMs: number;
  private retryMaxMs: number;
  private debounceMs: number;
  private minSyncIntervalMs: number;
  private maxDebounceWaitMs: number;
  private enableLeaderElection: boolean;
  private readonly tabId: string;

  private syncState: SyncState | null = null;
  private lastSyncedCursor: SyncCursor | null = null;
  private status: SyncStatusInfo;
  private listeners = new Set<(status: SyncStatusInfo) => void>();
  private beforeRiskyHooks: BeforeRiskyHook[] = [];
  private afterSyncHooks: AfterSyncHook[] = [];

  private isSyncing = false;
  private activeSyncPromise: Promise<boolean> | null = null;
  private pendingResync = false;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private leaderHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private isLeaderTab = true;
  private isDirty = false;
  private wasOffline = false;
  private lastSyncAttemptAt = 0;
  private lastChangeTime = Date.now();
  private repoUnsubscribe: (() => void) | null = null;
  private isApplyingRemoteCommit = false;
  private cleanupWindowListeners: (() => void) | null = null;
  private lastSyncedStats: Record<string, number> = {};
  private lastSyncedSettings: Map<string, string> = new Map();
  private rateLimitPausedUntil = 0;

  constructor(opts: SyncAdapterOptions) {
    this.repository = opts.repository;
    this.endpoint = opts.endpoint ?? getApiEndpoint('/api/sync');
    this.authToken = opts.authToken ?? null;
    this.deviceId = opts.deviceId ?? `dev-${uid().slice(0, 8)}`;
    this.getNow = opts.now ?? (() => Date.now());
    this.fetchFn = opts.fetchFn ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
    this.retryBaseMs = opts.retryBaseMs ?? 5_000;
    this.retryMaxMs = opts.retryMaxMs ?? 60_000;
    this.debounceMs = opts.debounceMs ?? 5_000;
    this.minSyncIntervalMs = opts.minSyncIntervalMs ?? 30_000;
    this.maxDebounceWaitMs = opts.maxDebounceWaitMs ?? 45_000;
    this.enableLeaderElection = opts.enableLeaderElection ?? typeof window !== 'undefined';
    this.tabId = `tab-${uid().slice(0, 8)}`;

    this.status = {
      state: this.authToken ? 'synced' : 'offline',
      lastSyncedAt: null,
      pendingCount: 0,
      reconnectReason: this.authToken ? undefined : 'Not signed in',
    };

    // Rehydrate persisted syncState and cursor across reloads/restarts
    this.rehydratePersistedSyncState();

    // Initialize multi-tab leader election (BroadcastChannel + localStorage heartbeat lock)
    if (this.enableLeaderElection) {
      this.initLeaderElection();
    }

    // Observe local repository commits (excluding commits triggered by our own incoming sync merge)
    this.repoUnsubscribe = this.repository.subscribe((e) => {
      if (e.type !== 'status' && !this.isApplyingRemoteCommit) {
        this.isDirty = true;
        this.lastChangeTime = this.getNow();
        this.scheduleDebouncedSync();
      }
    });

    // Event-driven sync listeners: no unconditional polling interval.
    // Syncs only when dirty, when reconnecting after being offline, or on pagehide/beforeunload if dirty.
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
          if (this.authToken && !this.isSyncing && (this.isDirty || this.hasPendingChanges())) {
            this.clearDebounceTimers();
            this.syncIfDirty().catch(() => {});
          }
          return;
        }
        if (this.enableLeaderElection) {
          this.tryAcquireLeadership();
        }
        if (this.authToken && !this.isSyncing && (this.wasOffline || this.isDirty || this.hasPendingChanges())) {
          this.syncIfDirty().catch(() => {});
        }
      };

      const handleOffline = () => {
        this.wasOffline = true;
      };

      const handleOnline = () => {
        const reconnecting =
          this.wasOffline || this.status.state === 'offline' || this.status.state === 'error';
        this.wasOffline = false;
        if (this.authToken && !this.isSyncing && (reconnecting || this.isDirty || this.hasPendingChanges())) {
          if (this.rateLimitPausedUntil && this.getNow() < this.rateLimitPausedUntil) {
            return;
          }
          this.syncNow().catch(() => {});
        }
      };

      const handlePageHide = () => {
        if (this.authToken && !this.isSyncing && (this.isDirty || this.hasPendingChanges())) {
          this.clearDebounceTimers();
          this.syncNow().catch(() => {});
        }
        if (this.enableLeaderElection) {
          this.releaseLeadership();
        }
      };

      const handleStorage = (e: StorageEvent) => {
        if (e.key === this.getLeaderLockKey() && !e.newValue && this.enableLeaderElection) {
          if (this.tryAcquireLeadership() && (this.isDirty || this.hasPendingChanges())) {
            this.scheduleDebouncedSync();
          }
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleVisibilityChange);
      window.addEventListener('pageshow', handleVisibilityChange);
      window.addEventListener('resume', handleVisibilityChange);
      window.addEventListener('offline', handleOffline);
      window.addEventListener('online', handleOnline);
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handlePageHide);
      window.addEventListener('storage', handleStorage);

      this.cleanupWindowListeners = () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', handleVisibilityChange);
        window.removeEventListener('pageshow', handleVisibilityChange);
        window.removeEventListener('resume', handleVisibilityChange);
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handlePageHide);
        window.removeEventListener('storage', handleStorage);
      };

      // Trigger initial startup sync only if dirty or never synced before
      if (this.authToken) {
        setTimeout(() => {
          if (this.authToken && !this.isSyncing && this.hasPendingChanges()) {
            this.syncIfDirty().catch(() => {});
          }
        }, 50);
      }
    }
  }

  private rehydratePersistedSyncState(): void {
    try {
      const savedCursor = this.repository.getSetting(SETTING_SYNC_CURSOR);
      if (savedCursor) {
        this.lastSyncedCursor = JSON.parse(savedCursor);
      }
      const savedState = this.repository.getSetting(SETTING_SYNC_STATE);
      if (savedState) {
        const raw = JSON.parse(savedState);
        this.syncState = {
          nodeId: raw.nodeId,
          clock: raw.clock,
          cursor: raw.cursor,
          folders: new Map(Object.entries(raw.folders)),
          decks: new Map(Object.entries(raw.decks)),
          cards: new Map(Object.entries(raw.cards)),
          reviewLogs: new Map(Object.entries(raw.reviewLogs)),
        };
      }
      const savedStats = this.repository.getSetting('recall.sync.last_stats');
      if (savedStats) {
        this.lastSyncedStats = JSON.parse(savedStats);
      }
      const savedSettings = this.repository.getSetting(SETTING_LAST_SYNCED_SETTINGS);
      if (savedSettings) {
        const parsedSettings = JSON.parse(savedSettings) as Record<string, string>;
        if (parsedSettings && typeof parsedSettings === 'object') {
          this.lastSyncedSettings = new Map(Object.entries(parsedSettings));
        }
      } else if (this.lastSyncedCursor) {
        // Initialize from last sync state on upgrade so existing unchanged keys are not assumed dirty
        this.lastSyncedSettings = this.collectSyncableSettings(this.repository.getData());
        try {
          this.repository.setSetting(
            SETTING_LAST_SYNCED_SETTINGS,
            JSON.stringify(Object.fromEntries(this.lastSyncedSettings)),
          );
        } catch {
          // ignore
        }
      }
    } catch {
      // Ignore unparseable settings
    }
  }

  private getLeaderLockKey(): string {
    return `recall.sync.leader.${this.deviceId}`;
  }

  private readLeaderLock(): LeaderLockRecord | null {
    const key = this.getLeaderLockKey();
    try {
      const raw = this.repository.getSetting(key);
      if (raw) {
        const parsed = JSON.parse(raw) as LeaderLockRecord;
        if (parsed && typeof parsed.tabId === 'string' && typeof parsed.expiresAt === 'number') {
          return parsed;
        }
      }
    } catch {
      // Fallback to in-memory lock
    }
    return CloudSyncAdapter.memoryLeaderLocks.get(key) ?? null;
  }

  private writeLeaderLock(record: LeaderLockRecord | null): void {
    const key = this.getLeaderLockKey();
    if (!record) {
      CloudSyncAdapter.memoryLeaderLocks.delete(key);
      try {
        this.repository.setSetting(key, null);
      } catch {
        // ignore
      }
      return;
    }
    CloudSyncAdapter.memoryLeaderLocks.set(key, record);
    try {
      this.repository.setSetting(key, JSON.stringify(record));
    } catch {
      // ignore
    }
  }

  public tryAcquireLeadership(now: number = this.getNow()): boolean {
    if (!this.enableLeaderElection) {
      this.isLeaderTab = true;
      return true;
    }
    const existing = this.readLeaderLock();
    if (!existing || existing.tabId === this.tabId || existing.expiresAt <= now) {
      this.writeLeaderLock({
        tabId: this.tabId,
        expiresAt: now + LEADER_LOCK_TTL_MS,
      });
      this.isLeaderTab = true;
      return true;
    }
    this.isLeaderTab = false;
    return false;
  }

  public isLeader(): boolean {
    if (!this.enableLeaderElection) return true;
    return this.tryAcquireLeadership();
  }

  public getTabId(): string {
    return this.tabId;
  }

  private releaseLeadership(): void {
    const existing = this.readLeaderLock();
    if (existing && existing.tabId === this.tabId) {
      this.writeLeaderLock(null);
    }
    this.isLeaderTab = false;
    this.postBroadcastMessage({ type: 'leader-stepdown', tabId: this.tabId });
  }

  private postBroadcastMessage(msg: SyncBroadcastMessage): void {
    if (!this.broadcastChannel) return;
    try {
      this.broadcastChannel.postMessage(msg);
    } catch {
      // ignore closed channel
    }
  }

  private initLeaderElection(): void {
    this.tryAcquireLeadership();

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel(`recall-sync-${this.deviceId}`);
        this.broadcastChannel.onmessage = (event: MessageEvent<SyncBroadcastMessage>) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object' || msg.tabId === this.tabId) return;

          if (msg.type === 'dirty') {
            if (this.tryAcquireLeadership()) {
              this.isDirty = true;
              this.scheduleDebouncedSync();
            }
          } else if (msg.type === 'sync-request') {
            if (this.tryAcquireLeadership() && this.authToken && !this.isSyncing) {
              this.isDirty = true;
              this.syncNow().catch(() => {});
            }
          } else if (msg.type === 'synced') {
            this.rehydratePersistedSyncState();
            this.isDirty = false;
            this.retryCount = 0;
            this.status = {
              state: 'synced',
              lastSyncedAt: msg.lastSyncedAt,
              pendingCount: 0,
            };
            this.emitStatus();
          } else if (msg.type === 'leader-stepdown') {
            if (this.tryAcquireLeadership() && (this.isDirty || this.hasPendingChanges())) {
              this.scheduleDebouncedSync();
            }
          }
        };
      } catch {
        this.broadcastChannel = null;
      }
    }

    this.leaderHeartbeatTimer = setInterval(() => {
      const wasLeader = this.isLeaderTab;
      const nowLeader = this.tryAcquireLeadership();
      if (!wasLeader && nowLeader && (this.isDirty || this.hasPendingChanges())) {
        this.scheduleDebouncedSync();
      }
    }, LEADER_HEARTBEAT_MS);
  }

  private clearDebounceTimers(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }

  public hasPendingChanges(): boolean {
    if (this.isDirty) return true;
    if (!this.lastSyncedCursor) return true;

    try {
      const currentData = this.repository.getData();
      const tempState = appDataToSyncState(currentData, this.syncState, this.deviceId, this.getNow());
      const delta = computeChangeset(tempState, this.lastSyncedCursor, { ignoreSyncedAt: true });
      if (
        delta.folders.length > 0 ||
        delta.decks.length > 0 ||
        delta.cards.length > 0 ||
        delta.reviewLogs.length > 0
      ) {
        return true;
      }

      const localStatsDays = currentData.stats?.days ?? {};
      for (const [day, count] of Object.entries(localStatsDays)) {
        if (this.lastSyncedStats[day] !== count) {
          return true;
        }
      }

      const currentSettings = this.collectSyncableSettings(currentData);
      for (const [k, v] of currentSettings.entries()) {
        if (this.lastSyncedSettings.get(k) !== v) {
          return true;
        }
      }
      for (const k of this.lastSyncedSettings.keys()) {
        if (!currentSettings.has(k)) {
          return true;
        }
      }
    } catch {
      return false;
    }

    return false;
  }

  public async syncIfDirty(): Promise<boolean> {
    if (!this.authToken || this.isSyncing) {
      return false;
    }
    if (this.rateLimitPausedUntil && this.getNow() < this.rateLimitPausedUntil) {
      return false;
    }
    if (!this.wasOffline && !this.isDirty && !this.hasPendingChanges()) {
      return false;
    }
    if (this.enableLeaderElection && !this.tryAcquireLeadership()) {
      this.postBroadcastMessage({ type: 'dirty', tabId: this.tabId });
      return false;
    }
    return this.syncNow();
  }

  getStatus(): SyncStatusInfo {
    return { ...this.status };
  }

  subscribe(listener: (status: SyncStatusInfo) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  setAuthToken(token: string | null): void {
    this.authToken = token;
    if (token && (this.status.state === 'reconnect-needed' || this.status.state === 'offline')) {
      this.status.state = 'synced';
      this.status.reconnectReason = undefined;
      this.emitStatus();
      this.syncNow().catch(() => {});
    } else if (token) {
      this.emitStatus();
    } else if (!token) {
      this.status.state = 'reconnect-needed';
      this.status.reconnectReason = 'Not signed in';
      this.syncState = null;
      this.lastSyncedCursor = null;
      this.lastSyncedStats = {};
      this.lastSyncedSettings.clear();
      this.isDirty = false;
      try {
        this.repository.setSetting(SETTING_SYNC_CURSOR, null);
        this.repository.setSetting(SETTING_SYNC_STATE, null);
        this.repository.setSetting('recall.sync.last_stats', null);
        this.repository.setSetting(SETTING_LAST_SYNCED_SETTINGS, null);
      } catch {
        // ignore
      }
      this.emitStatus();
    }
  }

  getAuthToken(): string | null {
    return this.authToken;
  }

  isCurrentlySyncing(): boolean {
    return this.isSyncing;
  }

  onBeforeRiskyOperation(fn: BeforeRiskyHook): () => void {
    this.beforeRiskyHooks.push(fn);
    return () => {
      this.beforeRiskyHooks = this.beforeRiskyHooks.filter((h) => h !== fn);
    };
  }

  onAfterSync(fn: AfterSyncHook): () => void {
    this.afterSyncHooks.push(fn);
    return () => {
      this.afterSyncHooks = this.afterSyncHooks.filter((h) => h !== fn);
    };
  }

  getLastChangeTime(): number {
    return this.lastChangeTime;
  }

  getRetryCount(): number {
    return this.retryCount;
  }

  getRetryDelayMs(attemptIndex: number = this.retryCount): number {
    const multipliers = [1, 3, 6, 12];
    const mult = multipliers[Math.min(Math.max(0, attemptIndex), multipliers.length - 1)];
    return Math.min(this.retryBaseMs * mult, this.retryMaxMs);
  }

  /**
   * Collects the current syncable global, FSRS, and active deck settings from the repository.
   * Excludes deleted decks so removed deck settings are explicitly deleted from server user_meta.
   */
  private collectSyncableSettings(currentData: AppData): Map<string, string> {
    const currentSettings = new Map<string, string>();
    const deletedDeckIds = new Set<string>();
    if (this.syncState) {
      for (const [id, d] of this.syncState.decks.entries()) {
        if (d.deleted) deletedDeckIds.add(id);
      }
    }

    const knownSettingKeys = [
      'recall.global.scheduler',
      'recall.global.retention',
      'recall.fsrs.custom_weights',
      'recall.fsrs.optimizer_metrics',
    ];
    for (const d of currentData.decks) {
      knownSettingKeys.push(`recall.deck.scheduler.${d.id}`);
      knownSettingKeys.push(`recall.deck.retention.${d.id}`);
      knownSettingKeys.push(`recall.deck.override.${d.id}`);
    }

    const allRepoSettings = this.repository.getAllSettings ? this.repository.getAllSettings() : {};
    for (const [k, v] of Object.entries(allRepoSettings)) {
      if (v === null || v === undefined) continue;
      if (k.startsWith('recall.global.') || k.startsWith('recall.fsrs.')) {
        currentSettings.set(k, v);
      } else if (k.startsWith('recall.deck.')) {
        const parts = k.split('.');
        const deckId = parts.slice(3).join('.');
        if (deckId && deletedDeckIds.has(deckId)) {
          continue;
        }
        currentSettings.set(k, v);
      }
    }

    for (const k of knownSettingKeys) {
      if (!currentSettings.has(k)) {
        const v = this.repository.getSetting(k);
        if (v !== null && v !== undefined) {
          currentSettings.set(k, v);
        }
      }
    }

    return currentSettings;
  }

  private emitStatus(): void {
    const s = this.getStatus();
    this.listeners.forEach((l) => l(s));
  }

  private scheduleDebouncedSync(): void {
    if (!this.authToken) return;

    if (this.enableLeaderElection && !this.tryAcquireLeadership()) {
      this.postBroadcastMessage({ type: 'dirty', tabId: this.tabId });
      return;
    }

    if (this.isSyncing) {
      this.pendingResync = true;
      return;
    }

    const now = this.getNow();
    if (this.retryTimer !== null || (this.rateLimitPausedUntil && now < this.rateLimitPausedUntil)) {
      // Currently backing off or rate-limited; changes remain coalesced in local state
      return;
    }

    const elapsedSinceLastSync = this.lastSyncAttemptAt > 0 ? now - this.lastSyncAttemptAt : Infinity;
    const minIntervalRemaining = Math.max(0, this.minSyncIntervalMs - elapsedSinceLastSync);
    const settleDelay = Math.max(this.debounceMs, minIntervalRemaining);

    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.maxWaitTimer) {
        clearTimeout(this.maxWaitTimer);
        this.maxWaitTimer = null;
      }
      this.syncIfDirty().catch(() => {});
    }, settleDelay);

    if (!this.maxWaitTimer) {
      const maxWaitDelay = Math.max(this.maxDebounceWaitMs, minIntervalRemaining);
      this.maxWaitTimer = setTimeout(() => {
        this.maxWaitTimer = null;
        if (this.debounceTimer) {
          clearTimeout(this.debounceTimer);
          this.debounceTimer = null;
        }
        this.syncIfDirty().catch(() => {});
      }, maxWaitDelay);
    }
  }

  private scheduleRetry(minDelayMs: number = 0): void {
    this.clearDebounceTimers();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const backoffDelay = this.getRetryDelayMs(this.retryCount);
    const delay = Math.max(backoffDelay, minDelayMs);
    this.retryCount++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.syncNow().catch(() => {});
    }, delay);
  }

  async syncNow(): Promise<boolean> {
    if (this.enableLeaderElection && !this.tryAcquireLeadership()) {
      this.postBroadcastMessage({ type: 'sync-request', tabId: this.tabId });
      return false;
    }
    if (this.activeSyncPromise) {
      return this.activeSyncPromise;
    }
    this.activeSyncPromise = this.performSync();
    try {
      return await this.activeSyncPromise;
    } finally {
      this.activeSyncPromise = null;
    }
  }

  private async performSync(): Promise<boolean> {
    if (!this.authToken) {
      this.status = {
        ...this.status,
        state: this.status.state === 'reconnect-needed' ? 'reconnect-needed' : 'offline',
        reconnectReason: 'Not signed in',
      };
      this.emitStatus();
      return false;
    }

    this.clearDebounceTimers();
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    this.isSyncing = true;
    this.lastSyncAttemptAt = this.getNow();
    this.status = { ...this.status, state: 'syncing', errorMessage: undefined };
    this.emitStatus();

    try {
      const now = this.getNow();
      const changeTimeBeforeSync = this.lastChangeTime;

      const currentData = this.repository.getData();
      const isVirginDemo = !this.lastSyncedCursor && isVirginDefaultDeckList(currentData.decks);
      const dataForInitialSync = isVirginDemo ? { ...currentData, decks: [] } : currentData;

      // Convert current repository data to SyncState (omit virgin demo deck on initial sync so it is never pushed to D1)
      this.syncState = appDataToSyncState(dataForInitialSync, this.syncState, this.deviceId, now);

      // Compute delta changeset since last synced cursor (ignore replica ingestion stamps to avoid echo loop)
      const initialHlc = formatHLC(createHLC(this.deviceId, 0, 0));
      const cursor = this.lastSyncedCursor ?? { hlc: initialHlc, wallTime: 0 };
      const deltaChangeset = computeChangeset(this.syncState, cursor, { ignoreSyncedAt: true });

      // Execute before-risky-operation hooks if payload contains deletions
      if (
        deltaChangeset.cards.some((c) => c.deleted) ||
        deltaChangeset.decks.some((d) => d.deleted)
      ) {
        for (const hook of this.beforeRiskyHooks) {
          await hook();
        }
      }

      // Only send stats for days whose counts have actually changed since last sync to avoid burning D1 write quota
      const changedStats: Record<string, number> = {};
      const localStatsDays = currentData.stats?.days ?? {};
      for (const [day, count] of Object.entries(localStatsDays)) {
        if (this.lastSyncedStats[day] !== count) {
          changedStats[day] = count;
        }
      }

      // Gather relevant global and deck scheduler settings and dirty-check against lastSyncedSettings
      const currentSettings = this.collectSyncableSettings(currentData);
      const outgoingSettings: Record<string, string> = {};
      for (const [k, v] of currentSettings.entries()) {
        if (this.lastSyncedSettings.get(k) !== v) {
          outgoingSettings[k] = v;
        }
      }
      const deletedSettings: string[] = [];
      for (const k of this.lastSyncedSettings.keys()) {
        if (!currentSettings.has(k)) {
          deletedSettings.push(k);
        }
      }

      // Send to /api/sync
      const requestPayload = JSON.stringify({
        clientCursor: cursor,
        changeset: {
          ...deltaChangeset,
          stats: Object.keys(changedStats).length > 0 ? changedStats : undefined,
          settings: Object.keys(outgoingSettings).length > 0 ? outgoingSettings : undefined,
          deletedSettings: deletedSettings.length > 0 ? deletedSettings : undefined,
          clientCursor: cursor,
        },
      });
      const isSmallPayload = requestPayload.length < 60_000;

      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.authToken}`,
        },
        body: requestPayload,
        ...(isSmallPayload ? { keepalive: true } : {}),
      });

      if (response.status === 401) {
        this.status = {
          ...this.status,
          state: 'reconnect-needed',
          reconnectReason: 'Token expired',
        };
        this.emitStatus();
        return false;
      }

      if (response.status === 429) {
        const errorBody = (await response.json().catch(() => ({}))) as {
          retryAfter?: number;
          error?: string;
          resetAt?: string;
        };
        const retrySeconds = errorBody.retryAfter ?? 300;
        const retryDelayMs = retrySeconds * 1000;
        this.rateLimitPausedUntil = now + retryDelayMs;
        const pendingCount =
          deltaChangeset.cards.length +
          deltaChangeset.decks.length +
          deltaChangeset.folders.length +
          deltaChangeset.reviewLogs.length;
        this.status = {
          ...this.status,
          state: 'offline',
          pendingCount,
          errorMessage:
            errorBody.error ??
            'Cloud daily operation limit reached. All study data and progress are safely preserved locally on this device. Sync will automatically resume when the daily limit resets.',
        };
        this.emitStatus();
        this.scheduleRetry(retryDelayMs);
        return false;
      }

      if (!response.ok) {
        throw new Error(`Sync HTTP error: ${response.status} ${response.statusText}`);
      }

      let resBody = (await response.json()) as {
        serverCursor: SyncCursor;
        changeset: SyncChangeset;
      };
      const firstPageSettings = resBody.changeset?.settings;
      const mergedRemoteStats: Record<string, number> = {
        ...(resBody.changeset?.stats ?? {}),
      };

      // Re-ingest latest local repository data in case decks/cards were created while fetch was in flight
      let latestData = this.repository.getData();
      if (latestData !== currentData) {
        const latestForSync =
          isVirginDemo && isVirginDefaultDeckList(latestData.decks)
            ? { ...latestData, decks: [] }
            : latestData;
        this.syncState = appDataToSyncState(latestForSync, this.syncState, this.deviceId, this.getNow());
      }

      // Apply incoming remote changeset to local state
      let mergeResult = applyChangeset(this.syncState, resBody.changeset, now);
      this.syncState = mergeResult.state;

      // Resume paginated pulls from nextPageCursors until hasMore is false (Section 4 Step 3)
      let pageGuard = 0;
      while (resBody.changeset?.hasMore && resBody.changeset?.nextPageCursors && pageGuard < 100) {
        pageGuard++;
        const pagePayload = JSON.stringify({
          clientCursor: cursor,
          changeset: {
            schemaVersion: 1,
            clientCursor: cursor,
            pageCursors: resBody.changeset.nextPageCursors,
            folders: [],
            decks: [],
            cards: [],
            reviewLogs: [],
          },
        });
        const pageRes = await this.fetchFn(this.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.authToken}`,
          },
          body: pagePayload,
        });
        if (!pageRes.ok) {
          throw new Error(`Sync pagination HTTP error: ${pageRes.status} ${pageRes.statusText}`);
        }
        resBody = (await pageRes.json()) as {
          serverCursor: SyncCursor;
          changeset: SyncChangeset;
        };
        if (resBody.changeset?.stats) {
          Object.assign(mergedRemoteStats, resBody.changeset.stats);
        }
        const pageMerge = applyChangeset(this.syncState, resBody.changeset, this.getNow());
        this.syncState = pageMerge.state;
        mergeResult = {
          state: pageMerge.state,
          changeset: pageMerge.changeset,
          appliedCounts: {
            folders: mergeResult.appliedCounts.folders + pageMerge.appliedCounts.folders,
            decks: mergeResult.appliedCounts.decks + pageMerge.appliedCounts.decks,
            cards: mergeResult.appliedCounts.cards + pageMerge.appliedCounts.cards,
            reviewLogs: mergeResult.appliedCounts.reviewLogs + pageMerge.appliedCounts.reviewLogs,
            cardsReplayed:
              mergeResult.appliedCounts.cardsReplayed + pageMerge.appliedCounts.cardsReplayed,
            resurrectedDecks:
              mergeResult.appliedCounts.resurrectedDecks + pageMerge.appliedCounts.resurrectedDecks,
          },
        };
      }

      this.lastSyncedCursor = resBody.serverCursor;

      // Ingest remote settings & commit merged AppData inside isApplyingRemoteCommit to prevent echo loops
      latestData = this.repository.getData();
      const baseDataForMerge =
        isVirginDemo && this.syncState.decks.size > 0
          ? { ...latestData, decks: [] }
          : latestData;
      const nextAppData = syncStateToAppData(this.syncState, baseDataForMerge, mergedRemoteStats);
      if (isVirginDemo && this.syncState.decks.size === 0 && nextAppData.decks.length === 0) {
        nextAppData.decks = latestData.decks;
      }
      this.isApplyingRemoteCommit = true;
      try {
        const remoteSettingsObj =
          firstPageSettings && typeof firstPageSettings === 'object'
            ? firstPageSettings
            : {};

        // Remove any previously synced setting that was deleted on the server by another device
        for (const prevKey of Array.from(this.lastSyncedSettings.keys())) {
          if (
            !(prevKey in remoteSettingsObj) &&
            !(prevKey in outgoingSettings) &&
            !deletedSettings.includes(prevKey)
          ) {
            try {
              this.repository.setSetting(prevKey, null);
            } catch {
              // ignore
            }
            this.lastSyncedSettings.delete(prevKey);
          }
        }

        // Apply incoming remote settings
        for (const [key, val] of Object.entries(remoteSettingsObj)) {
          if (typeof val === 'string') {
            if (val !== this.repository.getSetting(key)) {
              try {
                this.repository.setSetting(key, val);
              } catch {
                // ignore
              }
            }
            this.lastSyncedSettings.set(key, val);
          }
        }

        // Record locally pushed changes and deletions in lastSyncedSettings
        for (const [k, v] of Object.entries(outgoingSettings)) {
          if (!(k in remoteSettingsObj)) {
            this.lastSyncedSettings.set(k, v);
          }
        }
        for (const k of deletedSettings) {
          this.lastSyncedSettings.delete(k);
          try {
            this.repository.setSetting(k, null);
          } catch {
            // ignore
          }
        }

        // Persist cursor, sync state, and lastSyncedSettings across reloads
        try {
          this.repository.setSetting(SETTING_SYNC_CURSOR, JSON.stringify(this.lastSyncedCursor));
          const serializedState = {
            nodeId: this.syncState.nodeId,
            clock: this.syncState.clock,
            cursor: this.syncState.cursor,
            folders: Object.fromEntries(this.syncState.folders),
            decks: Object.fromEntries(this.syncState.decks),
            cards: Object.fromEntries(this.syncState.cards),
            reviewLogs: Object.fromEntries(this.syncState.reviewLogs),
          };
          this.repository.setSetting(SETTING_SYNC_STATE, JSON.stringify(serializedState));
          this.repository.setSetting(
            SETTING_LAST_SYNCED_SETTINGS,
            JSON.stringify(Object.fromEntries(this.lastSyncedSettings)),
          );
        } catch {
          // Safe to ignore if quota reached
        }

        this.repository.commit(nextAppData);
      } finally {
        this.isApplyingRemoteCommit = false;
      }

      // Success
      this.retryCount = 0;
      this.rateLimitPausedUntil = 0;
      this.wasOffline = false;
      if (this.lastChangeTime <= changeTimeBeforeSync && !this.pendingResync) {
        this.isDirty = false;
      }
      const mergedStatsDays = nextAppData.stats?.days ?? latestData.stats?.days ?? currentData.stats?.days ?? {};
      // Synchronize lastSyncedStats completely with merged local data
      for (const [day, count] of Object.entries(mergedStatsDays)) {
        if (typeof count === 'number' && count > 0) {
          this.lastSyncedStats[day] = count;
        }
      }
      try {
        this.repository.setSetting('recall.sync.last_stats', JSON.stringify(this.lastSyncedStats));
      } catch {
        // Safe to ignore
      }
      this.status = {
        state: 'synced',
        lastSyncedAt: now,
        pendingCount: 0,
      };
      this.emitStatus();
      this.postBroadcastMessage({
        type: 'synced',
        tabId: this.tabId,
        lastSyncedAt: now,
        cursor: this.lastSyncedCursor,
      });

      for (const hook of this.afterSyncHooks) {
        await hook({ success: true, appliedCounts: mergeResult.appliedCounts });
      }

      if (this.pendingResync) {
        this.pendingResync = false;
        this.isDirty = true;
        this.scheduleDebouncedSync();
      }

      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isOffline =
        msg.includes('network') ||
        msg.includes('timeout') ||
        msg.includes('connection') ||
        msg.includes('fetch');

      if (isOffline) {
        this.wasOffline = true;
      }

      let pendingCount = 0;
      if (this.syncState) {
        const initialHlc = formatHLC(createHLC(this.deviceId, 0, 0));
        const cursor = this.lastSyncedCursor ?? { hlc: initialHlc, wallTime: 0 };
        const pending = computeChangeset(this.syncState, cursor, { ignoreSyncedAt: true });
        pendingCount =
          pending.cards.length +
          pending.decks.length +
          pending.folders.length +
          pending.reviewLogs.length;
      }

      this.status = {
        ...this.status,
        state: isOffline ? 'offline' : 'error',
        pendingCount,
        errorMessage: msg,
      };
      this.emitStatus();
      this.scheduleRetry();
      return false;
    } finally {
      this.isSyncing = false;
    }
  }

  dispose(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.clearDebounceTimers();
    if (this.leaderHeartbeatTimer) {
      clearInterval(this.leaderHeartbeatTimer);
      this.leaderHeartbeatTimer = null;
    }
    if (this.enableLeaderElection) {
      this.releaseLeadership();
    }
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.close();
      } catch {
        // ignore
      }
      this.broadcastChannel = null;
    }
    if (this.cleanupWindowListeners) this.cleanupWindowListeners();
    if (this.repoUnsubscribe) this.repoUnsubscribe();
    this.listeners.clear();
  }
}
