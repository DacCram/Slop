# Desktop Regression Fix & Casual Wheel Restore Plan

## Status
- [x] Step 1: Restore `src/modes/FlashcardMode.tsx` to its Golden Wheel Implementation
- [x] Step 2: Fix Desktop Sidebar Overlap & Card Proportions in `ReviewMode.tsx`, `GlobalReviewMode.tsx`, `MatchMode.tsx`, `FlipCard.tsx`, and `App.tsx`
- [ ] Step 3: Fix `StudyOptionsModal.tsx`, `Modal.tsx`, and `MatchMode.tsx` on Desktop, plus Home Widgets sizing
- [ ] Step 4: Restore Desktop `DashboardHome.tsx`, `LibraryView.tsx`, and `DeckGridCard.tsx`
- [ ] Step 5: Dual-Viewport Playwright Verification (`1440x900` & `390x664`), Full Test/Typecheck Suite & Cloudflare Workers Live Deploy

---

## Overview & Incident Analysis
A previous mobile optimization pass introduced mobile-first layout rules that accidentally bled into the desktop viewport (`>= 768px` / `md:`):
1. Root containers of study modes (`ReviewMode`, `FlashcardMode`, `GlobalReviewMode`, `MatchMode`) used `fixed inset-0 z-40`, causing them to position at window origin `(0, 0)`, placing the study headers directly behind the 256px desktop `<Sidebar />`.
2. `FlashcardMode` pagination dots and carousel mechanics were modified away from the original wheel baseline (e.g. 12-card pagination dot slice rather than the golden 60-card threshold, custom wheel listener issues, and giant vertical height).
3. Flashcard stage in SRS study stretched to 750px tall without desktop max-height.
4. `StudyOptionsModal` had global line-clamp and max-height constraints causing scrollbars and text truncation on 1080p monitors.
5. `MatchMode` desktop layout was degraded with scrollbars and sizing bugs.
6. Desktop `DashboardHome.tsx` widgets were compressed rather than comfortably filling the page.
