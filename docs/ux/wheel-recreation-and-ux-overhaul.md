# Wheel Recreation and UX Overhaul

## Status
- [x] Phase 1: Recreate True 3D Circular Wheel Carousel & Single Unified Progress Bar in Casual Mode (`src/modes/FlashcardMode.tsx`)
- [x] Phase 2: Fix Triple Overlapping Highlight Prompts When Selecting Text (`FlipCard.tsx`, `ReviewMode.tsx`, `GlobalReviewMode.tsx`, `FlashcardMode.tsx`)
- [x] Phase 3: Fix Desktop SRS Study Mode Card Size & Button Spacing (`ReviewMode.tsx`, `GlobalReviewMode.tsx`, `FlipCard.tsx`)
- [x] Phase 4: Fix Desktop Library UX & Sidebar Top Header (`Sidebar.tsx`, `LibraryView.tsx`, `DeckGridCard.tsx`)
- [ ] Phase 5: Fix Mobile Full-Screen Viewport, Sliced Top AppHeader, BottomNav & Quizlet-Style Vertical Mobile Flashcards (`App.tsx`, `AppHeader.tsx`, `BottomNav.tsx`, `FlipCard.tsx`, etc.)
- [ ] Phase 6: Dual-Viewport Playwright Verification (1440x900 & 390x664), Full Test Suite & Live Deploy to Cloudflare Workers

---

## Architecture & Implementation Notes

### Casual Mode 3D Circular Wheel
- Circular stage with 1400px perspective.
- Peripheral peek cards (`currentIndex - 1` and `currentIndex + 1`) along circular arc.
- Snappy transition animations (180ms cubic-bezier(0.22, 1, 0.36, 1)) and continuous live drag interpolation.
- Single unified progress scrubber replacing duplicate progress trackers.
- Strict preservation of `SWIPE_THRESHOLD_PX = 90` and `FLIP_DURATION_MS = 120`.

### Text Selection Floating Pill
- Centralized in `FlipCard.tsx` (bottom-center pill `bottom-4 left-1/2 -translate-x-1/2`).
- Removed duplicate selection listeners and toolbars from `ReviewMode.tsx` and `GlobalReviewMode.tsx`.
- Unified buttons: Highlight (with Ctrl+B indicator on sm+) and Copy (with temporary Copied confirmation).

### SRS Desktop Layout
- Unified vertical flex column (`gap-6`) centering the generous card (`max-w-[780px] min-h-[420px] h-[min(470px,56vh)]`) and action controls together.
- Mobile keeps thumb-zone pinning.

### Library & Sidebar Polish
- Removed cramped `Local-first` badge from `Sidebar.tsx` header.
- Removed duplicate `Import CSV` button from `LibraryView.tsx` search/sort bar.
- Responsive course grid with fixed nowrap card counts (`X decks · Y cards`).
- Desktop deck grid set to 3 columns (`md:grid-cols-2 xl:grid-cols-3 gap-4`) with consistent subtitle slot alignment.

### Mobile Full-Screen & Viewport
- Mobile shell non-study layout with natural document scrolling and sticky `AppHeader`.
- `BottomNav` flush with bottom on non-standalone Safari; `99+` badge cleanly offset from Study icon.
- Full-height vertical portrait flashcards in study modes on mobile.

### Verification & Deploy
- Dual-viewport Playwright verification (`1440x900` desktop, `390x664` mobile).
- Typecheck and vitest suite.
- Perf baseline regression check.
- Live deploy via `npx wrangler deploy`.
