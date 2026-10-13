# Elegance & UX Overhaul Progress

## Current Status
- [x] Phase 1: Remove macOS Elements & Echo "Edit Card" Design Cues (`commit 1`) - Completed
- [x] Phase 2: Zero-Scroll Desktop Homepage & Compact Interactive Analytics (`commit 2`) - Completed
- [x] Phase 3: Individual Course View Layout - Decks Above the Fold (`commit 3`) - Completed
- [x] Phase 4: Complete Rethink of the Study Library (`commit 4`) - Completed
- [x] Phase 5: Fix SRS Flashcard Drag Bug & Text Selection Bridge (`commit 5`) - Completed
- [x] Final Step: Verify, Build & Deploy to Cloudflare Workers - Completed

**Live Production URL:** https://recall.recall-flashcards.workers.dev (Worker version `75ae121b-be08-47c0-95da-6883a10dd5b7`)

---

## Phase Details & Changelog

### Phase 1: Remove macOS Elements & Echo "Edit Card" Design Cues
- Remove traffic lights (#ff5f56, #febc2e, #27c93f) from EditCardModal.
- Left-align modal title (`Edit card`) and deck subtitle.
- Replace all `⌘` shortcuts (`⌘↵`, `⌘K`) with Windows-native `Ctrl + Enter` and `Ctrl K`.
- Ensure zero `⌘` symbols across all UI components.

### Phase 2: Zero-Scroll Desktop Homepage & Compact Interactive Analytics
- Remove Courses and Decks sections from unfiltered Home (`DashboardHome.tsx`).
- Scale vertical padding and heights so Home fits without scrolling on desktop (`>= 1024px`).
- Make Today sub-cards compact (`py-2.5 px-3.5`) and interactive (click to filter/study).
- Fix 7-day forecast overflow/padding, set bar area to 64px, make day columns interactive with breakdown pill.
- Replace giant stat boxes in `StudyHistorySection.tsx` with compact single-row strip; make heatmap interactive (hover/click readout) and toggle metric between Reviews and Accuracy.
- Add interactive header pills to switch retention view between `Retention & Ratings` and `Intervals / Pace`.

### Phase 3: Individual Course View Layout - Decks Above the Fold
- Reorder Course View:
  1. Top Row: Compact Course Command Bar (`p-4`) merging header + actions.
  2. Second Row: Course Decks grid immediately below top bar (above the fold!).
  3. Third Row: Course analytics (`7-Day Forecast` and `Study History`) below decks in 2-column bento row.

### Phase 4: Complete Rethink of the Study Library
- Redesign `src/modes/LibraryView.tsx` with unified Library Command Header.
- Segmented Course filter pills + Instant Search (including card text) + Sort + View toggle (Grid vs Table) + Weak spots + Import CSV.
- Sleek deck cards (Grid View) with multi-segment progress bar and 1-click launch buttons.
- High-density compact Table View.
- Deep Card Search Results ("Matching Flashcards (X)") with direct action buttons.

### Phase 5: Fix SRS Flashcard Drag Bug & Text Selection Bridge
- In `GlobalReviewMode.tsx` and `ReviewMode.tsx`, ensure drag state always resets on pointerup/cancel/blur/selectstart and card flip/change.
- Wrap card text in `[data-selectable-text="true"]` with selectable text styles.
- Bypass drag when clicking text on mouse; allow dragging on rim or touch with spring-back physics.
- Add floating `Copy text` pill when text is selected.
- Leave `src/modes/FlashcardMode.tsx` untouched.
