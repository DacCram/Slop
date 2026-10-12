# Local-First: Repository, IndexedDB & Safe Migration (Session 4A-1)

## STATUS (update after every major step; a fresh session resumes from here)
- [x] Part 1: characterisation tests (`tests/characterization/*`) committed.
- [x] Part 2: repository interface over current storage, everything routed through it.
- [x] Part 3: IndexedDB backend, write-behind queue, Web Lock.
- [ ] Part 4: migration + rollback.
- [ ] Verify (perf compare, lab invariants, casual regression), final docs, digest.

Decisions so far
- No UI change is made this session. The IndexedDB backend is built and tested but the app keeps running on the
  legacy `localStorage` backend until a later session wires the "confirm migration" UI (`recall.backend` flag).
