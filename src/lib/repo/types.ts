/**
 * src/lib/repo/types.ts
 * The ONE interface through which every component, helper and the store reads and writes user data.
 *
 * Contract (all backends):
 *  - Reads are SYNCHRONOUS and served from an in-memory cache hydrated at startup. Nothing on a render
 *    path ever awaits (casual mode depends on this).
 *  - `commit(next)` replaces the in-memory state synchronously and makes it durable asynchronously.
 *    It returns false (and changes nothing) when the repository is read-only.
 *  - A failed load never leads to an overwrite of what is on disk (see RepoStatus.readOnly).
 */
import type { AppData, Deck, Folder, ReviewLogEntry, SRSCard } from '../../types';

export type BackendKind = 'legacy' | 'indexeddb' | 'memory';

export type LoadOutcome =
  /** Stored data was read normally. */
  | 'ok'
  /** Nothing stored yet (first run); demo data is shown and persisted. */
  | 'fresh'
  /** Stored data was unreadable; the raw payload was quarantined first (see quarantineKey). */
  | 'recovered'
  /** Stored data could not be read and could not be quarantined: writes are blocked. */
  | 'failed';

export type ReadOnlyReason = 'other-tab' | 'storage-unavailable' | 'load-failed' | 'migration-in-progress';
export type PersistErrorKind = 'quota' | 'unavailable' | 'unknown';

export interface RepoStatus {
  backend: BackendKind;
  load: LoadOutcome;
  readOnly: boolean;
  readOnlyReason?: ReadOnlyReason;
  /** True while the most recent attempt to persist failed. In-memory state is kept and retried. */
  saveError: boolean;
  errorKind?: PersistErrorKind;
  /** Number of coalesced records waiting to be written. */
  pending: number;
  /** localStorage key holding a quarantined unreadable payload, if any. */
  quarantineKey?: string;
  /** Count of orphan cards (cards whose deck is missing), if any. */
  orphanCards?: number;
}

export type RepoEvent = { type: 'status' } | { type: 'external-data' } | { type: 'change' };

export interface Repository {
  getStatus(): RepoStatus;
  subscribe(listener: (event: RepoEvent) => void): () => void;

  // ---- reads (sync, from cache) ----
  getData(): AppData;
  getFolders(): Folder[];
  getFolder(id: string | null | undefined): Folder | undefined;
  getDecks(): Deck[];
  getDeck(id: string | null | undefined): Deck | undefined;
  getCards(deckId: string): SRSCard[];
  /** Review history of one card, oldest first. */
  getReviewLog(deckId: string, cardId: string): ReviewLogEntry[];
  getStatsDays(): Record<string, number>;
  getSetting(key: string): string | null;
  getAllSettings?(): Record<string, string>;

  // ---- writes ----
  commit(next: AppData): boolean;
  setSetting(key: string, value: string | null): void;
  /** Make everything durable now. Resolves true when nothing is left unsaved. */
  flush(): Promise<boolean>;
  dispose(): void;
}
