# Master Session: Circular Wheel Physics, Spacing Fixes, Collapsible Sidebar & Mobile Vertical Overhaul

## Status
- [x] **Phase 1**: Restore the True Circular "Wheel" Animation & Progress Bar in Casual Mode (`src/modes/FlashcardMode.tsx`)
  - [x] Implement dual-card arc choreographer with circular wheel constants (`SWIPE_THRESHOLD_PX`, `FLIP_DURATION_MS`, `WHEEL_LOCK_MS`, `EXIT_OFFSET_X`, `EXIT_ARC_LIFT_Y`, `EXIT_ROTATION_DEG`, `ENTER_ARC_DROP_Y`, `ENTER_ROTATION_DEG`)
  - [x] Render subtle stacked wheel depth cards (±1 / ±2 peek edges) behind active card
  - [x] Restore continuous progress bar fill + interactive pagination dots / range scrubber
  - [x] Verify `node scripts/perf/compare.mjs` passes with 0 regressions
- [x] **Phase 2**: Fix Desktop Study Mode Spacing, Clipped Top-Bar Items & Card Stage Proportions
  - [x] Fix clipped top/secondary filter bar items in `GlobalReviewMode.tsx`, `ReviewMode.tsx`, `FlashcardMode.tsx` (`min-h-[48px]`, `py-1 -my-1` on scrollable strips, `h-8` pills)
  - [x] Fix desktop card stage and action footer proportions (`max-w-[720px] min-h-[360px] h-[min(460px,56vh)]`, 20px-24px separation)
- [x] **Phase 3**: Desktop & Mobile Sidebar Overhaul (`src/components/Sidebar.tsx` & `src/App.tsx`)
  - [x] Remove `Sync Folder` widget from `Sidebar.tsx` on desktop and mobile
  - [x] Remove folder drag-and-drop / reordering handlers; preserve canonical order (`AC116`, `AC113`, `Law and Business`)
  - [x] Add collapsible sidebar toggle (`PanelLeftClose`/`PanelLeftOpen`, shortcut `Ctrl+\` or `[`, persisted in `localStorage`) with 68px rail state
  - [x] Make streak review widget interactive: clicking Review launches `GlobalReviewMode`, hovering/tapping day dots displays inline micro-summary
- [x] **Phase 4**: Fix Mobile White Top/Bottom Bars, Restore Stats to Mobile Homepage, Replace Bottom Stats Tab, and Implement Quizlet-Grade Vertical Mobile Flashcards
  - [x] Eliminate iPhone Safari white status/URL bars: sync `colorScheme = 'dark'`, `theme-color` meta tags, and root backgrounds
  - [x] Restore `StudyHistorySection` to mobile homepage in `DashboardHome.tsx`
  - [x] Replace 4th bottom nav tab with `Match` (Quick Match Game) in `BottomNav.tsx` and `App.tsx`
  - [x] Implement Quizlet-style vertical mobile flashcard ergonomics (`aspect-[3/4]` or tall `flex-1` vertical stage, 44px top bar, stacked Dr/Cr, thumb-zone controls)
- [x] **Phase 5**: Dual-Viewport Verification & Cloudflare Live Deployment
  - [x] Automated regression tests passing (791/791 Vitest tests, `npm run typecheck` clean, `compare.mjs` 0% regression, `npm run build` clean)
  - [x] Deploy live via `npx wrangler deploy` to `https://recall.recall-flashcards.workers.dev` (Version ID: `842892d1-8685-4d6e-bd8e-adc386a203d8`)
  - [x] Live HTTP 200 OK verified across Cloudflare edge CDN
