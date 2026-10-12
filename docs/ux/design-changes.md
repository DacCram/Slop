# Design Changes Log — Session 7A

## Status
- **Current Session**: Session 7A (Design System, Home, and SRS Study)
- **Active Task**: Item 2 — Home (focal "Today" block, forecast chart, 12-week heatmap, course cards with progress arc)
- **Item 1 (Design System)**: COMPLETED
- **Item 2 (Home)**: IN PROGRESS
- **Item 3 (SRS Study)**: PENDING
- **Item 4 (Accessibility, Focus Rings & Final Review)**: PENDING

---

## 1. Design System Implementation (Item 1)
- Implemented tokens from `docs/ux/tokens.css` as the single source of truth for colour, type, spacing, radius, elevation, and motion.
- Chose Option A ("Warm Editorial") as the recommended system theme with Apple-inspired liquid glass translucency.
- Self-hosted Fontsource packages (`@fontsource/newsreader`, `@fontsource/plus-jakarta-sans`, `@fontsource/jetbrains-mono`, `@fontsource/space-mono`). Removed Google Fonts CDN requests from `index.html` to eliminate layout shift, third-party requests, and improve privacy.
- Enabled System / Light / Dark toggle with automatic OS `prefers-color-scheme` listener and persisted settings.
- Added font family selection supporting "Newsreader (Serif)" and "Brutalist Mono".
- All WCAG 2.2 AA contrast checks pass in `scripts/contrast.mjs` (Primary text >= 7:1, Secondary text >= 4.5:1, State colours >= 4.5:1).
- Casual Flashcard Mode was protected and untouched (`src/modes/FlashcardMode.tsx`), passing all regression tests and performance baselines without regressions (`scripts/perf/compare.mjs`).
