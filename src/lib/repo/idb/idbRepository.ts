/**
 * src/lib/repo/idb/idbRepository.ts
 * IndexedDB-backed Repository implementation with in-memory sync cache,
 * write-behind queue, Web Locks tab concurrency, and soft-delete/append-only review log.
 */
import type { AppData, Deck, Folder, ReviewLogEntry, SRSCard } from '../../../types';
import { createDemoDeck, emptyData } from '../../storage';
import { uid } from '../../util';
import { readersFor } from '../readers';
import { acquireWriterLock, defaultLocks, type LockManagerLike, type WriterLock } from '../tabLock';
import type { LoadOutcome, ReadOnlyReason, RepoEvent, RepoStatus, Repository } from '../types';
import { WriteQueue } from '../writeQueue';
import type {
  CardRecord,
  DbOp,
  DbSnapshot,
  DeckRecord,
  DurableBackend,
  FolderRecord,
  ReviewRecord,
  SyncFields,
} from './schema';

export interface IdbRepository extends Repository {
  getOrphanCards(): SRSCard[];
  refresh(): Promise<void>;
}

export interface OpenIdbRepositoryOptions {
  backend: DurableBackend;
  deviceId?: string;
  flushDelayMs?: number;
  retry?: { baseMs: number; maxMs: number };
  batchSize?: number;
  seedDemo?: boolean;
  now?: () => number;
  locks?: LockManagerLike | null;
  lifecycle?: {
    window?: {
      addEventListener: (type: string, fn: () => void) => void;
      removeEventListener: (type: string, fn: () => void) => void;
    };
    document?: {
      visibilityState?: 'visible' | 'hidden';
      addEventListener: (type: string, fn: () => void) => void;
      removeEventListener: (type: string, fn: () => void) => void;
    };
  };
}

function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bArr = b as unknown[];
    if (a.length !== bArr.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!isEqual(a[i], bArr[i])) return false;
    }
    return true;
  }
  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const aKeys = Object.keys(aObj);
  const bKeys = Object.keys(bObj);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bObj, k)) return false;
    if (!isEqual(aObj[k], bObj[k])) return false;
  }
  return true;
}

const BOOT_PREF_KEYS = new Set([
  'recall.theme',
  'recall.theme.mode',
  'recall.theme.preset',
  'recall.theme.fontMode',
  'recall.theme.shade',
  'recall.density',
]);

function mirrorBootPref(key: string, value: string | null): void {
  if (!BOOT_PREF_KEYS.has(key)) return;
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) return;
    if (value === null) ls.removeItem(key);
    else ls.setItem(key, value);
  } catch {
    /* ignore quota/private-mode errors */
  }
}

export async function openIdbRepository(opts: OpenIdbRepositoryOptions): Promise<IdbRepository> {
  const { backend } = opts;
  const deviceId = opts.deviceId ?? 'device-' + uid().slice(0, 8);
  const getNow = opts.now ?? (() => Date.now());

  let data: AppData = emptyData();
  let loadOutcome: LoadOutcome = 'fresh';
  let readOnly = false;
  let readOnlyReason: ReadOnlyReason | undefined;

  const folderRecords = new Map<string, FolderRecord>();
  const deckRecords = new Map<string, DeckRecord>();
  const deckOrderMap = new Map<string, string[]>();
  const cardRecords = new Map<string, CardRecord>();
  const allReviewRecords = new Map<string, ReviewRecord>();
  const cardReviewsMap = new Map<string, ReviewRecord[]>();
  const statsMap = new Map<string, number>();
  const settingsMap = new Map<string, string>();
  let orphanCardsList: SRSCard[] = [];

  const listeners = new Set<(e: RepoEvent) => void>();
  const emit = (e: RepoEvent) => listeners.forEach((l) => l(e));

  const queue = new WriteQueue(
    (ops) => backend.apply(ops),
    () => emit({ type: 'status' }),
    WriteQueue.withDefaults({
      flushDelayMs: opts.flushDelayMs,
      retry: opts.retry,
      batchSize: opts.batchSize,
    }),
  );

  function applySnapshot(snap: DbSnapshot) {
    folderRecords.clear();
    deckRecords.clear();
    deckOrderMap.clear();
    cardRecords.clear();
    allReviewRecords.clear();
    cardReviewsMap.clear();
    statsMap.clear();
    settingsMap.clear();
    orphanCardsList = [];

    for (const f of snap.folders) folderRecords.set(f.id, f);
    for (const d of snap.decks) deckRecords.set(d.id, d);
    for (const ord of snap.deckOrder) deckOrderMap.set(ord.deckId, ord.cardIds);
    for (const c of snap.cards) cardRecords.set(c.id, c);
    for (const s of snap.stats) statsMap.set(s.day, s.count);
    for (const set of snap.settings) settingsMap.set(set.key, set.value);

    for (const r of snap.reviewLog) {
      allReviewRecords.set(r.id, r);
      let list = cardReviewsMap.get(r.cardId);
      if (!list) {
        list = [];
        cardReviewsMap.set(r.cardId, list);
      }
      list.push(r);
    }
    for (const list of cardReviewsMap.values()) {
      list.sort((a, b) => a.seq - b.seq);
    }

    // Assemble AppData
    const liveFolders: Folder[] = snap.folders
      .filter((f) => f.sync.deletedAt === null)
      .sort((a, b) => a.order - b.order)
      .map((f) => ({ ...f.data }));

    const liveDecks = snap.decks
      .filter((d) => d.sync.deletedAt === null)
      .sort((a, b) => a.order - b.order);

    const liveDeckIdSet = new Set(liveDecks.map((d) => d.id));

    // Live cards
    const liveCardsByDeck = new Map<string, SRSCard[]>();
    for (const c of snap.cards) {
      if (c.sync.deletedAt !== null) continue;
      const unvoidedReviews = (cardReviewsMap.get(c.id) ?? []).filter((r) => r.voidedAt === null);
      const card: SRSCard = {
        ...c.data,
        history: unvoidedReviews.slice(-60).map((r) => r.entry),
      };
      if (liveDeckIdSet.has(c.deckId)) {
        let deckList = liveCardsByDeck.get(c.deckId);
        if (!deckList) {
          deckList = [];
          liveCardsByDeck.set(c.deckId, deckList);
        }
        deckList.push(card);
      } else {
        orphanCardsList.push(card);
      }
    }

    const assembledDecks: Deck[] = liveDecks.map((d) => {
      const cardsInDeck = liveCardsByDeck.get(d.id) ?? [];
      const order = deckOrderMap.get(d.id);
      let orderedCards = cardsInDeck;
      if (order && order.length > 0) {
        const byId = new Map(cardsInDeck.map((c) => [c.id, c]));
        orderedCards = [];
        for (const cid of order) {
          const card = byId.get(cid);
          if (card) {
            orderedCards.push(card);
            byId.delete(cid);
          }
        }
        for (const rem of byId.values()) {
          orderedCards.push(rem);
        }
      }
      return {
        ...d.data,
        cards: orderedCards,
      };
    });

    const statsDays: Record<string, number> = {};
    for (const [day, count] of statsMap.entries()) {
      statsDays[day] = count;
    }

    data = {
      version: 1,
      folders: liveFolders,
      decks: assembledDecks,
      stats: { days: statsDays },
    };
  }

  // Load from backend
  try {
    const snap = await backend.loadAll();
    const isCompletelyEmpty =
      snap.folders.length === 0 &&
      snap.decks.length === 0 &&
      snap.cards.length === 0 &&
      !snap.meta.demoSeeded &&
      snap.meta.migrationStatus !== 'verified' &&
      snap.meta.migrationStatus !== 'confirmed';

    applySnapshot(snap);

    if (isCompletelyEmpty) {
      loadOutcome = 'fresh';
      if (opts.seedDemo) {
        const demo = createDemoDeck();
        const initialData: AppData = {
          version: 1,
          decks: [demo.deck],
          folders: demo.folders,
          stats: { days: {} },
        };
        data = initialData;
        queue.enqueue([{ store: 'meta', kind: 'put', record: { key: 'demoSeeded', value: true } }]);
        commitToQueue(initialData, true);
      }
    } else {
      loadOutcome = 'ok';
    }
  } catch (_err) {
    loadOutcome = 'failed';
    readOnly = true;
    readOnlyReason = 'load-failed';
    data = emptyData();
  }

  // Tab writer lock
  let lock: WriterLock | null = null;
  if (!readOnly) {
    const locksManager = opts.locks !== undefined ? opts.locks : defaultLocks();
    lock = await acquireWriterLock(locksManager);
    if (!lock.isWriter) {
      readOnly = true;
      readOnlyReason = 'other-tab';
      queue.pause();
    }
    lock.onPromoted(async () => {
      try {
        const snap = await backend.loadAll();
        applySnapshot(snap);
      } catch {
        /* ignore */
      }
      readOnly = false;
      readOnlyReason = undefined;
      queue.resume();
      emit({ type: 'status' });
      emit({ type: 'external-data' });
    });
  }

  // Page lifecycle flush handlers
  const win = opts.lifecycle?.window ?? (typeof window !== 'undefined' ? window : null);
  const doc = opts.lifecycle?.document ?? (typeof document !== 'undefined' ? document : null);

  const onPageHide = () => {
    if (!readOnly) void queue.flush();
  };
  const onVisibilityChange = () => {
    if (!readOnly && doc && doc.visibilityState === 'hidden') void queue.flush();
  };

  win?.addEventListener('pagehide', onPageHide);
  win?.addEventListener('beforeunload', onPageHide);
  doc?.addEventListener('visibilitychange', onVisibilityChange);

  function reconcileReviews(card: SRSCard, deckId: string, h: ReviewLogEntry[], nowTime: number, ops: DbOp[]) {
    let cardReviews = cardReviewsMap.get(card.id);
    if (!cardReviews) {
      cardReviews = [];
      cardReviewsMap.set(card.id, cardReviews);
    }
    const activeReviews = cardReviews.filter((r) => r.voidedAt === null);

    if (h.length === 0) {
      if (activeReviews.length > 0) {
        for (const r of activeReviews) {
          r.voidedAt = nowTime;
          ops.push({ store: 'reviewLog', kind: 'put', record: r });
        }
      }
    } else {
      const M = activeReviews.length;
      const K = Math.min(M, 60);
      if (h.length < K) {
        const diff = K - h.length;
        for (let i = 0; i < diff; i++) {
          const undone = activeReviews.pop();
          if (undone) {
            undone.voidedAt = nowTime;
            ops.push({ store: 'reviewLog', kind: 'put', record: undone });
          }
        }
      } else if (activeReviews.length > 0) {
        const lastActive = activeReviews[activeReviews.length - 1];
        const lastH = h[h.length - 1];
        if (lastActive.entry.t === lastH.t && lastActive.entry.r === lastH.r) {
          // Up to date, no new review
        } else if (activeReviews.length >= 2 && activeReviews[activeReviews.length - 2].entry.t === lastH.t && activeReviews[activeReviews.length - 2].entry.r === lastH.r) {
          // The last active review was undone
          const undone = activeReviews.pop();
          if (undone) {
            undone.voidedAt = nowTime;
            ops.push({ store: 'reviewLog', kind: 'put', record: undone });
          }
        } else {
          // New review(s) added
          const lastActiveIdx = h.findIndex((e) => e.t === lastActive.entry.t && e.r === lastActive.entry.r);
          const newEntries = lastActiveIdx >= 0 ? h.slice(lastActiveIdx + 1) : [lastH];
          for (const entry of newEntries) {
            const seq = (cardReviews[cardReviews.length - 1]?.seq ?? 0) + 1;
            const rRec: ReviewRecord = {
              id: uid(),
              cardId: card.id,
              deckId,
              seq,
              t: entry.t,
              r: entry.r,
              ivl: entry.ivl,
              ef: entry.ef,
              s: entry.s,
              entry,
              createdAt: nowTime,
              deviceId,
              voidedAt: null,
            };
            cardReviews.push(rRec);
            allReviewRecords.set(rRec.id, rRec);
            ops.push({ store: 'reviewLog', kind: 'add', record: rRec });
          }
        }
      } else {
        // All entries in h are new
        for (const entry of h) {
          const seq = (cardReviews[cardReviews.length - 1]?.seq ?? 0) + 1;
          const rRec: ReviewRecord = {
            id: uid(),
            cardId: card.id,
            deckId,
            seq,
            t: entry.t,
            r: entry.r,
            ivl: entry.ivl,
            ef: entry.ef,
            s: entry.s,
            entry,
            createdAt: nowTime,
            deviceId,
            voidedAt: null,
          };
          cardReviews.push(rRec);
          allReviewRecords.set(rRec.id, rRec);
          ops.push({ store: 'reviewLog', kind: 'add', record: rRec });
        }
      }
    }
  }

  function processCard(card: SRSCard, deckId: string, nowTime: number, ops: DbOp[], forceNew = false) {
    const { history, ...cardData } = card;
    const prevCardRec = cardRecords.get(card.id);
    let sync: SyncFields;
    if (!prevCardRec || forceNew || prevCardRec.sync.deletedAt !== null || prevCardRec.deckId !== deckId || !isEqual(prevCardRec.data, cardData)) {
      sync = { updatedAt: nowTime, deletedAt: null, deviceId };
    } else {
      sync = prevCardRec.sync;
    }
    const rec: CardRecord = { id: card.id, deckId, data: cardData, sync };
    cardRecords.set(card.id, rec);
    if (!prevCardRec || sync.updatedAt === nowTime) {
      ops.push({ store: 'cards', kind: 'put', record: rec });
    }
    reconcileReviews(card, deckId, history ?? [], nowTime, ops);
  }

  function commitToQueue(next: AppData, forceNew = false): boolean {
    const nowTime = getNow();
    const ops: DbOp[] = [];
    const prevData = data;

    // 1. Check duplicate card IDs across multiple decks
    if (next.decks.length > 1) {
      let duplicateFixed = false;
      const seenCardIds = new Set<string>();
      const cleanDecks = next.decks.map((deck) => {
        let cardsChanged = false;
        const cleanCards = deck.cards.map((card) => {
          if (seenCardIds.has(card.id)) {
            duplicateFixed = true;
            cardsChanged = true;
            return { ...card, id: uid() };
          }
          seenCardIds.add(card.id);
          return card;
        });
        return cardsChanged ? { ...deck, cards: cleanCards } : deck;
      });

      if (duplicateFixed) {
        next = { ...next, decks: cleanDecks };
        emit({ type: 'external-data' });
      }
    }

    // 2. Folders
    const nextFolders = next.folders ?? [];
    if (forceNew || next.folders !== prevData.folders) {
      const nextFolderIds = new Set<string>();
      nextFolders.forEach((folder, idx) => {
        nextFolderIds.add(folder.id);
        const prevRec = folderRecords.get(folder.id);
        let sync: SyncFields;
        if (!prevRec || forceNew || prevRec.sync.deletedAt !== null || !isEqual(prevRec.data, folder)) {
          sync = { updatedAt: nowTime, deletedAt: null, deviceId };
        } else {
          sync = prevRec.sync;
        }
        const rec: FolderRecord = { id: folder.id, data: folder, order: idx, sync };
        folderRecords.set(folder.id, rec);
        if (!prevRec || prevRec.order !== idx || sync.updatedAt === nowTime) {
          ops.push({ store: 'folders', kind: 'put', record: rec });
        }
      });

      for (const [fid, rec] of folderRecords.entries()) {
        if (!nextFolderIds.has(fid) && rec.sync.deletedAt === null) {
          rec.sync = { updatedAt: nowTime, deletedAt: nowTime, deviceId };
          ops.push({ store: 'folders', kind: 'put', record: rec });
        }
      }
    }

    // 3. Decks & card ordering & cards
    const prevDeckMap = new Map(prevData.decks.map((d) => [d.id, d]));
    const nextDeckIds = new Set<string>();

    next.decks.forEach((deck, idx) => {
      nextDeckIds.add(deck.id);
      const prevDeck = prevDeckMap.get(deck.id);
      const { cards, ...deckData } = deck;

      // Deck record
      if (forceNew || !prevDeck || deck !== prevDeck) {
        const prevRec = deckRecords.get(deck.id);
        let sync: SyncFields;
        if (!prevRec || forceNew || prevRec.sync.deletedAt !== null || !isEqual(prevRec.data, deckData)) {
          sync = { updatedAt: nowTime, deletedAt: null, deviceId };
        } else {
          sync = prevRec.sync;
        }
        const rec: DeckRecord = { id: deck.id, data: deckData, order: idx, sync };
        deckRecords.set(deck.id, rec);
        if (!prevRec || prevRec.order !== idx || sync.updatedAt === nowTime) {
          ops.push({ store: 'decks', kind: 'put', record: rec });
        }

        // Card order
        const cardIds = cards.map((c) => c.id);
        const prevOrder = deckOrderMap.get(deck.id);
        if (!prevOrder || prevOrder.length !== cardIds.length || !cardIds.every((id, i) => id === prevOrder[i])) {
          deckOrderMap.set(deck.id, cardIds);
          ops.push({ store: 'deckOrder', kind: 'put', record: { deckId: deck.id, cardIds } });
        }
      }

      // Cards within deck
      if (forceNew || !prevDeck) {
        for (const card of cards) {
          processCard(card, deck.id, nowTime, ops, forceNew);
        }
      } else if (cards !== prevDeck.cards) {
        let sameIds = cards.length === prevDeck.cards.length;
        if (sameIds) {
          for (let i = 0; i < cards.length; i++) {
            if (cards[i].id !== prevDeck.cards[i].id) {
              sameIds = false;
              break;
            }
          }
        }

        if (sameIds) {
          for (let i = 0; i < cards.length; i++) {
            const card = cards[i];
            const prevCard = prevDeck.cards[i];
            if (card === prevCard) continue;
            processCard(card, deck.id, nowTime, ops);
          }
        } else {
          const currentCardIds = new Set<string>();
          for (const card of cards) {
            currentCardIds.add(card.id);
            processCard(card, deck.id, nowTime, ops);
          }
          // Tombstone cards removed from this deck
          for (const prevCard of prevDeck.cards) {
            if (!currentCardIds.has(prevCard.id)) {
              const cardRec = cardRecords.get(prevCard.id);
              if (cardRec && cardRec.sync.deletedAt === null) {
                cardRec.sync = { updatedAt: nowTime, deletedAt: nowTime, deviceId };
                ops.push({ store: 'cards', kind: 'put', record: cardRec });
              }
            }
          }
        }
      }
    });

    // Tombstone deleted decks and all their cards
    for (const [did, rec] of deckRecords.entries()) {
      if (!nextDeckIds.has(did) && rec.sync.deletedAt === null) {
        rec.sync = { updatedAt: nowTime, deletedAt: nowTime, deviceId };
        ops.push({ store: 'decks', kind: 'put', record: rec });
        for (const cardRec of cardRecords.values()) {
          if (cardRec.deckId === did && cardRec.sync.deletedAt === null) {
            cardRec.sync = { updatedAt: nowTime, deletedAt: nowTime, deviceId };
            ops.push({ store: 'cards', kind: 'put', record: cardRec });
          }
        }
      }
    }

    // 4. Stats
    if (forceNew || next.stats !== prevData.stats) {
      for (const [day, count] of Object.entries(next.stats.days)) {
        if (statsMap.get(day) !== count) {
          statsMap.set(day, count);
          ops.push({ store: 'stats', kind: 'put', record: { day, count } });
        }
      }
      for (const day of Array.from(statsMap.keys())) {
        if (!(day in next.stats.days)) {
          statsMap.delete(day);
          ops.push({ store: 'stats', kind: 'delete', key: day });
        }
      }
    }

    data = next;
    if (ops.length > 0) {
      queue.enqueue(ops);
      emit({ type: 'change' });
    }
    return true;
  }

  const readers = readersFor(() => data);

  const repo: IdbRepository = {
    getStatus(): RepoStatus & { orphanCards?: number } {
      const qState = queue.getState();
      return {
        backend: 'indexeddb',
        load: loadOutcome,
        readOnly,
        readOnlyReason,
        saveError: qState.saveError,
        errorKind: qState.errorKind,
        pending: qState.pending,
        quarantineKey: undefined,
        orphanCards: orphanCardsList.length,
      };
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getData: () => data,
    ...readers,
    getReviewLog(_deckId: string, cardId: string): ReviewLogEntry[] {
      const list = cardReviewsMap.get(cardId) ?? [];
      return list.filter((r) => r.voidedAt === null).map((r) => r.entry);
    },
    getOrphanCards: () => [...orphanCardsList],
    getSetting(key: string): string | null {
      return settingsMap.get(key) ?? null;
    },
    getAllSettings(): Record<string, string> {
      return Object.fromEntries(settingsMap.entries());
    },
    setSetting(key: string, value: string | null): void {
      if (readOnly) return;
      const prev = settingsMap.get(key) ?? null;
      if (prev === value) return;
      if (value === null) {
        settingsMap.delete(key);
        queue.enqueue([{ store: 'settings', kind: 'delete', key }]);
      } else {
        settingsMap.set(key, value);
        queue.enqueue([{ store: 'settings', kind: 'put', record: { key, value } }]);
      }
      mirrorBootPref(key, value);
      if (
        key.startsWith('recall.global.') ||
        key.startsWith('recall.fsrs.') ||
        key.startsWith('recall.deck.')
      ) {
        emit({ type: 'change' });
      }
    },
    commit(next: AppData): boolean {
      if (readOnly) return false;
      if (next === data) return true;
      return commitToQueue(next);
    },
    async flush(): Promise<boolean> {
      if (readOnly) return true;
      return queue.flush();
    },
    async refresh(): Promise<void> {
      try {
        const snap = await backend.loadAll();
        applySnapshot(snap);
        emit({ type: 'external-data' });
      } catch {
        /* ignore */
      }
    },
    dispose() {
      queue.dispose();
      lock?.release();
      win?.removeEventListener('pagehide', onPageHide);
      win?.removeEventListener('beforeunload', onPageHide);
      doc?.removeEventListener('visibilitychange', onVisibilityChange);
      listeners.clear();
    },
  };

  return repo;
}
