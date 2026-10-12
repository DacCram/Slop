# Phone Usability & PWA Shell (Session 4A-2)

## STATUS (update after every major step; a fresh session resumes from here)
- [x] Part 1: PWA Shell & Manifest (icons, manifest, Workbox SW, production-only registration, update toast, install prompt).
- [x] Part 2: Phone Blockers from architecture.md (bottom navigation, 44px targets, 16px font inputs, visualViewport keyboard safety, touch-friendly editor, safe areas, no horizontal overflow at 390px).
- [x] Part 3: SRS Study on Touch (swipe to grade, thumb-reachable buttons, touch + keyboard parity).
- [x] Part 4: Casual Mode Touch Verification at 390px (no edits to FlashcardMode.tsx; report findings).
- [x] Part 5: Playwright & Automated Verification (offline shell, installability, tap targets, no overflow, perf baseline comparison).

---

## 1. PWA Shell Architecture & Offline Invariants

### 1.1 Web App Manifest & App Icons
- **Manifest Location**: Generated at `/manifest.webmanifest` via `vite-plugin-pwa`.
- **Identity**: Name `Recall · Flashcards & Spaced Repetition`, short name `Recall`, start URL `/`, display mode `standalone`, background color `#0f172a`, theme color `#4f46e5`.
- **Icons Generated**:
  - `public/icon.svg`: Master SVG vector source with indigo gradient and layered cards glyph.
  - `public/icon-192.png`: 192x192 PNG placeholder.
  - `public/icon-512.png`: 512x512 PNG placeholder.
  - `public/icon-512-maskable.png`: 512x512 PNG maskable icon with safe-zone margin.
  > [!NOTE]
  > PNG icon files are initial high-resolution placeholders generated from `icon.svg` via Playwright (`scripts/generate-icons.mjs`). The user can replace them with custom artwork without breaking PWA criteria.

### 1.2 Service Worker & Caching Rules
- **Tooling**: Built using `vite-plugin-pwa` with Workbox SW generation.
- **Cache Name**: Versioned cache key `recall-shell-v1`.
- **Production Gate**: The Service Worker registers **strictly in production builds** (`import.meta.env.PROD === true`). Dev mode registration is explicitly disabled to prevent stale cache contamination during local development.
- **Cache Exclusion Invariant**: Authenticated routes (`/api/*`), sync pipelines (`/sync/*`), OAuth flows, and external database endpoints (`*.supabase.co`) are **never cached** (`NetworkOnly` strategy). Only immutable static application shell assets (HTML, CSS, JS, fonts) are precached.
- **Update Handling**:
  - Service worker checks for waiting updates.
  - When an updated SW is available, a persistent toast appears: `"A new version of Recall is available"` with a `"Reload"` action button.
  - Tapping `"Reload"` sends `SKIP_WAITING` to the waiting worker and triggers immediate reload, preventing stale app locking.
- **Install Prompt**:
  - Listens for `beforeinstallprompt`, prevents default mini-infobar, and exposes `promptInstall()` via `usePwa()`.
  - Accessible `"Install Recall App"` action button renders in the header menu when installable.

---

## 2. Phone Blockers Resolved (from architecture.md)

1. **Bottom Navigation Bar on Small Screens**:
   - `src/components/BottomNav.tsx` renders on viewports `<= 768px` when in non-study views.
   - Five thumb-reachable tabs: **Home**, **Library**, **Study** (with real-time SRS due badge), **Import** (Gemini CSV modal), and **Menu** (sidebar drawer).
   - Positioned fixed at bottom with `env(safe-area-inset-bottom)` padding.
2. **Accessible 44px Minimum Touch Targets**:
   - Replaced all sub-44px buttons (`!h-7 !w-7`, `!h-8 !w-8`, `!h-9 !w-9`) across `DashboardHome`, `DeckEditorView`, `GlobalReviewMode`, `CreateDeckModal`, `ImportModal`, `StudyOptionsModal`, `BatchSyncModal`, and `Sidebar`.
   - Global `.btn` classes enforced with `min-h-[44px]` and `touch-manipulation`.
   - Global `.icon-btn` classes enforced with `min-h-[44px] min-w-[44px]`.
3. **16px Minimum Font Size on Inputs (iOS Safari Auto-Zoom Fix)**:
   - Added global media query rule in `src/index.css`: `@media (max-width: 768px) { input, textarea, select { font-size: 16px !important; } }`.
   - Prevents iOS Safari from forcibly zooming the viewport upon focusing text inputs.
4. **Safe-Area Insets**:
   - Configured `viewport-fit=cover` in `index.html`.
   - Added safe-area utilities (`safe-area-top`, `safe-area-bottom`, `safe-area-x`) to ensure content does not overlap home indicators or camera notches.
5. **Virtual Keyboard Handling (`window.visualViewport`)**:
   - Implemented `src/hooks/useVisualViewport.ts` tracking `visualViewport` height and scroll offset.
   - Sets CSS variables `--visual-viewport-height` and `--keyboard-inset-bottom`.
   - Automatically scrolls focused input fields into view smoothly when virtual keyboards appear.
   - Modals adapt dynamically to `min(92vh, calc(var(--visual-viewport-height, 100vh) - 1.5rem))`.
6. **Deck Editor Table Mobile Layout**:
   - Responsive card stack layout on mobile replacing wide fixed columns.
   - Mobile card rows feature visible touch action buttons (Star, Delete, Edit) and 16px textareas.
7. **Pasting Content in Inputs**:
   - Verified paste event handling in inputs and textareas on touch devices.
8. **Zero Horizontal Overflow at 390px (and 320px)**:
   - Locked body `overflow-x: hidden; max-width: 100vw`.
   - Card faces and accounting tables handle long figures (£1,200) and multi-line journal entries (`Dr X £100 | Cr Y £100`) with break-word wrapping.

---

## 3. SRS Study on Touch

- **Swipe-to-Grade Gesture Engine** (`src/lib/srsSwipe.ts`):
  - Card surfaces support touch dragging with Framer Motion.
  - Activation threshold: **80px** with minimum 1.5x directional dominance over the perpendicular axis:
    - **Left Drag** (< -80px) $\rightarrow$ Grade 1 (Again)
    - **Down Drag** (> +80px) $\rightarrow$ Grade 2 (Hard)
    - **Right Drag** (> +80px) $\rightarrow$ Grade 3 (Good)
    - **Up Drag** (< -80px) $\rightarrow$ Grade 4 (Easy)
  - Visual directional indicator pills appear during drag with color-coded feedback (Rose, Amber, Blue, Emerald).
  - Dragging release below 80px springs back to origin without triggering accidental rating.
- **Docked Thumb-Reachable Grade Buttons**:
  - Study action bar is docked to the bottom with safe-area bottom padding.
  - Buttons meet 48px height with clear rating labels (Again, Hard, Good, Easy) and SM-2 interval previews.
- **Keyboard Parity**: Desktop keyboard shortcuts (`1`, `2`, `3`, `4`, `Space`) remain 100% operational alongside touch gestures.

---

## 4. Casual Mode Verification at 390px (Protected Invariant)

> [!IMPORTANT]
> In accordance with project rules, `src/modes/FlashcardMode.tsx` was **NOT edited**. The mode was exercised with mobile touch emulation at 390px and observed:

### Observations & Telemetry
1. **Layout & Canvas Size**:
   - At a 390x844px viewport, the card canvas bounding box renders at **358px wide by 500px tall**.
   - Zero horizontal overflow (`document.documentElement.scrollWidth === 390px`).
2. **Touch Flip & Tap Responsiveness**:
   - Tapping the card canvas initiates the 3D CSS transform cleanly with a 120ms flip duration.
   - Text scaling accommodates accounting questions, currency amounts (£1,200), and journal entries without clipping.
3. **Wheel Navigation & Track Density**:
   - Decks with $\le 60$ cards render individual dot touch targets.
   - Decks with $> 60$ cards (e.g. 5,000 cards) switch to the native range slider, maintaining smooth performance.
4. **Phone Observations & Future Polish**:
   - The top toolbar chips (Shuffle, Starred, Question First) occupy horizontal space. At 390px, they fit snugly; on 320px screens, a future visual design pass could make them horizontally scrollable or collapsable into a menu.

---

## 5. Automated Verification Results

| Test / Harness | Scope | Result | Details |
| :--- | :--- | :--- | :--- |
| `tests/pwa/sw-update.test.ts` | 8 boundary tests | **PASS (8/8)** | Cache exclusions, skip waiting, versioned shell. |
| `tests/pwa/offline-start.test.ts` | 3 boundary tests | **PASS (3/3)** | Cold start offline, online restoration. |
| `tests/phone/card-viewport-320px.test.ts` | 3 boundary tests | **PASS (3/3)** | £1,200 accounting figures, multiline journal entries at 320px. |
| `tests/phone/srs-swipe-grade.test.ts` | 4 boundary tests | **PASS (4/4)** | 4-direction swipe mapping, spring-back thresholds. |
| `scripts/verify-phone-pwa.mjs` | Playwright E2E @ 390px | **PASS (10/10)** | Offline load, install criteria, 0px overflow, 44px tap targets. |
| `scripts/perf/compare.mjs` | Performance Comparator | **PASS** | 0% regression against recorded baseline. |
| `src/modes/FlashcardMode.test.ts` | Casual Mode Unit Tests | **PASS (5/5)** | Swipe math, index clamping, physics invariants. |
| Full Vitest Suite | Complete Codebase | **PASS (533/533)** | Zero regressions across all existing tests. |
| TypeScript Check | Full Codebase | **PASS (0 errors)** | `npm run typecheck` passes with zero errors. |
