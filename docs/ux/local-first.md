# Local-First: Repository, IndexedDB & Safe Migration (Session 4A-1)

## STATUS (update after every major step; a fresh session resumes from here)
- [x] Part 1: characterisation tests (`tests/characterization/*`) committed.
- [x] Part 2: repository interface over current storage, everything routed through it.
- [x] Part 3: IndexedDB backend, write-behind queue, Web Lock.
- [x] Part 4: migration + rollback.
- [x] Verify (perf compare, lab invariants, casual regression), final docs, digest.

Decisions & Architecture
- No UI change is made this session. The IndexedDB backend is built, tested, and verified, but the app keeps running on the
  legacy `localStorage` backend until a later session wires the "confirm migration" UI (`recall.backend` flag).
- Repository contract: zero await on render path (synchronous reads from in-memory cache).
- Concurrency: exclusive Web Locks ensure single writer per device with safe secondary-tab promotion after rehydration.
- Write-behind queue: coalesces updates per record, retries on failure with backoff, flushes on visibilitychange and pagehide.
- Migration: pre-migration SHA-256 snapshot, byte-for-byte verification of all records and full review history, untouched legacy storage until confirmed, idempotent re-run, tested clean rollback.
