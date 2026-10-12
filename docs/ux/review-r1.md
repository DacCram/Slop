# Review Report: Scope R1 (Local-First Foundation: Sessions 4A-1 & 4A-2)

## STATUS (update after every major step; a fresh session resumes from here)
- [x] Initial full test run & type check verified clean (584 tests passing).
- [x] Scope commits identified and audited via git log & diffs (`f2d9a31..774f8e7`).
- [x] Casual mode untouched verified (diff is 0, compare.mjs 0% regression, lab & regression tests passing).
- [x] Systematic review across all 5 scope areas with file & line evidence.
- [x] Adversarial break testing: 2 P0 vulnerabilities discovered and reproduced with failing tests.
- [x] P0 Fix 1 committed (`7736bbb`): migration idempotency after confirmation (`meta.migrationStatus === 'confirmed'`).
- [x] P0 Fix 2 committed (`3733c9e`): full review history preserved in migration verification without 60-entry truncation.
- [x] Full regression test suite (586 tests) and TypeScript type check pass with zero errors.

---

## 1. Scope & Commits Audited

The review scope covers the local-first storage foundation implemented in Sessions 4A-1 and 4A-2 across the commit range `f2d9a31..774f8e7`:

| Commit | Scope Area | Summary |
| :--- | :--- | :--- |
| `8067acd` | 4A-1 Part 1 | `test: characterise current storage, store, grading and load-failure behaviour` |
| `35029f7` | 4A-1 Part 2 | `refactor: route all data access through a Repository interface over the legacy storage` |
| `252e9c3` | 4A-1 Fix | `fix(storage): quarantine unreadable payloads and never overwrite them (redteam A3-1 P0)` |
| `7c85f3a` | 4A-1 Fix | `fix(store): undoAnswer restores scheduling fields only, keeping later content edits (redteam A4-1 P0)` |
| `27b7633` | 4A-1 Fix | `fix(storage): unique ids and no dangling folder deckIds on load (redteam A3-3, A3-5)` |
| `818764c` | 4A-1 Part 3 | `feat(repo): IndexedDB backend with write queue and tab lock` |
| `8efcc4f` | 4A-1 Part 4 | `feat(repo): verified idempotent migration to IndexedDB` |
| `f44db9f` | 4A-1 Docs | `docs(ux): update local-first status and digest for Session 4A-1` |
| `f835b6d` | 4A-2 Part 1 | `feat(pwa): add web app manifest, offline service worker, and install prompt` |
| `26d8277` | 4A-2 Part 2 | `fix(mobile): resolve phone blockers with bottom nav, 44px targets, and visual viewport` |
| `6923799` | 4A-2 Part 3 | `feat(study): add touch swipe-to-grade gestures and thumb-docked rating bar` |
| `774f8e7` | 4A-2 Docs | `docs: record phone usability report, pwa verification, and digest update` |

---

## 2. Checklist Verdicts with File & Line Evidence

### 2.1 Migration
**Verdict: PASS (with 2 P0 fixes applied)**

- **Export made and verified before any write**:
  - *Evidence*: `src/lib/repo/migration.ts#L86-94` (`createMigrationPlan`) computes a canonical JSON representation and standard FIPS 180-4 SHA-256 checksum (`buildSnapshot`) and verifies it (`verifySnapshot`) prior to opening transactions or generating write ops.
  - *Evidence*: `src/lib/repo/migration.ts#L188-190` invokes `createMigrationPlan` in step 2, while backend transaction ops are applied in step 5 (`src/lib/repo/migration.ts#L294`). The full snapshot and export JSON are returned in the result (`#L320-326`).
- **Old data untouched until confirmation**:
  - *Evidence*: `src/lib/repo/migration.ts#L186` reads source data via `loadDataResult()`. No `setItem`, `removeItem`, or mutation occurs on legacy `localStorage` keys during migration.
  - *Evidence*: `src/lib/repo/migration.ts#L329-345` (`confirmMigration`) requires verified status before setting `recall.backend = 'indexeddb'`. Even after confirmation, the original payload in `recall.data.v1` is untouched as a persistent fail-safe (`tests/repo/migration.test.ts#L170-176`).
  - *Evidence*: `src/lib/repo/migration.ts#L347-369` (`rollbackMigration`) removes `recall.backend` and deletes the IndexedDB database, leaving legacy storage 100% intact.
- **Idempotent and safe if interrupted**:
  - *Evidence*: `src/lib/repo/migration.ts#L191-230`. Interrupted states marked `in-progress` or incomplete are detected, reset via `factory.deleteDatabase`, and cleanly re-executed (`tests/repo/migration.test.ts#L254-270`).
  - *Finding & Fix*: Re-running migration on an already confirmed database was deleting the database due to `migrationStatus !== 'verified'` checking. Fixed in commit `7736bbb` to guard confirmed databases against deletion and return early.
- **Counts and checksums cover every field including full review history**:
  - *Evidence*: `src/lib/repo/migration.ts#L68-84` (`countDataItems`) tallies folders, decks, cards, review history entries, and stats days.
  - *Evidence*: `src/lib/repo/migration.ts#L297-318` reconstructs the full database payload from IndexedDB and validates bit-for-bit checksum equality (`recomputed.checksum === plan.snapshot.checksum`), card count equality, and review log count equality.
  - *Finding & Fix*: `reconstructAppDataFromDb` was previously applying `.slice(-60)` on reviews, causing cards with >60 reviews to fail checksum verification. Fixed in commit `3733c9e` by preserving all review history in reconstructed verification data.
- **Legacy and corrupted shapes handled**:
  - *Evidence*: `src/lib/storage.ts#L119-145` (`normalizeCard`) sanitizes missing IDs, invalid states, corrupt dates, and missing histories.
  - *Evidence*: `src/lib/storage.ts#L215-240` (`enforceReferentialIntegrity`) re-keys duplicate deck and card IDs, and prunes dangling folder `deckIds`.
  - *Evidence*: `src/lib/storage.ts#L286-325` (`loadDataResult`) isolates unparseable payloads under quarantine keys `recall.data.corrupted.<timestamp>`.

---

### 2.2 Repository
**Verdict: PASS**

- **Grep proves nothing bypasses repository**:
  - *Evidence*: Grep across all source files confirms browser storage is strictly confined:
    - `localStorage`: Only referenced in `src/lib/storage.ts` (legacy backend), `src/lib/repo/legacyRepository.ts`, `src/lib/repo/migration.ts`, and `src/lib/repo/types.ts`.
    - `indexedDB`: Only referenced in `src/lib/fsSync.ts` (independent file handle store), `src/lib/repo/idb/backend.ts`, `src/lib/repo/idb/backupSnapshots.ts`, and `src/lib/repo/migration.ts`.
    - `sessionStorage`: Zero occurrences across the entire codebase.
    - Legacy functions (`loadData`, `saveData`, `readPref`, `writePref`): Only imported by `legacyRepository.ts` and `migration.ts`.
  - *Evidence*: Enforced continuously by `tests/repo/no-direct-storage.test.ts#L1-50` (walks AST of `src/` and asserts zero unauthorized references).
- **Behaviour equals characterisation tests**:
  - *Evidence*: All 31 tests in `tests/characterization/storage.test.ts` pass without modification.
  - *Evidence*: All 35 tests in `tests/characterization/store.test.ts` pass without modification.
  - *Evidence*: In-memory cache guarantees synchronous reads (`getData`, `getDecks`, `getCards`, `getReviewLog`) with zero `await` on render paths (`src/lib/repo/types.ts#L5-11`).

---

### 2.3 Write Path
**Verdict: PASS**

- **Durable write-behind queue (flush on hide and unload)**:
  - *Evidence*: `src/lib/repo/writeQueue.ts#L61-79` coalesces updates per record key (`opKey`), debouncing batch writes by default 100ms.
  - *Evidence*: `src/lib/repo/idb/idbRepository.ts#L269-282` binds `pagehide` on `window` and `visibilitychange` (`document.visibilityState === 'hidden'`) to immediately execute `queue.flush()`. Verified in `tests/repo/idb-repository.test.ts#L289-307`.
  - *Evidence*: `src/lib/repo/writeQueue.ts#L141-156` retains uncommitted batches in memory on failure and retries indefinitely with exponential backoff (`opts.retry.baseMs` up to `opts.retry.maxMs`).
- **Quota-exceeded and storage-unavailable never overwrite good data**:
  - *Evidence*: `src/lib/repo/writeQueue.ts#L28-33` (`classifyError`) catches `QuotaExceededError`, `NS_ERROR_DOM_QUOTA_REACHED`, and storage errors.
  - *Evidence*: `src/lib/repo/idb/idbRepository.ts#L323-341` tests quota exhaustion: good disk data remains untouched, in-memory updates remain operational, status reports `saveError: true, errorKind: 'quota'`, and disk automatically updates once storage is freed.
  - *Evidence*: `src/lib/repo/idb/idbRepository.ts#L237-242` & `L343-357` tests load failure: repository transitions to `readOnly: true, readOnlyReason: 'load-failed'`, refusing all commits and preventing silent overwrite of unreadable data.
- **Two tabs cannot corrupt data**:
  - *Evidence*: `src/lib/repo/tabLock.ts#L32-84` (`acquireWriterLock`) uses the Web Locks API (`navigator.locks.request('recall-writer', { ifAvailable: true })`).
  - *Evidence*: `src/lib/repo/idb/idbRepository.ts#L244-253` enforces that secondary tabs open in `readOnly: true, readOnlyReason: 'other-tab'` with paused write queues.
  - *Evidence*: `src/lib/repo/idb/idbRepository.ts#L254-266` ensures that when the primary tab closes, the promoted secondary tab rehydrates all tables from IndexedDB before releasing the write pause (`tests/repo/idb-repository.test.ts#L392-410`).

---

### 2.4 Service Worker & PWA Shell
**Verdict: PASS**

- **No stale-app trap**:
  - *Evidence*: `vite.config.ts#L9` configures `registerType: 'prompt'` and `injectRegister: null`.
  - *Evidence*: `src/lib/pwa/pwaManager.ts#L70-76` disables registration in development (`import.meta.env.PROD === false`) to eliminate stale local cache traps.
  - *Evidence*: `src/lib/pwa/pwaManager.ts#L90-100` & `src/hooks/usePwa.ts#L26-35` detect waiting service workers and render an actionable UI toast (`"A new version of Recall is available"` -> `"Reload"`), sending `SKIP_WAITING` and reloading via `controllerchange` (`tests/pwa/sw-update.test.ts#L72-135`).
- **No caching of authenticated requests**:
  - *Evidence*: `vite.config.ts#L51-59` specifies Workbox runtime caching rule:
    ```ts
    urlPattern: ({ url }) =>
      url.pathname.startsWith('/api') ||
      url.pathname.startsWith('/sync') ||
      url.hostname.includes('supabase'),
    handler: 'NetworkOnly',
    ```
  - *Evidence*: `vite.config.ts#L50` denylists `/^\/api\//` and `/^\/sync\//` from `navigateFallback`.
  - *Evidence*: `src/lib/pwa/pwaManager.ts#L24-54` (`isCacheableRequest`) enforces rejection for URLs matching `/api`, `/sync`, `/auth`, tokens, and third-party cloud auth backends (`tests/pwa/sw-update.test.ts#L44-70`).
- **Update flow works**:
  - *Evidence*: `tests/pwa/sw-update.test.ts#L137-168` verifies that confirming the update trigger issues `SKIP_WAITING` to the waiting worker and triggers clean reload.

---

### 2.5 Casual Mode Untouched (Protected Invariant)
**Verdict: PASS**

- **Zero diff in `src/modes/FlashcardMode.tsx`**:
  - *Evidence*: `git diff f2d9a31..HEAD -- src/modes/FlashcardMode.tsx` output is completely empty (zero additions, zero deletions, zero modifications).
- **Performance baseline comparison (`scripts/perf/compare.mjs`)**:
  - *Evidence*: Executed against `scripts/perf/baseline.json`. Reported **0% deviation** across all 50+ benchmark metrics including 100-card and 5,000-card decks under 1x and 4x CPU throttling. All checks passed with zero regressions >10%.
- **Adversarial Test Lab invariants**:
  - *Evidence*: 24/24 lab invariant tests pass:
    - `tests/lab/properties.test.ts` (10 fast-check property tests)
    - `tests/lab/oracle.test.ts` (4 differential oracle tests)
    - `tests/lab/sim.test.ts` (5 multi-year simulation tests over 730 days)
- **Casual regression tests**:
  - *Evidence*: 5/5 unit tests in `src/modes/FlashcardMode.test.ts` pass cleanly (navigation clamping, swipe math, shuffle invariance, 5,000-card loop).

---

## 3. Findings Ranked P0 to P3

### P0 (Critical — Resolved)
1. **Migration Idempotency Violation After Confirmation**
   - **File**: `src/lib/repo/migration.ts#L195-227`
   - **Impact**: When `migrateToIndexedDB` was executed after `confirmMigration` had set `meta.migrationStatus = 'confirmed'`, the idempotency check failed because it strictly required `=== 'verified'`. Worse, the subsequent cleanup branch (`currentSnap.decks.length > 0 && currentSnap.meta.migrationStatus !== 'verified'`) evaluated to `true`, causing `factory.deleteDatabase` to execute and wipe out the active, confirmed database.
   - **Resolution**: Added early return for `currentSnap.meta.migrationStatus === 'confirmed'` when checksum matches, guarded confirmed databases against re-migration/wiping, and rejected differing source data. Verified by failing test in `tests/repo/migration.test.ts`.
   - **Commit**: `7736bbb` (`fix(repo): preserve confirmed database and ensure idempotency after confirmation (R1 review P0)`)

2. **Migration Checksum Verification Failure on Deep Review History (>60 Reviews)**
   - **File**: `src/lib/repo/migration.ts#L122`
   - **Impact**: `reconstructAppDataFromDb` truncated `card.history` using `reviews.slice(-60)`. When migrating decks with cards possessing more than 60 review entries, the reconstructed payload did not match the pre-migration snapshot, causing `migrateToIndexedDB` to abort with a false-positive checksum mismatch error and block migration.
   - **Resolution**: Removed `.slice(-60)` in `reconstructAppDataFromDb` so all review entries in `reviewLog` are preserved during pre-migration verification.
   - **Commit**: `3733c9e` (`fix(repo): verify full review history in migration without 60-entry truncation (R1 review P0)`)

### P1 (High)
3. **Migration Does Not Guard Against Unreadable / Failed Storage When `sourceData` Is Omitted**
   - **File**: `src/lib/repo/migration.ts#L186`
   - **Impact**: If `opts.sourceData` is omitted and `loadDataResult().outcome === 'failed'` (e.g. localStorage contains corrupt data that could not be quarantined), `loadDataResult().data` returns `demoData()`. `migrateToIndexedDB` migrates this demo data into IndexedDB rather than refusing to proceed.
   - **Recommendation**: In a future session, check `loadDataResult().outcome` and throw if `'failed'` when `opts.sourceData` is not explicitly provided.

### P2 (Medium)
4. **Service Worker Update Reload Race Condition on `skipWaiting`**
   - **File**: `src/lib/pwa/pwaManager.ts#L91-100`
   - **Impact**: `notifyUpdate` invokes `window.location.reload()` synchronously immediately after `waitingWorker.postMessage({ type: 'SKIP_WAITING' })`. Since activation is asynchronous, this can reload the page before the waiting worker activates, relying on a secondary reload via `controllerchange`.
   - **Recommendation**: Rely strictly on `controllerchange` for reloading once `SKIP_WAITING` takes effect, or introduce a brief timeout fallback.

5. **Write Queue Missing `beforeunload` Fallback Listener**
   - **File**: `src/lib/repo/idb/idbRepository.ts#L273-281`
   - **Impact**: `idbRepository` registers `pagehide` and `visibilitychange`. While compliant with W3C Page Lifecycle standards for modern browsers, older webviews or desktop shells may close on `beforeunload` without firing `pagehide`.
   - **Recommendation**: Add `win?.addEventListener('beforeunload', onPageHide)` alongside `pagehide`.

### P3 (Low / Informational)
6. **Legacy Repository Lacks `visibilitychange` Listener**
   - **File**: `src/lib/repo/legacyRepository.ts#L62-65`
   - **Impact**: `legacyRepository` flushes on `pagehide` but does not listen to `visibilitychange`, unlike `idbRepository`.
   - **Recommendation**: Align lifecycle listeners across both repository backends.
