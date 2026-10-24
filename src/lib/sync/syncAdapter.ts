import type { AppData, DailyCounters, Deck, Folder, ReviewLogEntry, SRSCard } from '../../types';
import { srsToday } from '../date';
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
import { projectCardScheduling } from '../sync-core/replay';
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
}

export type BeforeRiskyHook = () => Promise<void> | void;
export type AfterSyncHook = (result: {
  success: boolean;
  appliedCounts?: Record<string, number>;
}) => Promise<void> | void;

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
        },
        matchScores: d.matchScores,
        updatedAt: hlc,
        deleted: false,
      });
    } else {
      let changed = false;
      let nameHlc = existing.nameUpdatedAt;
      if (existing.name !== d.name || existing.description !== d.description) {
        clock = tickHLC(clock, wallTime);
        nameHlc = formatHLC(clock);
        changed = true;
      }
      let folderHlc = existing.folderIdUpdatedAt;
      if (existing.folderId !== d.folderId) {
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
          newPerDay: d.settings?.newPerDay ?? existing.settings.newPerDay,
          newPerDayUpdatedAt: sHlc,
          reviewsPerDay: d.settings?.reviewsPerDay ?? existing.settings.reviewsPerDay,
          reviewsPerDayUpdatedAt: sHlc,
        };
        changed = true;
      }
      if (d.matchScores && JSON.stringify(d.matchScores) !== JSON.stringify(existing.matchScores)) {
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
            });
          }
        });
      }

      if (!existing) {
        clock = tickHLC(clock, wallTime);
        const hlc = formatHLC(clock);
        cards.set(c.id, {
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
          updatedAt: hlc,
          deleted: false,
        });
      } else {
        let contentChanged = false;
        let flagsChanged = false;
        let schedulingChanged = false;

        if (
          existing.front !== c.front ||
          existing.back !== c.back ||
          existing.deckId !== d.id ||
          existing.imageUrl !== c.imageUrl ||
          existing.answerImageUrl !== c.answerImageUrl ||
          existing.questionImageUrl !== c.questionImageUrl ||
          JSON.stringify(existing.tags) !== JSON.stringify(c.tags ?? [])
        ) {
          contentChanged = true;
        }

        if (existing.starred !== (c.starred ?? false) || existing.hidden !== (c.hidden ?? false)) {
          flagsChanged = true;
        }

        if (
          existing.reps !== c.reps ||
          existing.interval !== c.interval ||
          existing.easeFactor !== c.easeFactor ||
          existing.dueDate !== c.dueDate ||
          existing.state !== c.state ||
          (c.testMisses !== undefined && c.testMisses !== existing.testMisses) ||
          (c.gameMisses !== undefined && c.gameMisses !== existing.gameMisses)
        ) {
          schedulingChanged = true;
        }

        if (contentChanged || flagsChanged || schedulingChanged || existing.deleted) {
          clock = tickHLC(clock, wallTime);
          const updateHlc = formatHLC(clock);
          cards.set(c.id, {
            ...existing,
            deckId: d.id,
            front: c.front,
            back: c.back,
            tags: c.tags ?? [],
            imageUrl: c.imageUrl,
            answerImageUrl: c.answerImageUrl,
            questionImageUrl: c.questionImageUrl,
            contentUpdatedAt: contentChanged ? updateHlc : existing.contentUpdatedAt,
            starred: c.starred ?? false,
            hidden: c.hidden ?? false,
            flagsUpdatedAt: flagsChanged ? updateHlc : existing.flagsUpdatedAt,
            testMisses: c.testMisses ?? existing.testMisses,
            gameMisses: c.gameMisses ?? existing.gameMisses,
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
            updatedAt: updateHlc,
            deleted: false,
            deletedAt: undefined,
          });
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
export function syncStateToAppData(state: SyncState, prevData?: AppData): AppData {
  // Collect active cards grouped by deckId
  const cardsByDeck = new Map<string, SRSCard[]>();
  for (const c of state.cards.values()) {
    if (!c.deleted) {
      const rawLogs = Array.from(state.reviewLogs.values())
        .filter((l) => l.cardId === c.id)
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
      }));

      const projected = cardLogs.length > 0 ? projectCardScheduling(c, cardLogs) : c;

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
        dueDate: projected.dueDate,
        state: projected.state,
        step: projected.step,
        dueAt: projected.dueAt,
        relearning: projected.relearning,
        lapses: projected.lapses,
        lastReviewed: projected.lastReviewed,
        history: history.length > 0 ? history : undefined,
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
          newPerDay: d.settings.newPerDay,
          reviewsPerDay: d.settings.reviewsPerDay,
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
          f.settings?.newPerDay !== undefined || f.settings?.examDate !== undefined
            ? {
                newPerDay: f.settings?.newPerDay,
                examDate: f.settings?.examDate,
              }
            : undefined,
        createdAt: prevFolder?.createdAt ?? new Date().toISOString(),
      });
    }
  }

  // Reconcile stats.days across all synced review logs and local study sessions
  const reviewCountsByDay: Record<string, number> = {};
  for (const log of state.reviewLogs.values()) {
    const day = srsToday(log.reviewedAt);
    reviewCountsByDay[day] = (reviewCountsByDay[day] || 0) + 1;
  }

  const mergedStatsDays: Record<string, number> = { ...(prevData?.stats?.days ?? {}) };
  for (const [day, count] of Object.entries(reviewCountsByDay)) {
    mergedStatsDays[day] = Math.max(mergedStatsDays[day] || 0, count);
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

export class CloudSyncAdapter {
  private repository: Repository;
  private endpoint: string;
  private authToken: string | null;
  private deviceId: string;
  private getNow: () => number;
  private fetchFn: typeof fetch;
  private retryBaseMs: number;
  private retryMaxMs: number;
  private debounceMs: number;

  private syncState: SyncState | null = null;
  private lastSyncedCursor: SyncCursor | null = null;
  private status: SyncStatusInfo;
  private listeners = new Set<(status: SyncStatusInfo) => void>();
  private beforeRiskyHooks: BeforeRiskyHook[] = [];
  private afterSyncHooks: AfterSyncHook[] = [];

  private isSyncing = false;
  private activeSyncPromise: Promise<boolean> | null = null;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastChangeTime = Date.now();
  private repoUnsubscribe: (() => void) | null = null;
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private isApplyingRemoteCommit = false;
  private cleanupWindowListeners: (() => void) | null = null;

  constructor(opts: SyncAdapterOptions) {
    this.repository = opts.repository;
    this.endpoint = opts.endpoint ?? getApiEndpoint('/api/sync');
    this.authToken = opts.authToken ?? null;
    this.deviceId = opts.deviceId ?? `dev-${uid().slice(0, 8)}`;
    this.getNow = opts.now ?? (() => Date.now());
    this.fetchFn = opts.fetchFn ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
    this.retryBaseMs = opts.retryBaseMs ?? 1000;
    this.retryMaxMs = opts.retryMaxMs ?? 30000;
    this.debounceMs = opts.debounceMs ?? 800;

    this.status = {
      state: this.authToken ? 'synced' : 'offline',
      lastSyncedAt: null,
      pendingCount: 0,
      reconnectReason: this.authToken ? undefined : 'Not signed in',
    };

    // Rehydrate persisted syncState and cursor across reloads/restarts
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
    } catch {
      // Ignore unparseable settings
    }

    // Observe local repository commits (excluding commits triggered by our own incoming sync merge)
    this.repoUnsubscribe = this.repository.subscribe((e) => {
      if (e.type !== 'status' && !this.isApplyingRemoteCommit) {
        this.lastChangeTime = this.getNow();
        this.scheduleDebouncedSync();
      }
    });

    // Reactive sync listeners for Quizlet-grade instantaneous cross-device freshness:
    // Syncs when tab gains focus, phone unlocks, network reconnects, or before tab hides / screen turns off.
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible' && this.authToken && !this.isSyncing) {
          this.syncNow().catch(() => {});
        } else if (document.visibilityState === 'hidden' && this.authToken && !this.isSyncing) {
          // Screen turned off, user switched apps, or locked phone:
          // Immediately flush queued changes so other devices see them instantly.
          if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
          }
          this.syncNow().catch(() => {});
        }
      };

      const handleOnline = () => {
        if (this.authToken && !this.isSyncing) {
          this.syncNow().catch(() => {});
        }
      };

      const handlePageHide = () => {
        if (this.authToken && !this.isSyncing) {
          if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
          }
          this.syncNow().catch(() => {});
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleVisibilityChange);
      window.addEventListener('online', handleOnline);
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handlePageHide);

      this.cleanupWindowListeners = () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', handleVisibilityChange);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handlePageHide);
      };

      // Periodic background sync poll every 25s when user is active
      this.pollInterval = setInterval(() => {
        if (document.visibilityState === 'visible' && this.authToken && !this.isSyncing) {
          this.syncNow().catch(() => {});
        }
      }, 25000);
    }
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
    if (token && this.status.state === 'reconnect-needed') {
      this.status.state = 'synced';
      this.emitStatus();
      this.syncNow();
    } else if (!token) {
      this.status.state = 'reconnect-needed';
      this.status.reconnectReason = 'Not signed in';
      this.syncState = null;
      this.lastSyncedCursor = null;
      try {
        this.repository.setSetting(SETTING_SYNC_CURSOR, null);
        this.repository.setSetting(SETTING_SYNC_STATE, null);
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

  private emitStatus(): void {
    const s = this.getStatus();
    this.listeners.forEach((l) => l(s));
  }

  private scheduleDebouncedSync(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.syncNow();
    }, this.debounceMs);
  }

  private scheduleRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = Math.min(
      this.retryBaseMs * Math.pow(2, this.retryCount),
      this.retryMaxMs,
    );
    this.retryCount++;
    this.retryTimer = setTimeout(() => {
      this.syncNow();
    }, delay);
  }

  async syncNow(): Promise<boolean> {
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

    this.isSyncing = true;
    this.status = { ...this.status, state: 'syncing', errorMessage: undefined };
    this.emitStatus();

    try {
      const now = this.getNow();
      const currentData = this.repository.getData();

      // Convert current repository data to SyncState
      this.syncState = appDataToSyncState(currentData, this.syncState, this.deviceId, now);

      // Compute delta changeset since last synced cursor
      const initialHlc = formatHLC(createHLC(this.deviceId, 0, 0));
      const cursor = this.lastSyncedCursor ?? { hlc: initialHlc, wallTime: 0 };
      const deltaChangeset = computeChangeset(this.syncState, cursor);

      // Execute before-risky-operation hooks if payload contains deletions
      if (
        deltaChangeset.cards.some((c) => c.deleted) ||
        deltaChangeset.decks.some((d) => d.deleted)
      ) {
        for (const hook of this.beforeRiskyHooks) {
          await hook();
        }
      }

      // Send to /api/sync
      const requestPayload = JSON.stringify({
        clientCursor: cursor,
        changeset: {
          ...deltaChangeset,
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

      if (!response.ok) {
        throw new Error(`Sync HTTP error: ${response.status} ${response.statusText}`);
      }

      const resBody = (await response.json()) as {
        serverCursor: SyncCursor;
        changeset: SyncChangeset;
      };

      // Re-ingest latest local repository data in case decks/cards were created while fetch was in flight
      const latestData = this.repository.getData();
      if (latestData !== currentData) {
        this.syncState = appDataToSyncState(latestData, this.syncState, this.deviceId, this.getNow());
      }

      // Apply incoming remote changeset to local state
      const mergeResult = applyChangeset(this.syncState, resBody.changeset, now);
      this.syncState = mergeResult.state;
      this.lastSyncedCursor = resBody.serverCursor;

      // Persist cursor and sync state across reloads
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
      } catch {
        // Safe to ignore if quota reached
      }

      // Map back to AppData and commit to repository (guarding against echo loops)
      const nextAppData = syncStateToAppData(this.syncState, latestData);
      this.isApplyingRemoteCommit = true;
      try {
        this.repository.commit(nextAppData);
      } finally {
        this.isApplyingRemoteCommit = false;
      }

      // Success
      this.retryCount = 0;
      this.status = {
        state: 'synced',
        lastSyncedAt: now,
        pendingCount: 0,
      };
      this.emitStatus();

      for (const hook of this.afterSyncHooks) {
        await hook({ success: true, appliedCounts: mergeResult.appliedCounts });
      }

      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isOffline =
        msg.includes('network') ||
        msg.includes('timeout') ||
        msg.includes('connection') ||
        msg.includes('fetch');

      this.status = {
        ...this.status,
        state: isOffline ? 'offline' : 'error',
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
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.cleanupWindowListeners) this.cleanupWindowListeners();
    if (this.repoUnsubscribe) this.repoUnsubscribe();
    this.listeners.clear();
  }
}
