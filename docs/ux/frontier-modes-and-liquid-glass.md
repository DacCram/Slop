# Frontier Master Session: Bug Resolution, Liquid Glass Architecture & Study Modes

## Status

- [x] **Part 1.1**: Fix Duplicate Deck Creation on CSV Import (idempotency & single creation pipeline) + unit test
- [x] **Part 1.2**: Smart List Detection & Structured Card Formatting (`src/lib/cardContentFormatter.ts` + renderer integration across `FlipCard`, `FlashcardMode`, `LearnMode`, `TestMode`, `Browse`) + unit tests
- [ ] **Part 1.3**: Fix Top Header Overlap & Bottom Clipping in Browse / Deck Editor & Study Views (`App.tsx`, `AppHeader.tsx`, `DeckEditor.tsx`, study modes)
- [ ] **Part 1.4**: Mobile Full-Screen Utilization (`100dvh`) & iOS Add-to-Home-Screen Safe-Area Clearance (`env(safe-area-inset-top)`) + portrait mobile cards
- [ ] **Part 2**: Elevated Liquid Glass Design System (Desktop reflective glass with multi-layer specular borders, `blur(28px) saturate(180%)`, diagonal sheen, ambient aurora blooms vs. Mobile zero-lag crisp glass)
- [ ] **Part 3 - Feature 1**: Combine Flashcard Sets (`src/components/CombineDecksModal.tsx` & Library / Command Palette integration) + unit tests
- [ ] **Part 3 - Feature 2**: Learn Mode (`src/modes/LearnMode.tsx` — Quizlet Learn adaptive mastery 0->1->2, rounds of 7, MC/TF/Written, smart accounting >60 char adaptation, missed card loop, override button, options popover) + unit tests
- [ ] **Part 3 - Feature 3**: Test Mode (`src/modes/TestMode.tsx` — Configurable practice exam generator with MC, TF, Matching, Written, Exam vs Instant Check mode, Diagnostic Report, score recalculation on override, Retest Missed) + unit tests
- [ ] **Part 3 - Feature 4**: Blocks Game Mode (`src/modes/BlocksMode.tsx` — Quizlet Blocks 8x8 grid puzzle + retrieval, 3 polyomino pieces per round, drag-and-drop & tap-to-place, row/column simultaneous line clears + combos, question phase after 3 pieces, game over detection & high score persistence) + unit tests
- [ ] **Part 4**: Unified Navigation & Entry Points (`StudyOptionsModal.tsx` 2-column bento grid for all 6 modes, `AppHeader.tsx` mode switcher `Review | Learn | Flashcards | Test | Games | Browse` with `history.pushState` / `popstate`)
- [ ] **Part 5**: Verification, Playwright Visual & Ergonomic Audit (`1440x900` & `390x844`), Perf Gate (`compare.mjs`), Build & Live Cloudflare Deployment (`npx wrangler deploy`)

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
