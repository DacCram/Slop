# Recall Architecture Digest

> **One-Page Reference**: Read this before exploring. Open full docs only for specific sections.

## 1. Product & Architecture
- **App**: Spaced-repetition flashcard PWA for accounting students. CSV import from NotebookLM.
- **Stack**: React 18, TypeScript (strict), Vite, Tailwind CSS, Framer Motion, Vitest. Local-first repo.
- **Data Model**: `Deck` (cards, settings, daily counters), `Folder` (deckIds, `settings: { newPerDay?: 20 }`), `SRSCard` (front, back, state, reps, interval, easeFactor, dueDate, lapses, history). 4 AM cutoff.

## 2. Key Modules & Functions
| Domain | File | Canonical Functions / Types |
| :--- | :--- | :--- |
| **Import Core** | `src/lib/import/` | `parseImport` (reconciled parser), `exportToCsv`, `detectDuplicates`. Worker-safe. |
| **Counts Engine** | `src/lib/counts.ts` | `getQueueCounts` (single source of truth for due/new/learning), `findNextQueueItem`. |
| **Date & Rollover** | `src/lib/date.ts` | `srsToday(now, cutoffHour=4)` (DST-safe day string `YYYY-MM-DD`), `addDays`. |
| **SM-2 Engine** | `src/lib/sm2.ts` | `schedule(card, rating, now)` (intervals 1d -> 6d -> I*EF), `previewLabels`. |
| **Casual Mode** | `src/modes/FlashcardMode.tsx` | Wheel-style study container, keyboard & touch, shuffle seed, answer-first. |
| **Card Rendering** | `src/components/FormattedCardText.tsx` | Text-only renderer, inline formatting (bold, code, marks), dynamic type scaling. |
| **Accounting** | `src/lib/features/journal.ts` | `parseJournalEntry` (balanced Dr/Cr lines, parenthetical commas, £ amounts). |
| **Exam & Weak** | `src/lib/features/` | `calculateExamPlan` (`exam.ts`), `isLeech`, `rankHardestCards` (`weak.ts`). |
| **Backup Core** | `src/lib/backup/` | `buildSnapshot`, `verifySnapshot`, `evaluateRetention` (GFS), `diffSnapshot`. |
| **Sync Core** | `src/lib/sync-core/` | `applyChangeset`, `computeChangeset`, `mergeChangesets`, HLC CRDT merge. |
| **Repository** | `src/lib/repo/` | `getRepository()`, `readSetting`, `writeSetting`, `legacyRepository`, `idb/`. |

## 3. Casual Mode Essentials (Protected — Do Not Alter)
- **Spec**: `docs/ux/casual-mode-spec.md`. Snappy inputs, wheel motion feel, sub-100ms response.
- **Physics**: Slide spring (`stiffness: 300, damping: 30`), angular tilt `rotate: ±3deg`. Flip locked at **120ms**.
- **Touch & Keys**: Horizontal drag (offset $\pm$90px threshold); `Space`/`Up`/`Down` = flip; `Right`/`Left` = navigate.

## 4. Core Invariants & Rules
1. **Course Cap**: Defaults to 20 new/day (`folder.settings.newPerDay`), enforced in `findNextQueueItem`.
2. **Unified Counts**: Home, Sidebar, Library, SRS use `counts.ts`. Ad-hoc count loops forbidden.
3. **Import Fidelity**: Never alter card text. Strip quotes/unescape `""`. Line reconciliation invariant.
4. **Casual Mode Protected**: Zero alterations to `src/modes/FlashcardMode.tsx`.
5. **Sync & Storage**: Storage confined to repo (`tests/repo/no-direct-storage.test.ts`). CRDT HLC sync.

## 5. PWA, Cloud & Backup (Sessions 4–5)
- **PWA Shell**: `vite-plugin-pwa` + Workbox; 390px/320px mobile-first; 44px touch targets; 16px input fonts.
- **Cloud Sync**: Cloudflare Worker + D1 SQLite (`worker/`). HLC CRDT merge, debounced 2s batches, Google OAuth.
- **Backup Subsystem**: GFS retention (24h/7d/4w/12m), Google Drive / IDB / file export, SHA-256 validation. Automated Edge cron (`0 3 * * *`) via `worker/backupRunner.ts` + `/api/auth/drive-token` for client backups.

## 6. Lossless Import UI (Session 6)
- **Parser & Audit**: Web Worker parser (`workerClient`), line reconciliation, "Needs Attention" fixer.
- **Safety**: 30-day 1-click undo via repo, pre-import snapshot hook, formula injection escape toggle.

## 7. Design System, Home & SRS Study (Session 7A)
- **Design System**: Liquid Glass White editorial tokens (`tokens.css`). Self-hosted Fontsource fonts (Newsreader, Plus Jakarta Sans, JetBrains Mono, Space Mono). Light/Dark/System persisted. WCAG AAA contrast (white accent on dark 17.5:1, obsidian slate on light 15:1; state colours >= 4.5:1).
- **Home**: Focal "Today" block with plain language and duration estimate; "Study today" + "Reviews only"; 7-day capped forecast chart; 12-week activity heatmap; course cards with circular progress arcs and dedicated course accent palette (no state colour collision); 12px min text.
- **SRS Study & Tinder Gestures**: Centred card with dynamic type scaling; spring flip; next interval badges on grade buttons with emojis (😕 10m, 🙂 1d, 😆 3d); stacked under-card peek and angular drag tilt; keyboard hints fading after 3 sessions; 2px top progress bar; undo rollback; Focus Mode (`F`); calm session summary; touch swipe grading.
- **Card Editor & Media**: Attachment 5 macOS chrome (traffic lights), Front/Back term + context inputs, media upload (`imageUrl`) with thumbnail and delete `×`, non-media cards clean.

## 8. Remaining Screens & Polish (Session 7B)
- **Casual Mode Restyle**: Tokenized chrome, uppercase mono tags, 2px progress bar; wheel physics & 120ms flip preserved 100%.
- **Library**: Generated gradient covers via non-state palette (`COURSE_COLORS`), search, 4-way sort, folder drag-and-drop, unified card counts.
- **Statuses & Settings**: Calm indicators (`synced`, `syncing`, `offline`, `error`, `reconnect-needed`, `backup warning`); GFS & Drive settings restyled.
## 9. Feature UI & Comprehensive QA (Session 8)
- **Features (Settings Toggles)**: Journal ledger renderer (balanced Dr/Cr table, raw toggle, card text immutable), Exam mode (course target date, daily pacing, readiness tooltip), Weak spots & leeches diagnostic session, Study history (12-week heatmap, 8-week retention), SRS-only reverse & type-in answer (casual mode untouched), Tags & filtered study (`src/lib/features/tags.ts`), Liquid glass specular reflection lines.
- **QA Verification & Hardening**: Playwright sweeps across 1440/1024/768/390px in Dark & Light; 5,000-card stress deck hydrated in 725ms; DeckEditor bounded windowing ($O(1)$ index map, 251ms search); 0 regressions > 10% in `compare.mjs` against baseline; 59 test files / 684 unit & boundary tests green. Report: `docs/ux/qa.md`.
