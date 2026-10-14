# Luminous Apple Liquid Glass Visual & UX Refinement

## Status
- **Current Phase**: All 5 Phases Completed & Deployed Live
- **Completed Phases**:
  - Phase 1: Luminous Apple Liquid Glass Surface Upgrade (`commit 1` `96e31cd`)
  - Phase 2: Rethink Brand Identity, Top-Left Header, Website Favicon & Sidebar Polish (`commit 2` `2fcbccc`)
  - Phase 3: Fix Homepage Middle Gap, Forecast Bar Fill & 12-Week Summary Cutoff (`commit 3` `93b7e17`)
  - Phase 4: Fix Black Space Cue & Upgrade SRS Study Card Stage Stacked Depth (`commit 4` `d65acfa`)
  - Phase 5: Verification, Production Build & Live Cloudflare Workers Deploy (`commit 5`)
- **Commits**:
  - `commit 1`: `feat(design): luminous apple liquid glass surface system and ambient aurora refraction` (`96e31cd`)
  - `commit 2`: `feat(brand): bespoke glass prism brand logo, website favicon and refined sidebar header` (`2fcbccc`)
  - `commit 3`: `fix(home): eliminate desktop homepage middle gap, enhance forecast bar contrast and prevent summary cutoff` (`93b7e17`)
  - `commit 4`: `feat(srs): upgrade stacked card stage depth and fix show answer space cue contrast` (`d65acfa`)
  - `commit 5`: `chore: verify, build and deploy live to cloudflare workers`
- **Live Deployment**:
  - Worker URL: `https://recall.recall-flashcards.workers.dev`
  - Version ID: `e162fb21-7018-4e68-9aa2-d612471f3a0d`
  - Assets Uploaded: 101 files / 5 new & modified static assets (`dist/`)
- **Verification Results**:
  - Full Test Suite: 75 test files, 755 tests passing (100% pass rate).
  - TypeScript Check: 0 errors (`tsc --noEmit`).
  - Production Build: Vite production build succeeded cleanly with PWA service worker generated.
  - Flashcard Mode Guard: `src/modes/FlashcardMode.tsx` preserved 100% untouched.
  - Em Dash Guard: Zero em dashes (`\u2014`) in any UI copy.
- **Remaining Work**: None. All phases complete and live.

---

## Plan & Architecture

### Phase 1: Luminous Apple Liquid Glass Surface Upgrade (`commit 1`)
- Update `src/index.css` and `docs/ux/tokens.css`:
  - Lift `--bg-base` / body background in dark mode to rich midnight slate (`#11151e`) with subtle, fixed multi-point radial mesh gradient on `body::before` / `.app-shell`:
    - Top-left bloom: `radial-gradient(circle at 18% 12%, rgba(99, 102, 241, 0.11), transparent 45%)`
    - Top-right bloom: `radial-gradient(circle at 82% 18%, rgba(56, 189, 248, 0.09), transparent 42%)`
    - Bottom-center bloom: `radial-gradient(circle at 50% 88%, rgba(16, 185, 129, 0.07), transparent 50%)`
  - Upgrade `.panel`, `.glass-panel`, and `.glass-surface` in `:root:not([data-theme="light"])`:
    - Background: `linear-gradient(145deg, rgba(40, 48, 64, 0.62) 0%, rgba(24, 29, 40, 0.72) 100%)`
    - Backdrop filter: `backdrop-filter: blur(24px) saturate(160%); -webkit-backdrop-filter: blur(24px) saturate(160%);`
    - Border & Specular Rim: `border: 1px solid rgba(255, 255, 255, 0.13); border-top-color: rgba(255, 255, 255, 0.22);`
    - Box shadow: `box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.20), inset 0 0 24px rgba(255, 255, 255, 0.025), 0 10px 30px -6px rgba(0, 0, 0, 0.42);`
  - Upgrade inset wells (`--surface-inset` / sub-cards) in dark mode to `rgba(14, 18, 26, 0.45)` with `border: 1px solid rgba(255, 255, 255, 0.08)` and `box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35), 0 1px 0 rgba(255, 255, 255, 0.06)`.
  - Preserve Warm Paper light mode (`rgba(255, 255, 255, 0.88)` with `backdrop-filter: blur(20px)`).
  - Add / maintain unit tests in `tests/design/`.

### Phase 2: Rethink Brand Identity, Top-Left Header & Sidebar Polish (`commit 2`)
- Create `src/components/BrandLogo.tsx`: custom SVG icon inspired by Apple Liquid Glass & Linear (overlapping translucent cards/prisms with gradient fill, 1px specular border, subtle intersection spark).
- Create `public/favicon.svg` matching the brand mark.
- Update `index.html`: set `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />` and `<title>Recall</title>`.
- In `src/components/Sidebar.tsx`:
  - Replace stock Layers icon and remove `"SRS & Spaced Repetition"` subtitle.
  - Implement single-row studio header: `<BrandLogo />` + `Recall` (`text-[15px] font-semibold tracking-[-0.02em]`) + subtle frosted status pill (`Local-first`).
  - Rename `"Study / SRS Review"` to `"Review Queue"` with `whitespace-nowrap`.

### Phase 3: Fix Homepage Middle Gap, Forecast Bar Fill & 12-Week Summary Cutoff (`commit 3`)
- In `src/modes/DashboardHome.tsx`:
  - Remove `justify-between` and `lg:overflow-hidden` causing the middle gap and cutoff.
  - Use structured responsive grid/flex layout with natural spacing.
  - Improve 7-Day Forecast bar fill contrast in dark mode (`from-white/45 to-white/20` with bright specular top border) so scheduled cards are distinctly visible.
- In `src/components/StudyHistorySection.tsx`:
  - Ensure 12-Week Summary numbers and weekly sparklines remain fully legible and unclipped on all screen sizes.

### Phase 4: Fix Black Space Cue & Upgrade SRS Study Card Depth (`commit 4`)
- In `src/modes/ReviewMode.tsx` and `src/modes/GlobalReviewMode.tsx`:
  - Fix `Space` cue on `Show Answer` button to use matching contrast (`bg-current/15 border-current/25 text-current`).
  - Upgrade SRS Study card stage with stacked-deck glass depth (layered frosted glass back-drop peek, specular highlight edges, multi-layer depth).
  - Ensure zero edits to `src/modes/FlashcardMode.tsx`.

### Phase 5: Verification, Production Build & Live Cloudflare Workers Deploy (`commit 5`)
- Run full typecheck (`tsc --noEmit`) and all 71+ test suites.
- Production build with Vite.
- Deploy to Cloudflare Workers with `npx wrangler deploy`.
- Document live URLs and verify in status section.
