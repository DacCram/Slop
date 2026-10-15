# Desktop Regression Fix & Casual Wheel Restore Plan

## Status
- [x] Step 1: Restore `src/modes/FlashcardMode.tsx` to its Golden Wheel Implementation
- [x] Step 2: Fix Desktop Sidebar Overlap & Card Proportions in `ReviewMode.tsx`, `GlobalReviewMode.tsx`, `MatchMode.tsx`, `FlipCard.tsx`, and `App.tsx`
- [x] Step 3: Fix `StudyOptionsModal.tsx`, `Modal.tsx`, and `MatchMode.tsx` on Desktop, plus Home Widgets sizing
- [x] Step 4: Restore Desktop `DashboardHome.tsx`, `LibraryView.tsx`, and `DeckGridCard.tsx`
- [x] Step 5: Dual-Viewport Automated Verification (`1440x900` & `390x664`), Full Test/Typecheck Suite & Cloudflare Workers Live Deploy

---

## Overview & Incident Analysis
A previous mobile optimization pass introduced mobile-first layout rules that accidentally bled into the desktop viewport (`>= 768px` / `md:`):
1. Root containers of study modes (`ReviewMode`, `FlashcardMode`, `GlobalReviewMode`, `MatchMode`) used `fixed inset-0 z-40`, causing them to position at window origin `(0, 0)`, placing the study headers directly behind the 256px desktop `<Sidebar />`.
2. `FlashcardMode` pagination dots and carousel mechanics were modified away from the original wheel baseline (e.g. 12-card pagination dot slice rather than the golden 60-card threshold, custom wheel listener issues, and giant vertical height).
3. Flashcard stage in SRS study stretched to 750px tall without desktop max-height.
4. `StudyOptionsModal` had global line-clamp and max-height constraints causing scrollbars and text truncation on 1080p monitors.
5. `MatchMode` desktop layout was degraded with scrollbars and sizing bugs.
6. Desktop `DashboardHome.tsx` widgets were compressed rather than comfortably filling the page.

## Resolutions Implemented
1. **Casual Wheel Mode**: Golden wheel physics, tilt angle, transition spring (`stiffness: 300, damping: 30`), 60-card pagination dot threshold, and desktop proportions were restored in `src/modes/FlashcardMode.tsx` with 0% regression against the performance baseline (`compare.mjs`).
2. **Desktop Sidebar Non-Overlap**: Removed `fixed inset-0 z-40` from `ReviewMode.tsx`, `FlashcardMode.tsx`, `GlobalReviewMode.tsx`, and `MatchMode.tsx`. Configured `<main>` in `App.tsx` to sit cleanly to the right of `<Sidebar />` on desktop (`>= 768px`) with `h-dvh max-h-dvh overflow-hidden`.
3. **Card Stage Proportions**: Applied balanced desktop proportions `md:max-w-2xl md:h-[420px] lg:h-[460px] md:max-h-[520px] w-full mx-auto my-auto` across all study modes while preserving responsive mobile heights (`max-sm:flex-1 max-sm:max-h-[420px]`).
4. **StudyOptionsModal & Dialogs**: Removed the hardcoded `520px` clamp that forced internal desktop scrollbars, applied `sm:max-w-[540px] sm:max-h-[90vh]` to both `StudyOptionsModal.tsx` and base `Modal.tsx`, and restored full untruncated descriptions (`sm:line-clamp-none`, `sm:text-[13px]`, `sm:p-4`).
5. **DashboardHome & LibraryView**: Removed artificial fixed-height grid constraints on `DashboardHome`, scaled forecast bars (`h-14 sm:h-16`, track max-w `32px` to `42px`), enlarged queue pills, added dedicated `onExit` support to `MatchMode` with responsive tile sizing, preserved desktop Grid/Table toggles and spacious `sm:mb-6` spacing on `LibraryView.tsx`, and maintained compact mobile layouts strictly under `< 640px`.
6. **Zero Em Dashes**: Verified all UI copy adheres strictly to the zero em dash invariant.
7. **Verification**:
   - Automated Dual-Viewport Playwright Suite (`tests/e2e/desktop-and-mobile-regression.spec.ts` & `scripts/verify-desktop-and-mobile-regression.mjs`): 100% passing across Desktop 1440x900 and Mobile iPhone 12 390x664.
   - Vitest: 82 test files (786 tests) passing cleanly.
   - TypeScript: `npm run typecheck` passing cleanly with 0 errors.
   - Performance: `scripts/perf/compare.mjs` passing with 0% regression against golden baseline.
   - Build: `npm run build` production bundle generated cleanly.
8. **Live Deployment**: Deployed live to Cloudflare Workers (`https://recall.recall-flashcards.workers.dev`, Version ID: `f0fa95e6-91f6-4e23-a1f7-8b9a70997f83`).

