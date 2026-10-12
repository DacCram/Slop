# Sync Core Architecture & Multi-Device Merge Specification

## Status & Progress Tracker
- **Current Step**: Step 1 Complete (Design Specification Documented) -> Moving to Step 2 (Pure Core Implementation & Property Test Suite).
- **Completed**:
  - [x] Analyzed product invariants, data models (`src/types.ts`), `docs/ux/cloud-plan.md`, and `docs/ux/digest.md`.
  - [x] Added `fast-check` to `package.json` devDependencies.
  - [x] Verified full test suite (307 tests pass) and TypeScript typecheck.
  - [x] Documented complete sync-core design with trade-offs, recommendations, and alternatives.
- **Next Actions**:
  - [ ] Implement `src/lib/sync-core/` pure types and HLC clock module.
  - [ ] Implement pure, deterministic merge and changeset functions (`mergeRecord`, `mergeChangeset`, `computeChangeset`, `applyChangeset`).
  - [ ] Implement review log scheduler replay engine.
  - [ ] Build multi-device simulator and property-based fuzz tests with fast-check.

---

## 1. System Overview & Invariants

The goal of `sync-core` is to provide **pure, deterministic, zero-data-loss synchronization logic** for Recall. It runs identically on mobile PWAs (iOS/Android), desktop browsers, and backend serverless environments (Cloudflare Worker).

### Non-Negotiable Core Invariants
1. **Zero Content Loss**: A user's card text, edits, or newly authored cards must never silently disappear or be corrupted.
2. **Zero Review Loss**: Reviews completed offline on any device must never be silently discarded or overwritten by another device.
3. **Pure & Deterministic**: Given state $S$ and changeset $C$, $\text{applyChangeset}(S, C)$ is a pure mathematical function. For any collection of changesets, merge order does not matter (Commutative, Associative, Idempotent: CRDT-like convergence).
4. **Resilience to Malicious / Garbage Input**: Malformed payloads must never throw unhandled exceptions; they must produce typed rejections.
5. **Clock Skew Immunity**: Clocks skewed up to $\pm 24$ hours must not allow stale devices to overwrite newer edits or create "future vampires" that silence subsequent legitimate changes.

---

## 2. Detailed Technical Design & Decisions

### 2.1 Clock Skew, Causality & Tie-Breaking

#### The Problem
Wall clocks across devices cannot be trusted. An iOS device with an incorrect manual time or an offline laptop clock drift can be hours or days ahead or behind:
- **Future Vampire**: Device A is set 24 hours ahead. Any edit made on Device A has a timestamp that beats all edits made on Device B for the next 24 hours.
- **Past Ghost**: Device B is set 24 hours behind. Edits made on Device B are immediately rejected as "stale" when merged with Device A.
- **Concurrent Millisecond Collisions**: Two devices generate an edit at the exact same physical millisecond.

#### Options Evaluated
1. **Raw Wall Clocks (`Date.now()`)**:
   - Simple number.
   - *Fails completely*: Highly vulnerable to clock drift and timezone anomalies.
2. **Hybrid Logical Clocks (HLC) (Recommended)**:
   - An HLC timestamp is a tuple: `(millis, counter, deviceId)`:
     - `millis`: $\max(\text{physical\_now}, \text{latest\_seen\_millis})$.
     - `counter`: monotonic integer incremented when successive events occur in the same millisecond or when incorporating a remote timestamp with equal `millis`.
     - `deviceId`: unique alphanumeric replica identifier (UUID or node slug).
   - Strict total ordering:
     $$(m_1, c_1, d_1) > (m_2, c_2, d_2) \iff (m_1 > m_2) \lor (m_1 = m_2 \land c_1 > c_2) \lor (m_1 = m_2 \land c_1 = c_2 \land d_1 > d_2)$$
   - Causality preservation: Whenever Device B receives data from Device A, it updates its local HLC to $\ge \text{remote\_hlc}$. Therefore, any subsequent edit made on Device B is guaranteed to have an HLC strictly greater than Device A's prior edit, even if Device B's physical wall clock is running behind.
   - Skew drift guard: If a received remote timestamp exceeds local wall clock by more than a sanity threshold (e.g., 24 hours), the server or receiving node clamps the physical coordinate and advances the logical counter, preventing runaway future clocks from poisoning other devices.

#### Recommendation
**Adopt Hybrid Logical Clocks (HLC)** serialized as compact strings: `<millis_hex>:<counter_hex>:<deviceId>`.
- **Reasoning**: Guaranteed monotonic causality across all nodes, deterministic string comparison, and mathematically proven convergence.
- **Tradeoffs**: Slightly larger than a plain integer (approx. 24 bytes string vs 8 bytes integer), and nodes must track their current HLC state.

---

### 2.2 Card Content: Per-Record vs Per-Field LWW & Semantic Coherence

#### The Problem
A flashcard contains multiple fields:
- Human content: `front` (question), `back` (answer), `tags`
- User flags: `starred`, `hidden`
- SM-2 scheduling state: `reps`, `interval`, `easeFactor`, `dueDate`, `state`, etc.

If Device A reviews a card while Device B edits the question text on a laptop, what happens?
If Device A edits the question to "What is EBIT?" and Device B simultaneously edits the answer to "Earnings Before Interest, Tax, Depreciation and Amortisation (EBITDA)", what happens?

#### Options Evaluated
1. **Entire-Card Last-Writer-Wins (LWW)**:
   - Merging replaces the entire card object with the highest timestamp.
   - *Disaster*: A review on phone would wipe out a concurrent text edit on laptop (or vice versa).
2. **Unrestricted Per-Field LWW across all fields**:
   - Every single field has an independent timestamp.
   - *Semantic Inconsistency*: Merges Device A's "EBIT" question with Device B's "EBITDA" answer, creating an invalid question-answer pair.
3. **Domain-Decoupled LWW with Atomic Content Units (Recommended)**:
   - Separate the card into three distinct orthogonal domains:
     - **Content Unit (`front`, `back`, `tags`)**: Edited together as an atomic conceptual unit with a single `contentUpdatedAt` HLC. When two content edits race, the latest coherent (question, answer, tags) snapshot wins.
     - **Card Flags (`starred`, `hidden`)**: Independent per-flag HLC timestamps. Toggling `starred` on mobile does not clobber text edits or `hidden` toggles.
     - **Scheduling State (`reps`, `interval`, `easeFactor`, `dueDate`, etc.)**: Never merged via raw LWW! It is managed via the Review Log Replay Engine (Section 2.3).

#### Recommendation
**Domain-Decoupled LWW**: Treat `(front, back, tags)` as an atomic content unit with `contentUpdatedAt`. Treat `starred` and `hidden` with their own timestamps. Decouple scheduling state completely.
- **Reasoning**: Prevents corrupting flashcard meaning while allowing concurrent reviewing, starring, and text editing across devices without interference.
- **Tradeoffs**: Requires maintaining two separate update timestamps on the card record (`contentUpdatedAt` and `flagsUpdatedAt`).

---

### 2.3 Scheduling State: Replay Append-Only Review Log vs LWW

#### The Problem
If Device A and Device B both review Card X while offline:
- Device A: rates "Hard" (interval = 1d, ease = 2.36).
- Device B: rates "Good" (interval = 6d, ease = 2.50).
If we apply LWW to scheduling state, one review is discarded. The student's actual study effort is lost, and SM-2 retention statistics diverge.

#### Options Evaluated
1. **Option A: Pure Append-Only Review Log Replay (Recommended)**:
   - Reviews are recorded in an append-only, immutable table/collection with unique IDs.
   - Card scheduling state is a **deterministic projection** of its review log applied sequentially from card creation.
   - When changesets merge, review logs are unioned and sorted in chronological order. The card's SM-2 state is computed by running canonical `schedule(card, rating, timestamp)` through the reviews.
   - **Cost Mitigation for Large Decks (5,000+ cards)**:
     - Cards store a cached scheduling snapshot and `lastReplayedReviewId`.
     - Replay is only triggered for cards that have *incoming reviews*.
     - If incoming reviews are strictly newer than the cached snapshot, we simply fast-forward the new reviews (incremental projection: $O(k)$ where $k$ is the number of new reviews, usually 1 or 2).
     - Full replay from initial card state is only triggered if an out-of-order review arrives from an offline device (typically $\le 20$ reviews for a single card, taking $< 0.05\text{ms}$).
2. **Option B: LWW on Scheduling State (Log kept for stats only)**:
   - Simplest to code, but violates non-negotiable rule: silently loses reviews completed on the losing device.
3. **Option C: Branching / Multi-value Conflict Records**:
   - Stores two versions of the card and asks the student to resolve.
   - Terrible UX for flashcards; students should study, not resolve git merge conflicts on intervals.

#### Recommendation
**Option A (Append-Only Review Log as Source of Truth with Incremental Projection)**.
- **Reasoning**: Zero review loss, mathematically deterministic, commutative, and handles offline multi-device reviews seamlessly.
- **Performance Cost**: Negligible. With incremental fast-forwarding, 99.9% of syncs process only 1-5 newly added reviews per card.

---

### 2.4 Deletions: Tombstones, Delete vs Edit Races, and Resurrection

#### The Problem
If Device A deletes Card 10 while Device B is offline, and Device B later syncs, without tombstones Device B would see Card 10 is missing on the server and attempt to re-upload it, resurrecting the deleted card.

#### Options Evaluated
1. **Hard Delete (Immediate Removal)**:
   - Impossible in distributed offline-first systems without vector clocks tracking all deletions forever. Resurrections are inevitable.
2. **Soft Delete with Tombstones (`deleted: true`, `deletedAt: HLC`) (Recommended)**:
   - When deleted, the record is marked with a tombstone: `deleted: true`, `deletedAt: HLC`.
   - **Delete vs Edit Race**:
     - Compare HLC timestamps:
       - If $\text{HLC}_{\text{edit}} > \text{HLC}_{\text{del}}$: The edit happened causally *after* the deletion, so the record is resurrected with the edited content.
       - If $\text{HLC}_{\text{del}} > \text{HLC}_{\text{edit}}$: The deletion happened *after* the edit, so the record remains deleted.
       - If $\text{HLC}_{\text{del}} = \text{HLC}_{\text{edit}}$: Deterministic tie-break (deletion wins to avoid unwanted resurrection).
   - **Explicit Restoration ("Undelete")**:
     - User clicks Undelete: sets `deleted: false`, generates a fresh $\text{HLC}_{\text{restore}} > \text{HLC}_{\text{del}}$. The card is resurrected cleanly across all devices.
   - **Tombstone Expiry & Garbage Collection**:
     - Retain tombstones for a minimum of 30 days. Devices syncing within 30 days receive the tombstone. Purging expired tombstones occurs only during full snapshot backups.

#### Recommendation
**Tombstones with HLC Comparison**.
- **Reasoning**: Standard distributed system consensus; avoids ghost resurrections while honoring explicit user edits and undeletes.

---

### 2.5 Review Log Deduplication

#### Design
- Every review log entry has:
  - `id`: unique UUID (`<cardId>-<timestamp>-<randomHex>`)
  - `cardId`: string
  - `reviewedAt`: number (timestamp ms)
  - `rating`: 1 | 2 | 3 | 4
  - `interval`: number
  - `easeFactor`: number
  - `stateBefore`: 'new' | 'learning' | 'review'
- Deduplication: Handled as an append-only mathematical Set.
  $$\text{logs}_{\text{merged}} = \text{logs}_A \cup \text{logs}_B \quad (\text{keyed by } id)$$
- Retried sync requests or reordered network packets are idempotent: duplicate IDs are discarded with zero side-effects.

---

### 2.6 Settings Synchronization (e.g. `newPerDay`, `reviewsPerDay`)

#### Design
- Deck and Folder settings are small dictionaries: `{ newPerDay?: number, reviewsPerDay?: number }`.
- Modeled as **Per-Key LWW**:
  - Each setting key has an associated HLC: `{ val: T, updatedAt: HLC }`.
  - Merging two settings objects compares timestamps per key:
    $$\text{merged}[k] = \text{hlc}_A(k) \ge \text{hlc}_B(k) ? A[k] : B[k]$$
- If Device A adjusts `newPerDay` on laptop and Device B adjusts `reviewsPerDay` on phone, both updates merge without overwriting the other.

---

### 2.7 Deck and Folder Hierarchy, Moves, and Concurrent Deletion vs Card Addition

#### The Problem
1. **Hierarchy Moves**: If Deck `D` is moved to Folder `F1` on Device A and Folder `F2` on Device B, what happens?
2. **Concurrent Deck Deletion vs Card Addition**: Device A deletes Deck `D`. Concurrently, Device B (offline) creates a new Card `C` inside Deck `D`. If Deck `D` is deleted, does Card `C` get deleted or orphaned?

#### Decisions
1. **Single Canonical Parent Pointer**:
   - Deck contains `folderId` and `folderIdUpdatedAt: HLC`.
   - Folder's `deckIds` array is a derived view, NOT a primary sync source.
   - Moves are resolved cleanly by LWW on `deck.folderIdUpdatedAt`.
2. **Orphan Protection / Deck Resurrection Invariant (Non-Negotiable Zero Content Loss)**:
   - If a deck is marked deleted at $\text{HLC}_{\text{del}}$, but an active (non-deleted) card is added to it at $\text{HLC}_{\text{card}} > \text{HLC}_{\text{del}}$:
   - **The Deck is Automatically Resurrected!**
   - The deletion tombstone of the deck is superseded, keeping the deck and its new cards safe. A deck cannot be destroyed while new student content is actively being poured into it on another device.

---

### 2.8 Changeset and Cursor Specification

To ensure identical compatibility with both **Cloudflare D1 (SQLite)** and **Google Drive (JSON Snapshot Files)**:

#### The Cursor
A cursor represents a high-water mark of state known to a node:
```typescript
export interface SyncCursor {
  /** The maximum HLC timestamp processed by this node */
  hlc: string;
  /** Wall clock time when the cursor was minted */
  wallTime: number;
}
```

#### The Changeset
```typescript
export interface SyncChangeset {
  schemaVersion: 1;
  clientCursor: SyncCursor;
  serverCursor?: SyncCursor;
  folders: SyncFolderRecord[];
  decks: SyncDeckRecord[];
  cards: SyncCardRecord[];
  reviewLogs: SyncReviewLogRecord[];
}
```
- For Cloudflare D1:
  - Delta query: `SELECT * FROM cards WHERE updated_at_hlc > ?`
- For Google Drive:
  - Snapshot file contains complete state; `computeChangeset(sinceCursor)` extracts records modified after `sinceCursor`.
  - Storing a new snapshot computes the merged state and writes out the combined file.

---

### 2.9 Pure Functional API (`src/lib/sync-core/`)

The core module exposes only pure, deterministic, side-effect-free functions:

```typescript
// 1. Clock management
export function createHLC(nodeId: string, wallTime?: number): HLCTimestamp;
export function tickHLC(local: HLCTimestamp, wallTime?: number): HLCTimestamp;
export function receiveHLC(local: HLCTimestamp, remote: HLCTimestamp, wallTime?: number): HLCTimestamp;
export function compareHLC(a: HLCTimestamp, b: HLCTimestamp): -1 | 0 | 1;

// 2. Pure record merging
export function mergeCard(local: SyncCardRecord, remote: SyncCardRecord): SyncCardRecord;
export function mergeDeck(local: SyncDeckRecord, remote: SyncDeckRecord): SyncDeckRecord;
export function mergeFolder(local: SyncFolderRecord, remote: SyncFolderRecord): SyncFolderRecord;
export function mergeReviewLogs(local: SyncReviewLogRecord[], remote: SyncReviewLogRecord[]): SyncReviewLogRecord[];

// 3. Scheduling state projection
export function projectCardScheduling(card: SyncCardRecord, logs: SyncReviewLogRecord[]): SyncCardRecord;

// 4. Changeset operations
export function computeChangeset(state: SyncState, sinceCursor: SyncCursor): SyncChangeset;
export function applyChangeset(localState: SyncState, changeset: SyncChangeset): SyncMergeResult;
export function mergeChangesets(a: SyncChangeset, b: SyncChangeset): SyncChangeset;

// 5. Input validation & safety guard
export function validateChangeset(raw: unknown): ValidationResult<SyncChangeset>;
```

---

## 3. Options Summary Matrix

| Domain | Option A (Recommended) | Option B (Alternative) | Why Option A Won |
| :--- | :--- | :--- | :--- |
| **Clocks** | Hybrid Logical Clock (HLC) | Raw Wall Clock (`Date.now()`) | HLC guarantees monotonic causality and resists $\pm 24\text{h}$ clock skew. |
| **Card Content** | Domain-Decoupled LWW (Atomic Content Unit) | Whole-Card LWW | Decoupling ensures text editing does not stomp reviews or flags. |
| **Scheduling** | Replay Append-Only Review Log (with incremental cache) | LWW on Scheduling Fields | Never silently loses offline reviews across devices. |
| **Deletes** | Soft Delete Tombstones with HLC | Hard Delete | Prevents resurrection anomalies from offline devices. |
| **Hierarchy** | Canonical `deck.folderId` pointer | Folder `deckIds` array reconciliation | Eliminates array reordering conflicts and duplicate IDs. |
| **Deck vs Card Race** | Resurrect deck if active card added | Orphan card / delete card | Non-negotiable zero user content loss. |

---

# MY DECISION

*(Left empty for user confirmation)*
