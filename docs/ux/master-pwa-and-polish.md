# Master PWA, Mobile 390px Ergonomics & Luminous Glass Overhaul

- [x] **Phase 1: iOS Standalone PWA Safe-Area Architecture** (`index.html`, `src/index.css`, `theme.ts`, `GlobalReviewMode`, `ReviewMode`, `FlashcardMode`, `MatchMode`, `App.tsx`)
  - Safe-area tokens (`--safe-top`, `--safe-bottom`, `--safe-left`, `--safe-right`) and utility classes (`.pt-safe`, `.pb-safe`, `.pt-safe-offset`, `.pb-safe-offset`) added to `:root`.
  - `html, body, #root` set to `min-height: 100dvh` with `--bg-base: #f6f5f0` (light) and `#11151e` (dark).
  - Dynamic `<meta name="theme-color">` synchronization before paint and on theme changes via `updateThemeColorMeta()`.
  - `GlobalReviewMode.tsx` & `ReviewMode.tsx`: Top header padded with `min-h-14` and `paddingTop: calc(env(safe-area-inset-top, 0px) + 0.5rem)`, fullscreen button hidden on mobile (`hidden sm:inline-flex`), secondary bar Recap label hidden on `< 420px`, and bottom action bar padded with `paddingBottom: calc(env(safe-area-inset-bottom, 0px) + 0.75rem)`.
  - `FlashcardMode.tsx`: Safe-area header and footer padding applied, card stage `overscrollBehavior: 'none'` configured, and pagination dots strip adapts to compact range slider on mobile when `total > 12` to prevent 390px overflow.
  - `MatchMode.tsx`: Safe-area padding top and bottom applied.
  - `App.tsx`: Resolved MatchMode routing inside `isStudyView` and eliminated 4rem height cutoff on mobile study view.
- [x] **Phase 2: Mobile 390px Ergonomics & Modal Safe-Area Hardening** (`Modal.tsx`, `BottomNav.tsx`, `StudyOptionsModal.tsx`, etc.)
  - `Modal.tsx` dynamic viewport height updated to `min(92dvh, calc(var(--visual-viewport-height, 100dvh) - 1.5rem))` for responsive bottom sheet behavior across all modal dialogs.
  - `StudyOptionsModal.tsx` upgraded with mobile bottom-sheet ergonomics, `min(92dvh)` viewport constraint, flex-wrapped count breakdown pills, and safe-area padded footer.
  - `BottomNav.tsx` explicit `paddingBottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem)` inline style added.
  - `tests/design/mobile-ergonomics.test.tsx` expanded and verified 100% green.
- [ ] **Phase 3: High-Res Luminous Glass PNG App Icons & Apple Touch Icon** (`icon.svg`, `generate-icons.mjs`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `vite.config.ts`)
- [ ] **Phase 4: Service Worker Cache Busting & PWA Asset Caching** (`vite.config.ts`, Workbox cache bump, PWA test suite)
- [ ] **Phase 5: Luminous Glass Polish & Zero Em Dashes Invariant Sweep** (Typography, specular highlights, zero em dashes check, full test run & typecheck)

---

## Overview
This master session achieves complete, flawless iOS "Add to Home Screen" standalone PWA support, true native-grade mobile ergonomics at 390px, razor-sharp Luminous Glass PNG app icons, instant Service Worker cache-busting, and strict zero em-dash compliance.
