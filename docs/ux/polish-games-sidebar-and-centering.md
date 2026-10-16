# Polish Games, Sidebar, Combine Sets, Block Placement & PC Centering

## Status
- [x] Step 1: Fix Mobile & Desktop Homepage Mode Pill Sizing & Remove Combine Sets from Homepage (`src/modes/DashboardHome.tsx`)
- [x] Step 2: Create Games Hub Modal/Launcher & Replace Match with Games in BottomNav (`src/components/GamesHubModal.tsx`, `src/components/BottomNav.tsx`, `src/App.tsx`)
- [x] Step 3: Declutter Sidebar.tsx: Collapsible Sections, Remove Combine Sets, Replace Blocks Game with Games, Smaller Mobile Streak Widget
- [x] Step 4: Move Combine Sets into Folder View & Deck Settings Menu (`LibraryView.tsx`, `DashboardHome.tsx`, `StudyOptionsModal.tsx`, `DeckGridCard`)
- [x] Step 5: Add Source Set/Folder Selector to `BlocksMode`, `TestMode`, and `LearnMode` (`src/components/StudySourceSelector.tsx`)
- [x] Step 6: Fix PC Centering in `LearnMode`, `TestMode`, `BlocksMode`, `MatchMode` + Fix Janky Blocks Placement on PC
- [x] Step 7: Harmonize Flashcard Gradient & Stage Background With Theme (`src/index.css`, `src/components/FlipCard.tsx`)
- [x] Step 8: Automated Tests, Dual-Viewport Playwright Audit & Live Cloudflare Deploy (`npx wrangler deploy`)

---

## Session Overview & Log
Initial baseline established:
- 91 test files passing (820 tests)
- 0 TypeScript errors
- Master branch clean

### Step 1 Complete (commit 60721d6)
- Homepage Today card mode pills made strictly uniform (36px h-9, rounded-full, whitespace-nowrap).
- Combine Sets removed from Homepage Today card.
- Blocks replaced with Games hub launcher button.
- Course command bar updated with uniform pills.

### Step 2 Complete (commit 74afdb6)
- Created `GamesHubModal.tsx` Liquid Glass games launcher with course folder / deck source selector and luminous Blocks & Match bento cards.
- BottomNav 4th tab upgraded from Match to Games (`Gamepad2`).
- BottomNav 99+ badge made compact (`min-w-[15px] h-3.5 text-[9px]`) with unobstructed positioning.
- Virtual deck synthesis for all courses and folders wired in `App.tsx`.

### Step 3 Complete (commit e074e7d)
- Decluttered `Sidebar.tsx`:
  - `MODES & TOOLS` section now collapsible with rotating ChevronDown; badge labels quieted; `Blocks Game` replaced with `Games` (`Gamepad2`); `Combine Sets` removed.
  - `YOUR FOLDERS` section now collapsible with rotating ChevronDown; `+ New` button stays independently clickable with `e.stopPropagation()`.
  - State persisted via repository settings (`recall.sidebar.modesCollapsed`, `recall.sidebar.foldersCollapsed`).
  - Mobile streak widget compacted into single sleek row (`{streak} day streak · {today} today` + h-7 Review button).
  - Mobile sync and backup status compacted into single horizontal glass row (`🟢 Synced · 🛡️ Protected [↻] [⚙️]`), reclaiming ~90px vertical drawer space.
  - Sidebar unit tests updated and passing (8 tests).

### Step 4 Complete (commit 1dc7490)
- Moved Combine Sets into course folder views and deck settings:
  - `CombineDecksModal.tsx`: supports `initialDeckIds` to pre-check specified decks, and `initialFolderId` with a folder scope filter pill (`[ Only <Folder> Sets ]` vs `[ All Courses / All Sets ]`).
  - `StudyOptionsModal.tsx`: added `Combine Sets` tool in modal footer alongside `Open in Deck Editor` to combine the active deck with other sets in 1 tap.
  - `LibraryView.tsx` & `DashboardHome.tsx`: course folder command bars wire `onCombineSets(activeFolderId)` to open pre-scoped combine workflow.
  - All unit tests passing (3 tests in `CombineDecksModal.test.tsx`).

### Step 5 Complete (commit f181a06)
- Built `<StudySourceSelector />` (`src/components/StudySourceSelector.tsx`):
  - Compact trigger pill showing active source (All Courses, Course Folder with color dot, or specific set) and dropdown chevron.
  - Dropdown menu allows 1-click source switching across All Courses, Course Folders, and Individual Sets with real-time card counts.
  - Integrated into `BlocksMode.tsx`, `TestMode.tsx`, and `LearnMode.tsx`.
  - Wired `onSelectSource` handler in `App.tsx` leveraging existing virtual deck synthesis.
  - Unit tests created and passing (2 tests in `StudySourceSelector.test.tsx`).

### Step 6 Complete (commit 31a5b89)
- Centered desktop PC workspace across `LearnMode`, `TestMode`, `BlocksMode`, and `MatchMode`:
  - Expanded `isStudyView` in `src/App.tsx` to include `learn`, `test`, and `blocks` alongside `review`, `flashcards`, and `match`, eliminating nested double scrollbars and superfluous dashboard header padding.
  - Wrapped `BlocksMode`, `LearnMode`, and `TestMode` in standard full-viewport workspace shells (`relative w-full h-full max-h-dvh overflow-y-auto flex flex-col p-3 sm:p-6 lg:p-8` with inner `mx-auto my-auto flex flex-col gap-4 max-w-4xl/5xl`).
  - Fixed janky PC polyomino block placement in `BlocksMode.tsx`: implemented `resolvePlacementAnchor(board, shape, row, col)` with automatic boundary clamping (guaranteeing pieces within grid bounds) and magnetic 1-cell snap.
  - Wired `resolvePlacementAnchor` into both `handlePlacePieceAt` and `ghostPreview` for instantaneous, intuitive hover feedback and single-click placement.
  - Unit tests added and passing in `BlocksMode.test.tsx` (4 tests).

### Step 7 Complete (commit e10cc2d)
- Harmonized flashcard gradient & stage background with dark theme:
  - Updated dark theme `.liquid-glass-card` (used across `FlipCard.tsx` faces) on both Desktop and Mobile to rich deep midnight-slate glass: `linear-gradient(165deg, rgba(25, 31, 45, 0.95) 0%, rgba(19, 24, 36, 0.97) 50%, rgba(16, 20, 30, 0.99) 100%)`.
  - Polished `.study-stage-aurora` pseudo-element background with subtle midnight-indigo ambient glow (`radial-gradient(circle at 50% 45%, rgba(56, 189, 248, 0.035), rgba(99, 102, 241, 0.025) 45%, transparent 75%)`), replacing harsh multicolor blotches.
  - Preserved Apple Liquid Glass specular highlights: 1px top border (`rgba(255, 255, 255, 0.22)`), left border (`rgba(255, 255, 255, 0.18)`), subtle inset light-catch lines, and deep shadow.
  - Verified structured numbered lists in `FormattedCardText.tsx` with dedicated unit test in `FormattedCardText.test.ts` (13 tests passing).

### Step 8 Complete
- Comprehensive QA Verification:
  - Vitest: 93 test files passing, 831 tests passing (100% green).
  - TypeScript: 0 typecheck errors (`tsc --noEmit`).
  - Performance: `compare.mjs` verifies 0 regressions > 10% against baseline across 1x and 4x CPU throttling.
  - Production build: `npm run build` succeeds, generating PWA service worker with 53 precache entries.
- Cloudflare Workers Live Deployment:
  - Successfully deployed via `npx wrangler deploy`.
  - Production URL: `https://recall.recall-flashcards.workers.dev`
  - Current Version ID: `b34ce723-0171-4a6e-957e-3c6935cacc08`
  - Verified live endpoint responds with HTTP 200.
