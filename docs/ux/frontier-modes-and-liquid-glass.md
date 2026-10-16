# Frontier Master Session: Bug Resolution, Liquid Glass Architecture & Study Modes

## Status

- [x] **Part 1.1**: Fix Duplicate Deck Creation on CSV Import (idempotency & single creation pipeline) + unit test
- [x] **Part 1.2**: Smart List Detection & Structured Card Formatting (`src/lib/cardContentFormatter.ts` + renderer integration across `FlipCard`, `FlashcardMode`, `LearnMode`, `TestMode`, `Browse`) + unit tests
- [x] **Part 1.3**: Fix Top Header Overlap & Bottom Clipping in Browse / Deck Editor & Study Views (`App.tsx`, `AppHeader.tsx`, `DeckEditor.tsx`, study modes)
- [x] **Part 1.4**: Mobile Full-Screen Utilization (`100dvh`) & iOS Add-to-Home-Screen Safe-Area Clearance (`env(safe-area-inset-top)`) + portrait mobile cards
- [x] **Part 2**: Elevated Liquid Glass Design System (Desktop reflective glass with multi-layer specular borders, `blur(28px) saturate(180%)`, diagonal sheen, ambient aurora blooms vs. Mobile zero-lag crisp glass)
- [x] **Part 3 - Feature 1**: Combine Flashcard Sets (`src/components/CombineDecksModal.tsx` & Library / Command Palette integration) + unit tests
- [x] **Part 3 - Feature 2**: Learn Mode (`src/modes/LearnMode.tsx` — Quizlet Learn adaptive mastery 0->1->2, rounds of 7, MC/TF/Written, smart accounting >60 char adaptation, missed card loop, override button, options popover) + unit tests
- [x] **Part 3 - Feature 3**: Test Mode (`src/modes/TestMode.tsx` — Configurable practice exam generator with MC, TF, Matching, Written, Exam vs Instant Check mode, Diagnostic Report, score recalculation on override, Retest Missed) + unit tests
- [x] **Part 3 - Feature 4**: Blocks Game Mode (`src/modes/BlocksMode.tsx` — Quizlet Blocks 8x8 grid puzzle + retrieval, 3 polyomino pieces per round, drag-and-drop & tap-to-place, row/column simultaneous line clears + combos, question phase after 3 pieces, game over detection & high score persistence) + unit tests
- [x] **Part 4**: Unified Navigation & Entry Points (`StudyOptionsModal.tsx` 2-column bento grid for all 6 modes, `AppHeader.tsx` mode switcher `Review | Learn | Flashcards | Test | Blocks | Match | Browse` with `history.pushState` / `popstate`)
- [x] **Part 5**: Verification, Playwright Visual & Ergonomic Audit (`1440x900` & `390x844`), Perf Gate (`compare.mjs`), Build & Live Cloudflare Deployment (`npx wrangler deploy`)

---

## Architecture & Implementation Notes

### Part 1.1: Duplicate Deck Creation Fix
- Added a synchronous `commitLockRef` + `isCommitting` button disable in `ImportModal.tsx` and `CreateDeckModal.tsx` so async `getBackupManager().notifyBeforeRiskyOperation()` cannot allow concurrent submissions.
- Added `prevOpenRef` transition tracking and `lastSeedNonceRef` deduplication in `ImportModal.tsx`, plus `e.stopPropagation()` on file drops so parent window drop listeners never double-fire.
- Added a 2.5s idempotency signature guard in `StoreContext.addDeck` so identical back-to-back deck creation calls return the existing deck.
- Updated `CloudSyncAdapter.syncNow` (`src/lib/sync/syncAdapter.ts`) to re-ingest `this.repository.getData()` after `await this.fetchFn(...)` resolves so local deck additions made during an in-flight sync are preserved.

### Part 1.2: Smart List Detection & Structured Card Formatting
- Created `src/lib/cardContentFormatter.ts` with `splitInlineNumberedList`, `splitInlineBulletList`, `parseCardBlocks`, and `hasStructuredCardFormatting`.
- Handles inline sequential numbered lists (`1. ... 2. ... 3. ...`, `1) ...`, `(1) ...`) while strictly validating sequence progression (`expected === 1 -> 2 -> 3...`) so decimals (`£1,200.50`), dates, and accounting standards (`ISA (UK) 315`, `IAS 1.15`) are never split.
- Promotes 3+ newline-separated lines without prefixes into clean vertical bullet lists (`space-y-2`), and preserves accounting journal entry (`Dr ... | Cr ...`) formatting.

### Part 1.3, Part 1.4 & Part 2: Header / Scroll Architecture, Safe-Area Clearance & Elevated Liquid Glass
- Fixed `<main>` in `src/App.tsx` to use `flex-1 min-h-0 overflow-y-auto` with `pt-3 pb-24` on mobile and `md:pt-5 md:pb-16` on desktop (removing the conflicting `lg:py-4` override that previously clipped the bottom of `DeckEditorView`).
- Made `AppHeader.tsx` a non-overlapping `shrink-0` bar with balanced top/bottom padding, responsive search width when `activeDeck` is open, compact mode pills on desktop (`1024px-1920px`), and a secondary horizontally scrollable mode strip on mobile (`< 1024px`) when inside `Browse`.
- Removed fixed `h-11 sm:h-14` height on `ReviewMode` `<header>` so iOS standalone safe-area top padding expands the header cleanly without clipping, and made `< 640px` flashcards full-height portrait cards (`max-sm:flex-1 max-sm:h-full max-sm:min-h-0 max-sm:max-h-full`).
- Added Desktop (`@media (min-width: 768px)`) Reflective Liquid Glass (`backdrop-filter: blur(28px) saturate(180%)`, multi-layer specular borders `0.22` top/left tapering to `0.06` bottom/right, `inset 0 1px 0 0 rgba(255,255,255,0.16)`, diagonal surface sheen, and `.study-stage-aurora`) vs. Mobile (`@media (max-width: 767px)`) crisp zero-lag glass in `src/index.css` and `FlipCard.tsx`.

### Part 3 - Feature 1: Combine Flashcard Sets
- Created `src/components/CombineDecksModal.tsx` with folder-grouped interactive checklist, `"Select all in folder"` pills, live `"X sets selected · Y total cards"` counter, auto-suggested title, target folder selector (or inline new folder creation), deduplication toggle (`resolveDuplicates(..., 'merge')`), and scheduling toggle (`"Start fresh as New cards"` vs. `"Preserve SRS progress"`).
- Wired `Combine Sets` into `LibraryView.tsx` header bar, `CommandPalette.tsx` footer, and `App.tsx`.

### Part 3 - Feature 2: Learn Mode (`src/modes/LearnMode.tsx`)
- Implemented Quizlet-inspired adaptive mastery (`0 = Still Learning`, `1 = Familiar`, `2 = Mastered`) in focused rounds of 7 questions with a live segmented progress bar.
- Stage 1 (`0 -> 1`) presents 4-option Multiple Choice or True / False; Stage 2 (`1 -> 2`) presents Written / Type-In for concise answers (`<= 60 chars`) and applies Smart Accounting Adaptation for long answers (`> 60 chars`), automatically flipping prompt direction to ask for the concise term or adapting to Structured Recall.
- Missed cards show a Liquid Glass correction comparison panel, re-queue at the end of the current round until answered right, and include an instant `"Override: I was right"` button.

### Part 3 - Feature 3: Customizable Test Mode (`src/modes/TestMode.tsx`)
- Implemented Practice Exam Generator with configurable Question Count (`10`, `20`, `30`, `Max`, or custom input), Question Types (`Multiple Choice`, `True / False`, `Matching` matrix, `Written`), Card Scope (`All`, `Due & Learning`, `Weak Spots`, `Starred`), and Format (`Exam Mode` vs. `Instant Check`).
- Built Luminous Diagnostic Report with percentage score ring, breakdown by question type, filterable question review (`All`, `Incorrect`, `Flagged`), `"Override: Mark as Correct"` button (which dynamically recalculates the score), and `Retest Missed` / `Practice Missed in Learn Mode` actions.

### Part 3 - Feature 4: Blocks Game Mode (`src/modes/BlocksMode.tsx`)
- Implemented Quizlet Blocks 8x8 grid puzzle + active recall game mode with split-screen desktop and thumb-friendly mobile layout.
- Deals 3 glossy bevelled jewel polyomino shapes per round (drag-and-drop with live ghost preview + tap-to-place), awards `+10 pts/cell`, and clears completed 8-cell horizontal rows and vertical columns simultaneously with combo multipliers (`1 line = +100`, `2 lines = +250`, `3 lines = +450`, `4+ lines = +700`).
- Transitions to Question Phase after all 3 pieces are placed (`+25 pts` bonus and 3 new pieces on correct answer; re-prompts on wrong/`"Don't know"`), detects Game Over when no remaining tray piece can fit anywhere on the 8x8 board, and persists High Score via repository settings (`readSetting` / `writeSetting`).

### Part 4: Unified Navigation & Entry Points
- Extended `StudyMode` union (`'review' | 'learn' | 'flashcards' | 'test' | 'blocks' | 'match' | 'browse'`) and `MODES` in `TopNav.tsx`.
- Upgraded `StudyOptionsModal.tsx` to a 2-column bento grid (`grid-cols-1 sm:grid-cols-2 gap-2.5`) featuring all 6 study modes.
- Updated `App.tsx` hash routing (`computeHash` / `parseHash`) and `AppHeader.tsx` desktop & mobile mode switcher strips so browser Back/Forward (`history.pushState` / `popstate`) works seamlessly across all modes.

### Part 5: Verification, Playwright Audit & Live Deployment
- **Typecheck & Tests**: `npm run typecheck` and `npm test -- --run` passed across all 88 test files (`806` tests passing, including new unit tests for `ImportModal`, `cardContentFormatter`, `CombineDecksModal`, `LearnMode`, `TestMode`, and `BlocksMode`).
- **Casual Mode Performance Gate**: `node scripts/perf/compare.mjs` passed with `0%` regression across all metrics (`src/modes/FlashcardMode.tsx` untouched).
- **Playwright Desktop (`1440x900`) & Mobile (`390x844`) Audit**: Verified Combine Sets modal merge flow, Browse header non-overlap (`headerBottom === mainTop === 61px`), Learn Mode live mastery bar, Test Mode configuration + Diagnostic Report, and Blocks Mode 8x8 grid + thumb-zone tray with zero horizontal overflow on 390px mobile.
- **Live Cloudflare Deployment**: Deployed via `npx wrangler deploy` to `https://recall.recall-flashcards.workers.dev` (Worker Version ID: `cf65bde1-7ea4-43fb-9e62-82c62a6b16d0`).


