import {
  compareHLCString,
  createHLC,
  formatHLC,
  parseHLC,
  receiveHLC,
  tickHLC,
} from './hlc';
import { projectCardScheduling, sortReviewLogs } from './replay';
import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncMergeResult,
  SyncState,
} from './types';

/**
 * Creates a clean, empty in-memory replica state.
 */
export function createEmptyState(nodeId: string, wallTime: number = Date.now()): SyncState {
  const clock = createHLC(nodeId, wallTime, 0);
  const hlcStr = formatHLC(clock);
  return {
    nodeId,
    clock,
    cursor: { hlc: hlcStr, wallTime },
    folders: new Map(),
    decks: new Map(),
    cards: new Map(),
    reviewLogs: new Map(),
  };
}

/**
 * Returns the higher of two HLC strings.
 */
export function maxHLC(a: string, b: string): string {
  return compareHLCString(a, b) >= 0 ? a : b;
}

/**
 * Generic tombstone resolution between local and remote records.
 */
function resolveTombstone(
  localDeleted: boolean,
  localDeletedAt: string | undefined,
  localActiveTime: string,
  remoteDeleted: boolean,
  remoteDeletedAt: string | undefined,
  remoteActiveTime: string,
): { deleted: boolean; deletedAt?: string } {
  if (localDeleted && remoteDeleted) {
    const delA = localDeletedAt ?? localActiveTime;
    const delB = remoteDeletedAt ?? remoteActiveTime;
    return { deleted: true, deletedAt: maxHLC(delA, delB) };
  }

  if (!localDeleted && !remoteDeleted) {
    return { deleted: false, deletedAt: undefined };
  }

  // One is deleted, one is active
  const isLocalDeleted = localDeleted;
  const delTime = isLocalDeleted
    ? (localDeletedAt ?? localActiveTime)
    : (remoteDeletedAt ?? remoteActiveTime);
  const activeTime = isLocalDeleted ? remoteActiveTime : localActiveTime;

  // If the active edit is strictly newer than the deletion, it resurrects the record!
  if (compareHLCString(activeTime, delTime) > 0) {
    return { deleted: false, deletedAt: undefined };
  }

  // Otherwise, deletion wins (including deterministic tie)
  return { deleted: true, deletedAt: delTime };
}

/**
 * Merges two versions of a card using Domain-Decoupled LWW and Review Replay.
 */
export function mergeCard(local: SyncCardRecord, remote: SyncCardRecord): SyncCardRecord {
  if (local.id !== remote.id) {
    throw new Error(`Cannot merge cards with differing IDs: '${local.id}' vs '${remote.id}'`);
  }

  // Content domain (front, back, tags, deckId)
  const contentCmp = compareHLCString(local.contentUpdatedAt, remote.contentUpdatedAt);
  const contentWinner =
    contentCmp > 0
      ? local
      : contentCmp < 0
        ? remote
        : local.front.localeCompare(remote.front) >= 0
          ? local
          : remote;

  // Flags domain (starred, hidden)
  const flagsCmp = compareHLCString(local.flagsUpdatedAt, remote.flagsUpdatedAt);
  const flagsWinner =
    flagsCmp > 0
      ? local
      : flagsCmp < 0
        ? remote
        : (local.starred ? 1 : 0) >= (remote.starred ? 1 : 0)
          ? local
          : remote;

  // Scheduling state: keep higher lastReviewed / reps baseline (projectCardScheduling refines this)
  let schedWinner = local;
  const localLast = local.lastReviewed ?? 0;
  const remoteLast = remote.lastReviewed ?? 0;
  if (remoteLast > localLast) {
    schedWinner = remote;
  } else if (remoteLast === localLast) {
    if (remote.reps > local.reps) {
      schedWinner = remote;
    } else if (remote.reps === local.reps) {
      if (remote.lapses > local.lapses) {
        schedWinner = remote;
      } else if (remote.lapses === local.lapses) {
        if (remote.interval > local.interval) {
          schedWinner = remote;
        } else if (remote.interval === local.interval) {
          if (remote.state.localeCompare(local.state) > 0) {
            schedWinner = remote;
          }
        }
      }
    }
  }

  // Tombstones
  const localActiveTime = maxHLC(
    local.updatedAt,
    maxHLC(local.contentUpdatedAt, local.flagsUpdatedAt),
  );
  const remoteActiveTime = maxHLC(
    remote.updatedAt,
    maxHLC(remote.contentUpdatedAt, remote.flagsUpdatedAt),
  );
  const tombstone = resolveTombstone(
    local.deleted,
    local.deletedAt,
    localActiveTime,
    remote.deleted,
    remote.deletedAt,
    remoteActiveTime,
  );

  const overallUpdatedAt = maxHLC(local.updatedAt, remote.updatedAt);

  return {
    id: local.id,
    deckId: contentWinner.deckId,
    updatedAt: overallUpdatedAt,
    deleted: tombstone.deleted,
    deletedAt: tombstone.deletedAt,

    front: contentWinner.front,
    back: contentWinner.back,
    tags: contentWinner.tags,
    imageUrl: contentWinner.imageUrl,
    answerImageUrl: contentWinner.answerImageUrl,
    questionImageUrl: contentWinner.questionImageUrl,
    contentUpdatedAt: contentWinner.contentUpdatedAt,

    starred: flagsWinner.starred,
    hidden: flagsWinner.hidden,
    flagsUpdatedAt: flagsWinner.flagsUpdatedAt,

    testMisses: Math.max(local.testMisses ?? 0, remote.testMisses ?? 0),
    gameMisses: Math.max(local.gameMisses ?? 0, remote.gameMisses ?? 0),

    reps: schedWinner.reps,
    interval: schedWinner.interval,
    easeFactor: schedWinner.easeFactor,
    dueDate: schedWinner.dueDate,
    state: schedWinner.state,
    step: schedWinner.step,
    dueAt: schedWinner.dueAt,
    relearning: schedWinner.relearning,
    lapses: schedWinner.lapses,
    lastReviewed: schedWinner.lastReviewed,
    lastReplayedReviewId: schedWinner.lastReplayedReviewId,
  };
}

function mergeMatchScores(
  local?: import('../../types').MatchScore[],
  remote?: import('../../types').MatchScore[],
): import('../../types').MatchScore[] | undefined {
  if (!local && !remote) return undefined;
  const combined = [...(local ?? []), ...(remote ?? [])];
  const seen = new Set<string>();
  const unique: import('../../types').MatchScore[] = [];
  for (const s of combined) {
    const k = `${s.ms}-${s.at}-${s.pairs}`;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(s);
    }
  }
  unique.sort((a, b) => a.ms - b.ms);
  return unique.slice(0, 10);
}

/**
 * Merges two versions of a deck using per-field and per-key settings LWW.
 */
export function mergeDeck(local: SyncDeckRecord, remote: SyncDeckRecord): SyncDeckRecord {
  if (local.id !== remote.id) {
    throw new Error(`Cannot merge decks with differing IDs: '${local.id}' vs '${remote.id}'`);
  }

  const nameWinner =
    compareHLCString(local.nameUpdatedAt, remote.nameUpdatedAt) >= 0 ? local : remote;
  const folderWinner =
    compareHLCString(local.folderIdUpdatedAt, remote.folderIdUpdatedAt) >= 0 ? local : remote;

  // Settings per-key LWW
  const newPerDayWinner =
    compareHLCString(
      local.settings.newPerDayUpdatedAt,
      remote.settings.newPerDayUpdatedAt,
    ) >= 0
      ? local
      : remote;

  const reviewsPerDayWinner =
    compareHLCString(
      local.settings.reviewsPerDayUpdatedAt,
      remote.settings.reviewsPerDayUpdatedAt,
    ) >= 0
      ? local
      : remote;

  const localActiveTime = maxHLC(
    local.updatedAt,
    maxHLC(
      maxHLC(local.nameUpdatedAt, local.folderIdUpdatedAt),
      maxHLC(local.settings.newPerDayUpdatedAt, local.settings.reviewsPerDayUpdatedAt),
    ),
  );
  const remoteActiveTime = maxHLC(
    remote.updatedAt,
    maxHLC(
      maxHLC(remote.nameUpdatedAt, remote.folderIdUpdatedAt),
      maxHLC(remote.settings.newPerDayUpdatedAt, remote.settings.reviewsPerDayUpdatedAt),
    ),
  );

  const tombstone = resolveTombstone(
    local.deleted,
    local.deletedAt,
    localActiveTime,
    remote.deleted,
    remote.deletedAt,
    remoteActiveTime,
  );

  const overallUpdatedAt = maxHLC(local.updatedAt, remote.updatedAt);

  return {
    id: local.id,
    updatedAt: overallUpdatedAt,
    deleted: tombstone.deleted,
    deletedAt: tombstone.deletedAt,
    name: nameWinner.name,
    nameUpdatedAt: nameWinner.nameUpdatedAt,
    title: nameWinner.title,
    description: nameWinner.description,
    folderId: folderWinner.folderId,
    folderIdUpdatedAt: folderWinner.folderIdUpdatedAt,
    settings: {
      newPerDay: newPerDayWinner.settings.newPerDay,
      newPerDayUpdatedAt: newPerDayWinner.settings.newPerDayUpdatedAt,
      reviewsPerDay: reviewsPerDayWinner.settings.reviewsPerDay,
      reviewsPerDayUpdatedAt: reviewsPerDayWinner.settings.reviewsPerDayUpdatedAt,
    },
    matchScores: mergeMatchScores(local.matchScores, remote.matchScores),
  };
}

/**
 * Merges two versions of a folder.
 */
export function mergeFolder(local: SyncFolderRecord, remote: SyncFolderRecord): SyncFolderRecord {
  if (local.id !== remote.id) {
    throw new Error(`Cannot merge folders with differing IDs: '${local.id}' vs '${remote.id}'`);
  }

  const nameWinner =
    compareHLCString(local.nameUpdatedAt, remote.nameUpdatedAt) >= 0 ? local : remote;

  // Settings per-key LWW (newPerDay and examDate)
  let mergedSettings = local.settings;
  if (local.settings && remote.settings) {
    const sLocal = local.settings;
    const sRemote = remote.settings;
    const localNewTime = sLocal.newPerDayUpdatedAt ?? local.updatedAt;
    const remoteNewTime = sRemote.newPerDayUpdatedAt ?? remote.updatedAt;
    const sWinner = compareHLCString(localNewTime, remoteNewTime) >= 0 ? sLocal : sRemote;

    const localExamTime = sLocal.examDateUpdatedAt ?? local.updatedAt;
    const remoteExamTime = sRemote.examDateUpdatedAt ?? remote.updatedAt;
    const examWinner = compareHLCString(localExamTime, remoteExamTime) >= 0 ? sLocal : sRemote;

    mergedSettings = {
      newPerDay: sWinner.newPerDay,
      newPerDayUpdatedAt: sWinner.newPerDayUpdatedAt,
      examDate: examWinner.examDate,
      examDateUpdatedAt: examWinner.examDateUpdatedAt,
    };
  } else if (remote.settings) {
    mergedSettings = remote.settings;
  }

  const localActiveTime = maxHLC(local.updatedAt, local.nameUpdatedAt);
  const remoteActiveTime = maxHLC(remote.updatedAt, remote.nameUpdatedAt);
  const tombstone = resolveTombstone(
    local.deleted,
    local.deletedAt,
    localActiveTime,
    remote.deleted,
    remote.deletedAt,
    remoteActiveTime,
  );

  const overallUpdatedAt = maxHLC(local.updatedAt, remote.updatedAt);

  return {
    id: local.id,
    updatedAt: overallUpdatedAt,
    deleted: tombstone.deleted,
    deletedAt: tombstone.deletedAt,
    name: nameWinner.name,
    nameUpdatedAt: nameWinner.nameUpdatedAt,
    description: nameWinner.description,
    color: nameWinner.color,
    settings: mergedSettings,
  };
}

/**
 * Computes a delta changeset of changes that occurred strictly after `sinceCursor`.
 */
export function computeChangeset(state: SyncState, sinceCursor?: SyncCursor): SyncChangeset {
  const cutoffHlc = sinceCursor?.hlc ?? '';

  const isAfterCursor = (updatedAt: string, syncedAt?: string) => {
    if (cutoffHlc === '') return true;
    const mark = maxHLC(updatedAt, syncedAt ?? '');
    return compareHLCString(mark, cutoffHlc) > 0;
  };

  const folders = Array.from(state.folders.values()).filter((f) =>
    isAfterCursor(f.updatedAt, f.syncedAt),
  );
  const decks = Array.from(state.decks.values()).filter((d) =>
    isAfterCursor(d.updatedAt, d.syncedAt),
  );
  const cards = Array.from(state.cards.values()).filter((c) =>
    isAfterCursor(c.updatedAt, c.syncedAt),
  );
  const reviewLogs = Array.from(state.reviewLogs.values()).filter((l) =>
    isAfterCursor(l.hlc, l.syncedAt),
  );

  return {
    schemaVersion: 1,
    clientCursor: { ...state.cursor },
    folders,
    decks,
    cards,
    reviewLogs,
  };
}

/**
 * Pure combination of two changesets A and B (A ⊕ B).
 */
export function mergeChangesets(a: SyncChangeset, b: SyncChangeset): SyncChangeset {
  const foldersMap = new Map<string, SyncFolderRecord>();
  for (const f of a.folders) {
    const existing = foldersMap.get(f.id);
    foldersMap.set(f.id, existing ? mergeFolder(existing, f) : mergeFolder(f, f));
  }
  for (const f of b.folders) {
    const existing = foldersMap.get(f.id);
    foldersMap.set(f.id, existing ? mergeFolder(existing, f) : mergeFolder(f, f));
  }

  const decksMap = new Map<string, SyncDeckRecord>();
  for (const d of a.decks) {
    const existing = decksMap.get(d.id);
    decksMap.set(d.id, existing ? mergeDeck(existing, d) : mergeDeck(d, d));
  }
  for (const d of b.decks) {
    const existing = decksMap.get(d.id);
    decksMap.set(d.id, existing ? mergeDeck(existing, d) : mergeDeck(d, d));
  }

  const cardsMap = new Map<string, SyncCardRecord>();
  for (const c of a.cards) {
    const existing = cardsMap.get(c.id);
    cardsMap.set(c.id, existing ? mergeCard(existing, c) : mergeCard(c, c));
  }
  for (const c of b.cards) {
    const existing = cardsMap.get(c.id);
    cardsMap.set(c.id, existing ? mergeCard(existing, c) : mergeCard(c, c));
  }

  const logsDeduped = sortReviewLogs([...a.reviewLogs, ...b.reviewLogs]);

  const maxCursorHlc = maxHLC(a.clientCursor.hlc, b.clientCursor.hlc);
  const maxCursorTime = Math.max(a.clientCursor.wallTime, b.clientCursor.wallTime);

  return {
    schemaVersion: 1,
    clientCursor: { hlc: maxCursorHlc, wallTime: maxCursorTime },
    folders: Array.from(foldersMap.values()),
    decks: Array.from(decksMap.values()),
    cards: Array.from(cardsMap.values()),
    reviewLogs: logsDeduped,
  };
}

/**
 * Purely applies an incoming changeset to a replica state.
 * Returns a new updated state, re-projects card scheduling from newly merged logs,
 * and resurrects decks if active cards were added after deck deletion.
 */
export function applyChangeset(
  localState: SyncState,
  incoming: SyncChangeset,
  wallTime: number = Date.now(),
): SyncMergeResult {
  // Advance logical clock
  let clock = localState.clock;
  try {
    let highestRemoteHlc = incoming.serverCursor?.hlc ?? incoming.clientCursor.hlc;
    for (const f of incoming.folders) {
      if (f.updatedAt) highestRemoteHlc = maxHLC(highestRemoteHlc, f.updatedAt);
    }
    for (const d of incoming.decks) {
      if (d.updatedAt) highestRemoteHlc = maxHLC(highestRemoteHlc, d.updatedAt);
      if (d.nameUpdatedAt) highestRemoteHlc = maxHLC(highestRemoteHlc, d.nameUpdatedAt);
    }
    for (const c of incoming.cards) {
      if (c.updatedAt) highestRemoteHlc = maxHLC(highestRemoteHlc, c.updatedAt);
      if (c.contentUpdatedAt) highestRemoteHlc = maxHLC(highestRemoteHlc, c.contentUpdatedAt);
    }
    for (const l of incoming.reviewLogs) {
      if (l.hlc) highestRemoteHlc = maxHLC(highestRemoteHlc, l.hlc);
    }
    const remoteHLC = parseHLC(highestRemoteHlc);
    clock = receiveHLC(clock, remoteHLC, wallTime);
  } catch {
    // If remote cursor could not be parsed as HLC, tick locally
    clock = tickHLC(clock, wallTime);
  }

  const ingestHlc = formatHLC(clock);

  // Clone collections
  const folders = new Map(localState.folders);
  const decks = new Map(localState.decks);
  const cards = new Map(localState.cards);
  const reviewLogs = new Map(localState.reviewLogs);

  let appliedFolders = 0;
  let appliedDecks = 0;
  let appliedCards = 0;
  let appliedLogs = 0;
  let cardsReplayed = 0;
  let resurrectedDecks = 0;

  // 1. Merge Folders
  for (const incomingFolder of incoming.folders) {
    const localFolder = folders.get(incomingFolder.id);
    if (!localFolder) {
      const normalized = mergeFolder(incomingFolder, incomingFolder);
      folders.set(incomingFolder.id, { ...normalized, syncedAt: ingestHlc });
      appliedFolders++;
    } else {
      const merged = mergeFolder(localFolder, incomingFolder);
      if (
        merged.updatedAt !== localFolder.updatedAt ||
        merged.deleted !== localFolder.deleted ||
        merged.nameUpdatedAt !== localFolder.nameUpdatedAt
      ) {
        folders.set(incomingFolder.id, { ...merged, syncedAt: ingestHlc });
        appliedFolders++;
      }
    }
  }

  // 2. Merge Decks
  for (const incomingDeck of incoming.decks) {
    const localDeck = decks.get(incomingDeck.id);
    if (!localDeck) {
      const normalized = mergeDeck(incomingDeck, incomingDeck);
      decks.set(incomingDeck.id, { ...normalized, syncedAt: ingestHlc });
      appliedDecks++;
    } else {
      const merged = mergeDeck(localDeck, incomingDeck);
      if (
        merged.updatedAt !== localDeck.updatedAt ||
        merged.deleted !== localDeck.deleted ||
        merged.nameUpdatedAt !== localDeck.nameUpdatedAt ||
        merged.folderIdUpdatedAt !== localDeck.folderIdUpdatedAt ||
        merged.settings.newPerDayUpdatedAt !== localDeck.settings.newPerDayUpdatedAt ||
        merged.settings.reviewsPerDayUpdatedAt !== localDeck.settings.reviewsPerDayUpdatedAt
      ) {
        decks.set(incomingDeck.id, { ...merged, syncedAt: ingestHlc });
        appliedDecks++;
      }
    }
  }

  // 3. Merge Review Logs (track which cards gained new logs)
  const cardsWithNewLogs = new Set<string>();
  for (const log of incoming.reviewLogs) {
    if (!reviewLogs.has(log.id)) {
      reviewLogs.set(log.id, { ...log, syncedAt: ingestHlc });
      cardsWithNewLogs.add(log.cardId);
      appliedLogs++;
    }
  }

  // 4. Merge Cards
  for (const incomingCard of incoming.cards) {
    const localCard = cards.get(incomingCard.id);
    if (!localCard) {
      const normalized = mergeCard(incomingCard, incomingCard);
      cards.set(incomingCard.id, { ...normalized, syncedAt: ingestHlc });
      appliedCards++;
      for (const log of reviewLogs.values()) {
        if (log.cardId === incomingCard.id) {
          cardsWithNewLogs.add(incomingCard.id);
          break;
        }
      }
    } else {
      const merged = mergeCard(localCard, incomingCard);
      if (
        merged.updatedAt !== localCard.updatedAt ||
        merged.contentUpdatedAt !== localCard.contentUpdatedAt ||
        merged.flagsUpdatedAt !== localCard.flagsUpdatedAt ||
        merged.deleted !== localCard.deleted ||
        merged.lastReplayedReviewId !== localCard.lastReplayedReviewId
      ) {
        cards.set(incomingCard.id, { ...merged, syncedAt: ingestHlc });
        appliedCards++;
      }
    }
  }

  // 5. Review Log Scheduling Re-Projection
  const allLogsList = Array.from(reviewLogs.values());
  for (const cardId of cardsWithNewLogs) {
    const card = cards.get(cardId);
    if (card) {
      const projected = projectCardScheduling(card, allLogsList);
      cards.set(cardId, { ...projected, syncedAt: ingestHlc });
      cardsReplayed++;
    }
  }

  // 6. Zero Content Loss: Orphan Protection & Deck Resurrection
  // If an active card exists in a deck marked deleted, and the card was created or updated
  // after the deck's deletion, the deck is resurrected!
  for (const card of cards.values()) {
    if (!card.deleted) {
      const deck = decks.get(card.deckId);
      if (deck && deck.deleted) {
        const deckDeletedAt = deck.deletedAt ?? deck.updatedAt;
        if (compareHLCString(card.contentUpdatedAt, deckDeletedAt) > 0) {
          clock = tickHLC(clock, wallTime);
          const resurrectionHlc = formatHLC(clock);
          const resurrectedDeck: SyncDeckRecord = {
            ...deck,
            deleted: false,
            deletedAt: undefined,
            updatedAt: resurrectionHlc,
            syncedAt: resurrectionHlc,
          };
          decks.set(deck.id, resurrectedDeck);
          resurrectedDecks++;
        }
      }
    }
  }

  // 7. Update cursor
  const nextCursorHlc = formatHLC(clock);
  const nextCursor: SyncCursor = {
    hlc: nextCursorHlc,
    wallTime,
  };

  const nextState: SyncState = {
    nodeId: localState.nodeId,
    clock,
    cursor: nextCursor,
    folders,
    decks,
    cards,
    reviewLogs,
  };

  return {
    state: nextState,
    changeset: incoming,
    appliedCounts: {
      folders: appliedFolders,
      decks: appliedDecks,
      cards: appliedCards,
      reviewLogs: appliedLogs,
      cardsReplayed,
      resurrectedDecks,
    },
  };
}
