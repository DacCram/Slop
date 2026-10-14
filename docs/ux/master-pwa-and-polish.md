# Master PWA, Mobile 390px Ergonomics & Luminous Glass Overhaul

## CURRENT LIVE STATUS (October 2026)
- **Live Worker URL**: `https://recall.recall-flashcards.workers.dev`
- **Deployed Worker Version ID**: `173cd75c-bc81-4e7b-a3de-d91461e80b64`
- **Workbox Cache ID**: `recall-shell-v4` (NetworkFirst navigation fallback + instant skipWaiting/clientsClaim)
- **Test Suite Status**: 79 test files, 774 tests passed (100% green)
- **Performance Baseline**: 0% regression against `scripts/perf/baseline.json`
- **Bug 1 (Home Screen Icons Artwork & ?v=4)**: Resolved. `public/icon.svg` scaled from `favicon.svg` with full-bleed `#11151e` midnight slate background; PNGs regenerated; link and manifest query strings bumped to `?v=4`.
- **Bug 2 (iOS Standalone Status Bar Overlap)**: Resolved. Inline startup script + `main.tsx` + `theme.ts` set `document.documentElement.dataset.standalone = 'true'`; `:root` defines `--safe-top: max(env(safe-area-inset-top, 0px), 52px)` fallback for standalone mode on mobile; `GlobalReviewMode`, `ReviewMode`, `FlashcardMode`, `MatchMode`, and `AppHeader` consume `var(--safe-top)` & `var(--safe-bottom)`.
- **Bug 3 (Duplicate Mobile Search Bar)**: Resolved. In `AppHeader.tsx` on `< 640px`, search trigger renders as a compact circular/squircle icon button (`icon-btn`) on the right next to the theme toggle, leaving full room for `BrandLogo + Recall` on the left and preventing duplicate full-width search input with `LibraryView.tsx`.
- **Bug 4 (Deploy to Cloudflare Workers)**: Completed live. `npx wrangler deploy` succeeded.

---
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
- [x] **Phase 3: High-Res Luminous Glass PNG App Icons & Apple Touch Icon** (`icon.svg`, `generate-icons.mjs`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `vite.config.ts`)
  - `public/icon.svg` upgraded to authentic 512x512 Luminous Glass vector master with `#11151e` midnight slate background, specular highlights, and intersection spark node.
  - Headless browser generator `scripts/generate-icons.mjs` expanded to output `apple-touch-icon.png` (180x180), `icon-192.png`, `icon-512.png`, and `icon-512-maskable.png`.
  - `index.html` updated with `<link rel="apple-touch-icon" href="/apple-touch-icon.png" />` for iOS Add to Home Screen.
  - `vite.config.ts` manifest updated with `theme_color: #11151e`, `background_color: #11151e`, and new icon entries.
- [x] **Phase 4: Service Worker Cache Busting & PWA Asset Caching** (`vite.config.ts`, Workbox cache bump, PWA test suite)
  - Workbox `cacheId` bumped to `'recall-shell-v2'` for clean deployment cache busting.
  - Precache list and manifest generated cleanly without warnings.
  - `tests/pwa/offline-start.test.ts` extended with automated asset size and link integrity verification.
- [x] **Phase 5: Luminous Glass Polish & Zero Em Dashes Invariant Sweep** (Typography, specular highlights, zero em dashes check, full test run & typecheck)
  - Zero em dashes (`—` / `\u2014`) verification completed across all UI source code (`src/**/*.tsx`): 0 em dashes present.
  - Luminous Apple Liquid Glass surface design tests (`luminous-glass-surfaces.test.ts`, `liquid-glass-surfaces.test.ts`, `brand-identity.test.ts`) verified 100% green.
  - Full test suite passed: 76 test files, 763 tests passed cleanly.
  - TypeScript type check (`tsc --noEmit`) verified with 0 errors.
  - Production build (`npm run build`) verified with clean manifest, precached assets, and Workbox v2 service worker.

---

## Overview
This master session achieves complete, flawless iOS "Add to Home Screen" standalone PWA support, true native-grade mobile ergonomics at 390px, razor-sharp Luminous Glass PNG app icons, instant Service Worker cache-busting, and strict zero em-dash compliance.
