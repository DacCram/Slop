# Recall Architecture Digest

> **One-Page Reference**: Read this before exploring. Open full docs only for specific sections.

## 1. Product & Architecture
- **App**: Spaced-repetition flashcard PWA for accounting students. CSV import from NotebookLM.
- **Stack**: React 18, TypeScript (strict), Vite, Tailwind CSS, Framer Motion. Tested with Vitest.
- **State & Storage**: Local-first repository pattern (`src/lib/storage.ts`). Schema versioning in `STORAGE_KEY`. All data changes must be backwards-compatible and preserve user content.
- **Data Model**: `Deck` (cards, settings, daily counters), `Folder` (deckIds, optional `settings: { newPerDay?: number }` defaulting to 20 on read without migration), `SRSCard` (front, back, state, reps, interval, easeFactor, dueDate, lapses, history). Day cutoff hour is a 4 AM runtime default.

## 2. Key Modules & Functions
| Domain | File | Canonical Functions / Types |
| :--- | :--- | :--- |
| **Import Core** | `src/lib/import/` | `parseImport(raw, opts)` (byte-for-byte, line-reconciled parser), `exportToCsv`, `verifyRoundTrip`, `detectDuplicates`. Pure logic, worker-safe, sub-50ms 5k rows. |
| **Counts Engine** | `src/lib/counts.ts` | `getQueueCounts(decks, folders, now)` (single source of truth for due/new/learning), `getFolderCounts`, `getDeckCounts`, `findNextQueueItem` (SRS prioritization + course caps), `calculateReviewDurationEstimate` (history-based, 1.6x new card weight), `calculateReviewForecast` (cap-aware 7d). |
| **Date & Rollover** | `src/lib/date.ts` | `srsToday(now, cutoffHour=4)` (DST-safe local day string `YYYY-MM-DD`, 4 AM cutoff), `addDays`, `dayStartTimestamp`. |
| **Habit Streaks** | `src/lib/stats.ts` | `calculateStreak(statsDays, now, cutoffHour)` (credit for today; keeps alive through yesterday; pluralization-safe). |
| **SM-2 Engine** | `src/lib/sm2.ts` | `schedule(card, rating, now)` (intervals 1d -> 6d -> I*EF), `reviewIntervals`, `sm2Ease` (canonical SM-2, floor 1.30, 2 decimals), `previewLabels`. |
| **Casual Mode** | `src/modes/FlashcardMode.tsx` | Wheel-style study container, keyboard & touch navigation, shuffle seed generator, answer-first toggle. |
| **Card Rendering** | `src/components/FormattedCardText.tsx` | Text-only renderer with inline styling (bold, italic, code, marks), dynamic type scaling. |
| **Journal Parser** | `src/lib/features/journal.ts` | `parseJournalEntry(text)` (balanced Dr/Cr lines, parenthetical commas, £ amounts, conservative null guard). |
| **Exam Planner** | `src/lib/features/exam.ts` | `calculateExamPlan(params)` (required new/day, finish projection, readiness % [reps>=2 & ivl>=7], DST-safe). |
| **Weak Spots** | `src/lib/features/weak.ts` | `isLeech(card, threshold=4)`, `rankHardestCards(cards, limit)` (lapses -> lowest ease -> failure recency). |
| **Study History** | `src/lib/features/history.ts` | `getReviewsPerDay(items, weeks)`, `getWeeklyRetentionSeries(items, weeks)` (1am/4am rollover, Good/Easy share). |
| **Backup Core** | `src/lib/backup/` | `buildSnapshot(data)` (canonical JSON, FIPS 180-4 SHA-256), `verifySnapshot`, `evaluateRetention(snaps, policy)` (GFS, 4am rollover), `diffSnapshot(snap, cur)` (per-deck diff, moved/deleted/empty decks), `exportDeckToCsv`, `nextBackupDue` (hourly/daily/on-change, 2x staleness). |
| **Sync Core** | `src/lib/sync-core/` | `applyChangeset(state, cs)`, `computeChangeset`, `mergeChangesets`, `tickHLC`, `receiveHLC`, `projectCardScheduling`. Pure CRDT-like HLC sync, zero review/content loss. |
| **Repository Layer** | `src/lib/repo/` | `getRepository()`, `Repository` (sync read cache, zero await on render), `legacyRepository.ts`, `WriteQueue` (write-behind, retry, visibility flush), `acquireWriterLock` (Web Locks 2-tab safety). |
| **IndexedDB Backend** | `src/lib/repo/idb/` | `openIdbRepository`, `openIdbBackend`, versioned `recall-db`, soft-delete tombstones, append-only `reviewLog` with unique IDs. |
| **Safe Migration** | `src/lib/repo/migration.ts` | `createMigrationPlan`, `migrateToIndexedDB`, `confirmMigration`, `rollbackMigration` (pre-migration SHA-256 snapshot, verified counts & history, idempotent). |
| **Test Lab** | `tests/lab/` | `runMultiYearSimulation` (730d, 8 invariants, DST/skews), `oracleSchedule`, `oracleQueueCounts` (reference model), `scripts/mutation-test.mjs` (20/20 mutants killed). |
| **Red Team Audit** | `docs/ux/redteam.md` | 8-area security & robustness audit: zero XSS/innerHTML, 2 P0 data-loss traps cataloged for storage rewrite, test-verified hostile text resilience. |

## 3. Casual Mode Essentials (Protected — Do Not Alter)
- **Spec**: `docs/ux/casual-mode-spec.md`. Snappy inputs, wheel motion feel, sub-100ms response.
- **Physics**: Card slide spring (`stiffness: 300, damping: 30`), angular tilt `rotate: ±3deg`.
- **Flip**: Instant 3D cubic-bezier flip locked at **120ms** (`FLIP_DURATION_MS = 120`).
- **Drag / Touch**: Horizontal drag (`0.6` elasticity). Offset < **-90px** steps next; > **+90px** steps prev; `<= 90px` springs back to center (`SWIPE_THRESHOLD_PX = 90`).
- **Keys**: `Space`/`Up`/`Down` = flip; `Right`/`Left` = navigate; `S` = star; `T` = TTS; `R` = shuffle.
- **Scalability**: Decks with `<= 60` cards render dot buttons; `> 60` cards switch to native `<input type="range">` slider, keeping 5,000-card decks responsive at 60fps.

## 4. Invariants & Import Guarantees
1. **Per-Course New-Card Cap**: Defaults to 20 (`folder.settings.newPerDay`), configurable in `FolderModal.tsx`. Enforced in `findNextQueueItem`.
2. **Unified Counts**: Home, Sidebar, Library, Global SRS, and Study Options must use `counts.ts`. Never write ad-hoc counting loops.
3. **Course Progress**: Defined as `started = learningTotal + learned` divided by `total`. Shows `"Not started"` only if `started === 0`.
4. **Import Fidelity**: Never alter card text. Only strip wrapping quotes and unescape `""`. Never trim inner whitespace, case, currency, math, or split on `|`.
5. **Reconciliation Invariant**: Every physical line is accounted for exactly once (`header + cardLines + blank + ignored + attention === totalPhysicalLines`).
6. **Zero Content Loss**: Malformed rows route to `needsAttention` with suggested parse; fences/prose reported in `ignored`.
7. **Casual Mode Protected**: Never touch casual mode physics or `src/modes/FlashcardMode.tsx`.
8. **Sync Zero Data Loss**: Append-only review log replay preserves all offline reviews; tombstones prevent resurrection; active cards resurrect deleted decks; HLC resists $\pm 24$h clock skew.
9. **Scheduling Fairness**: Multi-day intervals anchor to calendar day so late-night reviews (00:00-03:59) schedule for tomorrow; no card offered twice in a session unless relearning.
10. **Storage Quarantine**: Corrupted or unparseable stored data must be quarantined and never silently overwritten with default or demo decks.

## 5. Performance Harness & Benchmarking
- **Run Baseline**: `node scripts/perf/casual-baseline.mjs` (seeds 100 & 5k decks, measures 1x/4x CPU throttle, 10k soak).
- **Compare Runs**: `node scripts/perf/compare.mjs [run.json]` (flags regressions >10% against baseline).

## 6. PWA Shell & Phone Usability (Session 4A-2)
- **PWA & Offline Shell**: `vite-plugin-pwa` + Workbox; manifest, 192/512 placeholder PNGs, prod-only SW registration (`recall-shell-v1`), update toast with reload trigger, no caching for auth/sync.
- **Mobile First**: Fixed 390px/320px blockers; bottom nav (<768px), 44px min touch targets, 16px input font (no iOS zoom), safe-area insets, `visualViewport` keyboard protection, 0px horizontal scroll.
- **Touch SRS**: Swipe to grade (L:Again, D:Hard, R:Good, U:Easy; 80px threshold); thumb-reachable bottom grade buttons. Casual mode untouched.

## 7. Cloud Sync, Accounts & Deployment (Session 4B)
- **Backend & Host**: Cloudflare Pages + Worker & D1 SQLite (`worker/`). £0 cost, never sleeps/pauses, edge isolates.
- **Sync Engine**: `CloudSyncAdapter` behind repository interface (`src/lib/sync/`). Pure HLC CRDT merge, 2s debounced batches, chunked 100-stmt writes, exponential backoff. 99.2% free write headroom (800 vs 100k writes/day).
- **Accounts & PWA**: Google OAuth (`/api/auth/google/*`) for desktop + setup token (`APP_MASTER_KEY`) for standalone mobile PWA. Per-user D1 isolation `(user_id, id)`. 1-tap reconnect preserves pending queue.
- **Migration & Backup**: `migrateToCloud` takes verified SHA-256 snapshot first, verifies counts post-upload, keeps local copy, safe to retry. Autonomous edge cron `0 3 * * *` to Google Drive via refresh token.
- **Deploy Security**: Strict CSP and security headers in `public/_headers`, sourcemap disabled in prod.

## 8. Backup Subsystem (Session 5)
- **Architecture**: `BackupManager` orchestrator, GFS retention (24h/7d/4w/12m), secret-free (`assertNoSecrets`).
- **Triggers**: Schedule (15m change, 1h default, 24h), `pagehide`/visibility flush, risky operation hooks.
- **Destinations**: Google Drive (`drive.file`, "Flashcard Backups", 1-tap reconnect), IDB (`recall_backups_db`), export (JSON+CSV), local folder.
- **Integrity & Restore**: FIPS 180-4 SHA-256 on read, `testRestore` sandbox dry-run, core diff, pre-restore safety snapshot, empty-device restore.
- **Storage & Status**: `navigator.storage.persist` guard, quota display, sidebar status ("Backed up 12 min ago", >2x warn).
## 9. Lossless Import UI (Session 6)
- **UI & Worker**: Web Worker parser (`workerClient`), line reconciliation audit, ignored prose review, "Needs Attention" inline fixer, virtualised preview windowing (<20 DOM nodes for 5k cards).
- **History & Safety**: 30-day 1-click undo via repo (`readSetting`), auto-snapshot hook before commit, spreadsheet formula escape toggle (`A6-1`), Windows filename sanitizer (`A1-1`).
