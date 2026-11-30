export type CardState = 'new' | 'learning' | 'review';

/** 1 = Again, 2 = Hard, 3 = Good, 4 = Easy */
export type Rating = 1 | 2 | 3 | 4;

export type FsrsState = 'New' | 'Learning' | 'Review' | 'Relearning';

export interface CardFsrsData {
  stability: number;
  difficulty: number;
  state: FsrsState;
  lapses: number;
  reps: number;
  lastReview?: number;
  due: number;
  scheduledDays: number;
  learningSteps?: number;
}

export interface CardSm2Data {
  reps: number;
  interval: number;
  easeFactor: number;
  dueDate: string;
  state: 'new' | 'learning' | 'review';
  lapses: number;
  step?: number;
  dueAt?: number;
  relearning?: boolean;
  lastReviewed?: number;
}

export interface ReviewLogEntry {
  /** Optional unique identifier for immutable review log rows */
  id?: string;
  /** Card id this review was performed on */
  cardId?: string;
  /** Deck id if known */
  deckId?: string;
  /** Timestamp (ms) of the review */
  t: number;
  /** Rating given: 1=Again, 2=Hard, 3=Good, 4=Easy */
  r: Rating;
  /** Interval (days) scheduled AFTER the review */
  ivl: number;
  /** Ease factor after the review */
  ef: number;
  /** Card state before the review */
  s: CardState | 'relearning';
  /** Interval (days) scheduled BEFORE the review */
  lastIvl?: number;
  /** Elapsed days since last review */
  elapsedDays?: number;
  /** Card state AFTER the review */
  stateAfter?: CardState | 'relearning';
  /** FSRS stability after review (if FSRS active) */
  stability?: number;
  /** FSRS difficulty after review (if FSRS active) */
  difficulty?: number;
  /** Scheduled days / interval */
  scheduledDays?: number;
  /** Scheduler in use at review time */
  scheduler?: 'sm2' | 'fsrs';
  /**
   * Fine-grained grade in [1, 4] when the experimental grading slider was used (e.g. 2.6).
   * `r` always holds the nearest whole rating so optimisers and stats keep working.
   */
  grade?: number;
}

/** Core SM-2 card model (as specified) + Anki/FSRS extensions. */
export interface SRSCard {
  id: string;
  front: string;
  back: string;
  /** Consecutive successful recalls (starts at 0) */
  reps: number;
  /** Current interval in days (starts at 0) */
  interval: number;
  /** Ease factor (starts at 2.5, min 1.3) */
  easeFactor: number;
  /** ISO date string (YYYY-MM-DD) */
  dueDate: string;
  state: 'new' | 'learning' | 'review';
  starred?: boolean;
  /** When true, hidden from review/learn queues but remains searchable */
  hidden?: boolean;

  // ---- Scheduler-specific isolated states (Section 1 Step 3) ----
  /** FSRS memory state (stability, difficulty, state, lapses, reps, due, etc.) */
  fsrs?: CardFsrsData;
  /** SM-2 isolated state (ease, interval, reps, lapses, dueDate) preserved across scheduler switches */
  sm2?: CardSm2Data;

  // ---- Extensions ----
  /** Index into the (re)learning steps while state === 'learning' */
  step?: number;
  /** Precise due timestamp (ms) for intra-day learning steps */
  dueAt?: number;
  /** True when the card lapsed from review and is being relearned */
  relearning?: boolean;
  /** Number of times the card was forgotten after graduating */
  lapses?: number;
  /** Number of times the card was missed during Practice Tests */
  testMisses?: number;
  /** Number of times the card was missed during games or Learn mode */
  gameMisses?: number;
  tags?: string[];
  /** Optional media / image URL or data URL (Definition / Answer side) */
  imageUrl?: string;
  answerImageUrl?: string;
  questionImageUrl?: string;
  createdAt?: number;
  lastReviewed?: number;
  lastReview?: number;
  stability?: number;
  difficulty?: number;
  resetAt?: number;
  history?: ReviewLogEntry[];
}

export type GlobalSchedulerMode = 'fsrs' | 'sm2' | 'per-deck';

export interface DeckSettings {
  newPerDay: number;
  reviewsPerDay: number;
  /** Optional per-deck scheduler override (defaults to 'sm2'; also persisted via recall.deck.scheduler.<deckId>) */
  scheduler?: 'sm2' | 'fsrs';
  /** Optional target retention for FSRS in [0.75, 0.97] (defaults to 0.90) */
  desiredRetention?: number;
  /** Whether this deck explicitly overrides the global scheduler setting */
  overrideGlobal?: boolean;
}

export interface DailyCounters {
  /** SRS day (YYYY-MM-DD) these counters belong to */
  date: string;
  newDone: number;
  reviewDone: number;
  /** "Custom study" extensions to today's limits */
  newBonus: number;
  reviewBonus: number;
}

export interface MatchScore {
  ms: number;
  at: number;
  pairs: number;
}

export interface FolderSettings {
  newPerDay?: number;
  examDate?: string;
  deckOrder?: string[];
}

export interface Folder {
  id: string;
  name: string;        // e.g., "Financial Accounting"
  description?: string;
  color?: string;       // Accent color for folder badge (indigo, violet, emerald, amber, rose, cyan, blue)
  deckIds: string[];
  createdAt: string;
  settings?: FolderSettings;
  examCountdown?: {
    examName?: string;
    targetDate?: string;
    selectedDeckIds?: string[];
  };
}

export interface Deck {
  id: string;
  name: string;        // Deck name (backwards compatible)
  title?: string;      // Alias for name
  folderId?: string;   // Optional assignment to a course folder
  description?: string;
  source?: string;
  createdAt: number;
  updatedAt: number;
  lastStudied?: string;
  cards: SRSCard[];
  settings: DeckSettings;
  daily: DailyCounters;
  matchScores: MatchScore[];
  isTemporaryExamSet?: boolean;
  expiresAfterDate?: string;
}

export interface AppStats {
  /** SRS day -> number of flashcards covered across all study modes */
  days: Record<string, number>;
}

export interface AppData {
  version: 1;
  decks: Deck[];
  folders?: Folder[];
  stats: AppStats;
}

export type StudyMode = 'review' | 'learn' | 'flashcards' | 'test' | 'blocks' | 'roadster' | 'falling' | 'match' | 'browse' | 'quick-learn' | 'typerush' | 'bouncematch' | 'silversurfer' | 'surf';

export type AppNavView = 'home' | 'library' | 'global-srs' | 'deck';

export interface ParsedCard {
  front: string;
  back: string;
  tags: string[];
}
