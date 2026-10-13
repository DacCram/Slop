# Bento Analytics Polish & Dashboard Visual Refinement

## Status & Progress (Session Current)
- [x] **Item 1: Today Hero Block & State Sub-cards** (`src/modes/DashboardHome.tsx`) - Completed (verified, clean alignment, bento percentages, radial corner glow, 6px glowing dots)
- [x] **Item 2: 7-Day Forecast Bar Chart** (`src/modes/DashboardHome.tsx`) - Completed (verified, full-height glass tracks, frosted future bars with 1px specular highlights, floating glass tooltip pills, no em dashes)
- [x] **Item 3: 12-Week Activity & Weekly Retention / Button Click Rate Bento Cards** (`src/components/StudyHistorySection.tsx`) - Completed (verified, bento stat strip, responsive matrix cells, grounded retention baseline markers, SVG donut ring, 4 bento rating metrics, tests passing)
- [x] **Item 4: Fix Deck Card "New Deck" Label Bug & Progress Bars** (`src/modes/DashboardHome.tsx`, `src/modes/LibraryView.tsx`, `src/components/CountBadges.tsx`) - Completed (verified, fixed "New deck" logic for in-progress decks, uniform row heights with line truncation and min-height, 4px progress bars, unified 6px glowing dot badges with tabular-nums)

---

## 1. Today Hero Block & State Sub-cards
### Issues Addressed
- "Due review" sub-card clipping top of green "Due" badge on the right.
- Inconsistent vertical alignment, padding, and overflow at various viewports.
- Lack of bento visual hierarchy and radial state glow.

### Implementation Plan
- Add subtle radial state glow in the upper-right corner for each state sub-card (`--state-new`, `--state-learning`, `--state-review`).
- Add glowing 6px-8px semantic dot inside the state badge.
- Render counts in bold tabular numerals (`tabular-nums font-mono`).
- Add secondary muted percentage of today's active queue right beside the count (e.g. `53` bold with `53%` muted beside it).
- Ensure safe padding (`p-3.5 sm:p-4`) and aligned flex rows without clipping at 390px to 1440px.

---

## 2. 7-Day Forecast Bar Chart
### Issues Addressed
- Days with 0 cards scheduled show nothing at all, creating dead space on the right half.
- Non-Today bars are dark grey and low contrast against dark glass cards.
- Missing interactive tooltip pills for exact counts and dates.

### Implementation Plan
- Full-height subtle glass track behind all 7 columns (`rgba(255, 255, 255, 0.04)` in dark mode, `rgba(15, 23, 42, 0.05)` in light mode, `border-radius: 8px`).
- Frosted fill for future non-zero bars (`linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.12) 100%)` in dark mode) with a 1px top specular highlight.
- Crisp primary accent highlight for "Today".
- Floating glass tooltip pill on hover and focus showing day/date and exact count (e.g. `Wed - 34 cards due`, no em dashes).

---

## 3. 12-Week Activity & Weekly Retention Bento Cards
### Issues Addressed
- 12-column activity grid sits tiny in the center of a wide card with excessive side margins.
- Empty retention weeks W1-W6 render floating mid-air hyphens (`-`).
- Rating distribution is four flat pills with no visual donut or hierarchy.

### Implementation Plan
- 12-Week Heatmap: Pair matrix with bento stat strip (`Best streak`, `Active days`, `Total reviews`, `Peak day`) and responsive cells (`aspect-ratio: 1`, `rounded-[4px]`).
- Weekly Retention: Full-height glass background tracks for all 8 week columns; empty weeks show baseline marker instead of floating hyphen; active weeks show rounded vertical bars with subtle top glow and percentage label above.
- Rating Distribution: Multi-segment SVG donut ring (sage green for Easy, sky blue for Good, amber for Hard, warm coral for Again) + bento metric items (colored dot, bold count, muted percentage `252 25%`, concise label).
- Add unit tests for new rendering in `StudyHistorySection.test.tsx`.

---

## 4. Deck Card "New Deck" Label Bug & Progress Bars
### Issues Addressed
- Decks with cards in learning/due (e.g. `Chapter 1`) still show `New deck` because `maturePct === 0`.
- Decks with descriptions show both description and `New deck`, causing uneven card heights.
- State pills lack unified glowing dot styling.

### Implementation Plan
- Only display `Not started` when `counts.learned === 0 && counts.review === 0 && counts.learning === 0`.
- When progress exists, display mastery summary (`X% mastered` or `X of Y learned`) on a single consistent row with a sleek 4px full-width progress bar.
- Truncate descriptions to 1 line with consistent min-height to maintain uniform grid row heights.
- Update state pills (`new`, `learn`, `due`) to unified glass badges with 6px glowing dots and tabular numerals across Home and Library cards.
