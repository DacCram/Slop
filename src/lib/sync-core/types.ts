import type { CardFsrsData, CardSm2Data, CardState, MatchScore, Rating } from '../../types';

/**
 * Hybrid Logical Clock representation.
 * Serialized format: `<millis_hex>:<counter_hex>:<nodeId>`
 * e.g. "018e65a3d000:0001:device-abc"
 */
export interface HLC {
  millis: number;
  counter: number;
  nodeId: string;
}

export type HLCString = string;

/**
 * Universal cursor representing the sync position / high-water mark of a replica.
 */
export interface SyncCursor {
  hlc: HLCString;
  wallTime: number;
}

/**
 * Common tombstone metadata on synchronized records.
 */
export interface SyncRecordMeta {
  id: string;
  updatedAt: HLCString;
  deleted: boolean;
  deletedAt?: HLCString;
  /** Ingestion/mutation timestamp on this replica (prevents offline sync hole) */
  syncedAt?: HLCString;
}

/**
 * Flashcard synchronization record.
 * Decouples human content (front, back, tags) from flags (starred, hidden)
 * and scheduling state (which is derived/reconciled via review log).
 */
export interface SyncCardRecord extends SyncRecordMeta {
  deckId: string;
  // Content unit (atomic LWW)
  front: string;
  back: string;
  tags: string[];
  imageUrl?: string;
  answerImageUrl?: string;
  questionImageUrl?: string;
  contentUpdatedAt: HLCString;

  // Flags (independent LWW)
  starred: boolean;
  hidden: boolean;
  flagsUpdatedAt: HLCString;

  // Weak spots tracking
  testMisses?: number;
  gameMisses?: number;

  // Scheduling state (projected from review log)
  reps: number;
  interval: number;
  easeFactor: number;
  dueDate: string; // YYYY-MM-DD
  state: CardState;
  step?: number;
  dueAt?: number;
  relearning?: boolean;
  lapses: number;
  lastReviewed?: number;
  resetAt?: number;

  /** ID of the latest review log entry applied to this card's scheduling state */
  lastReplayedReviewId?: string;

  /** Isolated FSRS memory state (stability, difficulty, lapses, due, etc.) */
  fsrs?: CardFsrsData;
  /** Isolated SM-2 state preserved across scheduler switches */
  sm2?: CardSm2Data;
}

export interface SyncDeckSettingsRecord {
  newPerDay: number;
  newPerDayUpdatedAt: HLCString;
  reviewsPerDay: number;
  reviewsPerDayUpdatedAt: HLCString;
  scheduler?: 'sm2' | 'fsrs';
  schedulerUpdatedAt?: HLCString;
  desiredRetention?: number;
  desiredRetentionUpdatedAt?: HLCString;
  overrideGlobal?: boolean;
  overrideGlobalUpdatedAt?: HLCString;
}

export interface SyncDeckRecord extends SyncRecordMeta {
  name: string;
  nameUpdatedAt: HLCString;
  title?: string;
  description?: string;
  folderId?: string;
  folderIdUpdatedAt: HLCString;
  settings: SyncDeckSettingsRecord;
  matchScores?: MatchScore[];
}

export interface SyncFolderSettingsRecord {
  newPerDay?: number;
  newPerDayUpdatedAt?: HLCString;
  examDate?: string;
  examDateUpdatedAt?: HLCString;
  deckOrder?: string[];
  deckOrderUpdatedAt?: HLCString;
}

export interface SyncFolderRecord extends SyncRecordMeta {
  name: string;
  nameUpdatedAt: HLCString;
  description?: string;
  color?: string;
  settings?: SyncFolderSettingsRecord;
}

/**
 * Append-only immutable review log entry.
 * Once created, it is never modified or deleted.
 */
export interface SyncReviewLogRecord {
  id: string; // Globally unique: `${cardId}-${reviewedAt}-${randomHex}`
  cardId: string;
  reviewedAt: number; // millisecond timestamp of review
  rating: Rating; // 1 | 2 | 3 | 4
  interval: number; // calculated interval in days
  easeFactor: number; // calculated ease factor
  stateBefore: CardState;
  hlc: HLCString;
  /** Ingestion timestamp on this replica (prevents offline sync hole) */
  syncedAt?: HLCString;
  stability?: number;
  difficulty?: number;
  scheduledDays?: number;
  scheduler?: 'sm2' | 'fsrs';
}

export interface SyncPageCursors {
  folders: HLCString;
  decks: HLCString;
  cards: HLCString;
  reviewLogs: HLCString;
}

/**
 * Changeset transferred between replicas or between client and server.
 */
export interface SyncChangeset {
  schemaVersion: 1;
  clientCursor: SyncCursor;
  serverCursor?: SyncCursor;
  pageCursors?: SyncPageCursors;
  hasMore?: boolean;
  nextPageCursors?: SyncPageCursors;
  folders: SyncFolderRecord[];
  decks: SyncDeckRecord[];
  cards: SyncCardRecord[];
  reviewLogs: SyncReviewLogRecord[];
  stats?: Record<string, number>;
  /** Global and deck settings preferences synchronized across devices */
  settings?: Record<string, string>;
  /** Keys removed locally that must be explicitly deleted from server user_meta */
  deletedSettings?: string[];
  settingsUpdatedAt?: Record<string, HLCString>;
}

/**
 * Full in-memory or persisted replica state.
 */
export interface SyncState {
  nodeId: string;
  clock: HLC;
  cursor: SyncCursor;
  folders: Map<string, SyncFolderRecord>;
  decks: Map<string, SyncDeckRecord>;
  cards: Map<string, SyncCardRecord>;
  reviewLogs: Map<string, SyncReviewLogRecord>;
}

/**
 * Plain object representation of SyncState (for serialization).
 */
export interface SerializedSyncState {
  nodeId: string;
  clock: HLCString;
  cursor: SyncCursor;
  folders: SyncFolderRecord[];
  decks: SyncDeckRecord[];
  cards: SyncCardRecord[];
  reviewLogs: SyncReviewLogRecord[];
}

/**
 * Detailed report of a changeset application.
 */
export interface SyncMergeResult {
  state: SyncState;
  changeset: SyncChangeset;
  appliedCounts: {
    folders: number;
    decks: number;
    cards: number;
    reviewLogs: number;
    cardsReplayed: number;
    resurrectedDecks: number;
  };
}

export type SyncRejectionReason =
  | 'INVALID_SCHEMA_VERSION'
  | 'MALFORMED_PAYLOAD'
  | 'CORRUPTED_CURSOR'
  | 'CORRUPTED_RECORD'
  | 'CORRUPTED_REVIEW_LOG'
  | 'FUTURE_DRIFT_EXCEEDED';

export interface SyncRejection {
  rejected: true;
  reason: SyncRejectionReason;
  details: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; rejection: SyncRejection };
