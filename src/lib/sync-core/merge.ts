import {
  compareHLCString,
  createHLC,
  formatHLC,
  parseHLC,
  receiveHLC,
  tickHLC,
} from './hlc';
import { projectCardScheduling, sortReviewLogs } from './replay';
import { MAX_INTERVAL } from '../sm2';
import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncDeckSettingsRecord,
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
 * Stateless check for scheduling that real reviews cannot produce (interval pinned at the
 * 100-year cap or an absurd ease factor). Used where review logs are not available, e.g. on
 * the server, so corrupted copies never win a merge against sane ones.
 */
export function hasInflatedScheduling(card: Pick<SyncCardRecord, 'interval' | 'easeFactor'>): boolean {
  return card.interval >= MAX_INTERVAL || card.easeFactor > 10;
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

  // Scheduling state: keep higher milestone (lastReviewed or resetAt)
  let schedWinner = local;
  const localLast = Math.max(local.lastReviewed ?? 0, local.resetAt ?? 0);
  const remoteLast = Math.max(remote.lastReviewed ?? 0, remote.resetAt ?? 0);
  const mergedResetAt = Math.max(local.resetAt ?? 0, remote.resetAt ?? 0) || undefined;
  const localInflated = hasInflatedScheduling(local);
  const remoteInflated = hasInflatedScheduling(remote);
  if (localInflated !== remoteInflated) {
    // Never let state produced by the old double-replay bug overwrite a sane copy.
    schedWinner = localInflated ? remote : local;
  } else if (remoteLast > localLast) {
    schedWinner = remote;
  } else if (localLast > remoteLast) {
    schedWinner = local;
  } else if (remoteLast === localLast) {
    // Both copies have the same latest review milestone.
    // If one copy has FSRS scheduling and the other is unported legacy, FSRS copy wins scheduling.
    if (Boolean(remote.fsrs) !== Boolean(local.fsrs)) {
      schedWinner = remote.fsrs ? remote : local;
    } else {
      // Compare updatedAt HLC: the copy edited/rescheduled/ported more recently wins.
      const hlcCmp = compareHLCString(remote.updatedAt, local.updatedAt);
      if (hlcCmp > 0) {
        schedWinner = remote;
      } else if (hlcCmp < 0) {
        schedWinner = local;
      } else {
        // HLC timestamps are identical: tie-break deterministically (strictly commutative)
        if (remote.reps !== local.reps) {
          schedWinner = remote.reps > local.reps ? remote : local;
        } else if (remote.lapses !== local.lapses) {
          schedWinner = remote.lapses > local.lapses ? remote : local;
        } else if (remote.interval !== local.interval) {
          schedWinner = remote.interval > local.interval ? remote : local;
        } else if (remote.state.localeCompare(local.state) !== 0) {
          schedWinner = remote.state.localeCompare(local.state) > 0 ? remote : local;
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
  const isResetState = schedWinner.resetAt !== undefined && schedWinner.lastReviewed === undefined;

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

    testMisses: isResetState
      ? (schedWinner.testMisses ?? 0)
      : Math.max(local.testMisses ?? 0, remote.testMisses ?? 0),
    gameMisses: isResetState
      ? (schedWinner.gameMisses ?? 0)
      : Math.max(local.gameMisses ?? 0, remote.gameMisses ?? 0),

    reps: schedWinner.reps,
    interval: schedWinner.interval,
    easeFactor: schedWinner.easeFactor,
    dueDate: schedWinner.dueDate,
    state: schedWinner.state,
    step: schedWinner.step,
    dueAt: schedWinner.dueAt,
    relearning: Boolean(schedWinner.relearning),
    lapses: schedWinner.lapses,
    lastReviewed: schedWinner.lastReviewed,
    resetAt: mergedResetAt,
    lastReplayedReviewId: schedWinner.lastReplayedReviewId,

    fsrs: isResetState
      ? undefined
      : (() => {
      let winner = schedWinner.fsrs ?? local.fsrs ?? remote.fsrs;
      if (local.fsrs && remote.fsrs) {
        const localFsrsTime = local.fsrs.lastReview ?? 0;
        const remoteFsrsTime = remote.fsrs.lastReview ?? 0;
        if (remoteFsrsTime > localFsrsTime) {
          winner = remote.fsrs;
        } else if (localFsrsTime > remoteFsrsTime) {
          winner = local.fsrs;
        } else if (remote.fsrs.reps !== local.fsrs.reps) {
          winner = remote.fsrs.reps > local.fsrs.reps ? remote.fsrs : local.fsrs;
        } else {
          winner = compareHLCString(remote.updatedAt, local.updatedAt) > 0 ? remote.fsrs : local.fsrs;
        }
      }
      return winner;
    })(),
    sm2: isResetState
      ? undefined
      : (() => {
      let winner = schedWinner.sm2 ?? local.sm2 ?? remote.sm2;
      if (local.sm2 && remote.sm2) {
        const localSm2Time = local.sm2.lastReviewed ?? 0;
        const remoteSm2Time = remote.sm2.lastReviewed ?? 0;
        if (remoteSm2Time > localSm2Time) {
          winner = remote.sm2;
        } else if (localSm2Time > remoteSm2Time) {
          winner = local.sm2;
        } else if (remote.sm2.reps !== local.sm2.reps) {
          winner = remote.sm2.reps > local.sm2.reps ? remote.sm2 : local.sm2;
        } else {
          winner = compareHLCString(remote.updatedAt, local.updatedAt) > 0 ? remote.sm2 : local.sm2;
        }
      }
      return winner;
    })(),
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

  // Normalize settings if missing on local or remote
  const defaultLocalSettings: SyncDeckSettingsRecord = {
    newPerDay: 20,
    newPerDayUpdatedAt: local.updatedAt,
    reviewsPerDay: 100,
    reviewsPerDayUpdatedAt: local.updatedAt,
  };
  const defaultRemoteSettings: SyncDeckSettingsRecord = {
    newPerDay: 20,
    newPerDayUpdatedAt: remote.updatedAt,
    reviewsPerDay: 100,
    reviewsPerDayUpdatedAt: remote.updatedAt,
  };
  const localSettings = local.settings ?? defaultLocalSettings;
  const remoteSettings = remote.settings ?? defaultRemoteSettings;

  // Settings per-key LWW
  const newPerDayWinner =
    compareHLCString(
      localSettings.newPerDayUpdatedAt,
      remoteSettings.newPerDayUpdatedAt,
    ) >= 0
      ? localSettings
      : remoteSettings;

  const reviewsPerDayWinner =
    compareHLCString(
      localSettings.reviewsPerDayUpdatedAt,
      remoteSettings.reviewsPerDayUpdatedAt,
    ) >= 0
      ? localSettings
      : remoteSettings;

  // Scheduler per-key LWW
  let schedulerWinner = localSettings.scheduler;
  let schedulerUpdatedAt = localSettings.schedulerUpdatedAt ?? local.updatedAt;
  if (remoteSettings.scheduler !== undefined) {
    const remoteTime = remoteSettings.schedulerUpdatedAt ?? remote.updatedAt;
    if (!localSettings.scheduler) {
      schedulerWinner = remoteSettings.scheduler;
      schedulerUpdatedAt = remoteTime;
    } else if (localSettings.scheduler === remoteSettings.scheduler) {
      schedulerWinner = localSettings.scheduler;
      schedulerUpdatedAt = maxHLC(schedulerUpdatedAt, remoteTime);
    } else if (Boolean(remoteSettings.scheduler === 'fsrs') !== Boolean(localSettings.scheduler === 'fsrs')) {
      // If one deck has been migrated to FSRS and the other is unported SM-2 without an explicit override,
      // the FSRS migration is authoritative.
      if (remoteSettings.scheduler === 'fsrs' && localSettings.overrideGlobal !== true) {
        schedulerWinner = remoteSettings.scheduler;
        schedulerUpdatedAt = maxHLC(remoteTime, schedulerUpdatedAt);
      } else if (localSettings.scheduler === 'fsrs' && remoteSettings.overrideGlobal !== true) {
        schedulerWinner = localSettings.scheduler;
        schedulerUpdatedAt = maxHLC(remoteTime, schedulerUpdatedAt);
      } else {
        const cmp = compareHLCString(remoteTime, schedulerUpdatedAt);
        if (cmp > 0) {
          schedulerWinner = remoteSettings.scheduler;
          schedulerUpdatedAt = remoteTime;
        } else if (cmp < 0) {
          schedulerWinner = localSettings.scheduler;
        } else {
          schedulerWinner = remoteSettings.scheduler === 'fsrs' ? 'fsrs' : localSettings.scheduler;
          schedulerUpdatedAt = maxHLC(remoteTime, schedulerUpdatedAt);
        }
      }
    } else {
      const cmp = compareHLCString(remoteTime, schedulerUpdatedAt);
      if (cmp >= 0) {
        schedulerWinner = remoteSettings.scheduler;
        schedulerUpdatedAt = remoteTime;
      }
    }
  }

  let desiredRetentionWinner = localSettings.desiredRetention;
  let desiredRetentionUpdatedAt = localSettings.desiredRetentionUpdatedAt ?? local.updatedAt;
  if (remoteSettings.desiredRetention !== undefined) {
    const remoteTime = remoteSettings.desiredRetentionUpdatedAt ?? remote.updatedAt;
    if (localSettings.desiredRetention === undefined || compareHLCString(remoteTime, desiredRetentionUpdatedAt) >= 0) {
      desiredRetentionWinner = remoteSettings.desiredRetention;
      desiredRetentionUpdatedAt = remoteTime;
    }
  }

  let overrideGlobalWinner = localSettings.overrideGlobal;
  let overrideGlobalUpdatedAt = localSettings.overrideGlobalUpdatedAt ?? local.updatedAt;
  if (remoteSettings.overrideGlobal !== undefined) {
    const remoteTime = remoteSettings.overrideGlobalUpdatedAt ?? remote.updatedAt;
    if (localSettings.overrideGlobal === undefined || compareHLCString(remoteTime, overrideGlobalUpdatedAt) >= 0) {
      overrideGlobalWinner = remoteSettings.overrideGlobal;
      overrideGlobalUpdatedAt = remoteTime;
    }
  }

  const localActiveTime = maxHLC(
    local.updatedAt,
    maxHLC(
      maxHLC(local.nameUpdatedAt, local.folderIdUpdatedAt),
      maxHLC(
        maxHLC(localSettings.newPerDayUpdatedAt, localSettings.reviewsPerDayUpdatedAt),
        maxHLC(schedulerUpdatedAt, maxHLC(desiredRetentionUpdatedAt, overrideGlobalUpdatedAt)),
      ),
    ),
  );
  const remoteActiveTime = maxHLC(
    remote.updatedAt,
    maxHLC(
      maxHLC(remote.nameUpdatedAt, remote.folderIdUpdatedAt),
      maxHLC(
        maxHLC(remoteSettings.newPerDayUpdatedAt, remoteSettings.reviewsPerDayUpdatedAt),
        maxHLC(
          remoteSettings.schedulerUpdatedAt ?? remote.updatedAt,
          maxHLC(
            remoteSettings.desiredRetentionUpdatedAt ?? remote.updatedAt,
            remoteSettings.overrideGlobalUpdatedAt ?? remote.updatedAt,
          ),
        ),
      ),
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
      newPerDay: newPerDayWinner.newPerDay,
      newPerDayUpdatedAt: newPerDayWinner.newPerDayUpdatedAt,
      reviewsPerDay: reviewsPerDayWinner.reviewsPerDay,
      reviewsPerDayUpdatedAt: reviewsPerDayWinner.reviewsPerDayUpdatedAt,
      scheduler: schedulerWinner,
      schedulerUpdatedAt,
      desiredRetention: desiredRetentionWinner,
      desiredRetentionUpdatedAt,
      overrideGlobal: overrideGlobalWinner,
      overrideGlobalUpdatedAt,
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

    const localOrderTime = sLocal.deckOrderUpdatedAt ?? local.updatedAt;
    const remoteOrderTime = sRemote.deckOrderUpdatedAt ?? remote.updatedAt;
    const orderWinner = compareHLCString(localOrderTime, remoteOrderTime) >= 0 ? sLocal : sRemote;

    mergedSettings = {
      newPerDay: sWinner.newPerDay,
      newPerDayUpdatedAt: sWinner.newPerDayUpdatedAt,
      examDate: examWinner.examDate,
      examDateUpdatedAt: examWinner.examDateUpdatedAt,
      ...(orderWinner.deckOrder !== undefined
        ? {
            deckOrder: orderWinner.deckOrder,
            deckOrderUpdatedAt: orderWinner.deckOrderUpdatedAt,
          }
        : {}),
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

export interface ComputeChangesetOptions {
  /**
   * If true, delta extraction ignores `syncedAt` and strictly matches records whose
   * local modification HLC (`updatedAt` or review log `hlc`) is after `sinceCursor`.
   * Use for client uploads to prevent infinite echo loops of downloaded records.
   */
  ignoreSyncedAt?: boolean;
}

/**
 * Computes a delta changeset of changes that occurred strictly after `sinceCursor`.
 */
export function computeChangeset(
  state: SyncState,
  sinceCursor?: SyncCursor,
  options?: ComputeChangesetOptions,
): SyncChangeset {
  const cutoffHlc = sinceCursor?.hlc ?? '';
  const ignoreSyncedAt = options?.ignoreSyncedAt ?? false;

  const isAfterCursor = (updatedAt: string, syncedAt?: string) => {
    if (cutoffHlc === '') return true;
    const mark = ignoreSyncedAt ? updatedAt : maxHLC(updatedAt, syncedAt ?? '');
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
        merged.settings?.newPerDayUpdatedAt !== localDeck.settings?.newPerDayUpdatedAt ||
        merged.settings?.reviewsPerDayUpdatedAt !== localDeck.settings?.reviewsPerDayUpdatedAt ||
        merged.settings?.schedulerUpdatedAt !== localDeck.settings?.schedulerUpdatedAt ||
        merged.settings?.desiredRetentionUpdatedAt !== localDeck.settings?.desiredRetentionUpdatedAt ||
        merged.settings?.overrideGlobalUpdatedAt !== localDeck.settings?.overrideGlobalUpdatedAt ||
        merged.settings?.scheduler !== localDeck.settings?.scheduler ||
        merged.settings?.desiredRetention !== localDeck.settings?.desiredRetention ||
        merged.settings?.overrideGlobal !== localDeck.settings?.overrideGlobal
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
      const isCardModified =
        merged.updatedAt !== localCard.updatedAt ||
        merged.contentUpdatedAt !== localCard.contentUpdatedAt ||
        merged.flagsUpdatedAt !== localCard.flagsUpdatedAt ||
        merged.deleted !== localCard.deleted ||
        merged.lastReplayedReviewId !== localCard.lastReplayedReviewId ||
        merged.reps !== localCard.reps ||
        merged.interval !== localCard.interval ||
        merged.dueDate !== localCard.dueDate ||
        merged.dueAt !== localCard.dueAt ||
        merged.state !== localCard.state ||
        merged.step !== localCard.step ||
        merged.easeFactor !== localCard.easeFactor ||
        merged.lapses !== localCard.lapses ||
        merged.relearning !== localCard.relearning ||
        merged.lastReviewed !== localCard.lastReviewed ||
        JSON.stringify(merged.fsrs) !== JSON.stringify(localCard.fsrs) ||
        JSON.stringify(merged.sm2) !== JSON.stringify(localCard.sm2);

      if (isCardModified) {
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
