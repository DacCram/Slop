# Comprehensive UX, Logic & Accessibility Audit

> **Session 1 Audit**: Findings ranked from P0 to P3. Every logic finding is marked `NEEDS-REVIEW` and quotes the exact code from the codebase. All 13 specific investigative leads are audited and classified as **CONFIRMED**, **NOT REPRODUCIBLE**, or **INTENDED**.

---

## Part 1: Status of the 13 Investigated Leads

| # | Investigative Lead | Classification | Evidence & Root Cause |
| :-: | :--- | :--- | :--- |
| **1** | 67 new cards on day one with no daily cap; forecast 114, 5, 0, 2, 0, 0, 0 | **CONFIRMED** | `DashboardHome.tsx:81-93` and `GlobalReviewMode.tsx:72-86`. `newCount` sums `c.new` across all decks with no global cap. In `DashboardHome.tsx:126-136`, Day 0 forecast counts `reviewStats.totalDue` (67 new + 12 learning + 35 review = 114), while Days 1–6 only check `card.state === 'review' && card.dueDate === dStr`, omitting learning and scheduled new cards. |
| **2** | Courses show "Not started" with an empty Learned bar while 12 cards are Learning and 35 are Due review | **CONFIRMED** | `DashboardHome.tsx:463-472` and `DashboardHome.tsx:543-555`. Course card computes `maturePct` based only on `mature` cards (interval >= 21 days), but labels the progress bar "Learned". If all 47 active cards have intervals < 21 days, `maturePct` is 0, so it renders `"Not started"` with an empty track. |
| **3** | "About 15 min" for 114 cards is roughly 8 seconds per card | **CONFIRMED** | `DashboardHome.tsx:109-116`. Calculation hardcodes `totalSecs = reviewStats.totalDue * 8`. For 114 accounting cards with complex prose, figures (£1,200), and journal entries, 8 seconds is unrealistically short. |
| **4** | Streak widget says 0 days with four filled dots and no legend; week strip starts Monday while forecast starts today | **CONFIRMED** | `Sidebar.tsx:48-57` and `Sidebar.tsx:188-205`. Streak calculation checks `srsToday()` and `srsToday() - 1`. If neither has reviews, streak is 0, even if earlier days in the 7-day strip were completed. The 7 dots have no legend, and `Sidebar.tsx:521` has a typo rendering `"day streak"` for both singular and plural. |
| **5** | "Reviewed today: 0 cards" shown with a green check | **CONFIRMED** | `DashboardHome.tsx:240-243`. Hardcoded `<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />` is rendered unconditionally alongside the reviewed count, praising 0 cards with an active green completion checkmark. |
| **6** | "Live" badge on Sync Folder may not reflect real state | **CONFIRMED** | `Sidebar.tsx:480-502`. Renders a static `<span ...>Live</span>` badge on the unconfigured watched folder button even when no directory is connected or supported. |
| **7** | Terminology drifts between course, folder, set, deck; sidebar badges mix units | **CONFIRMED** | `Sidebar.tsx:313, 344`, `DashboardHome.tsx:187, 441, 585, 779`. Sidebar uses "sets" for Library, "cards" for Study, and raw numbers for folders. "Courses", "Folders", "Study Sets", and "Decks" are used interchangeably across headings. |
| **8** | Placeholder copy repeated on two course cards | **CONFIRMED** | `DashboardHome.tsx:528`. Falls back to `folder.description || 'Study decks and terms organized for this course.'` for any folder without a description, leading to duplicate cards with identical copy. |
| **9** | Amber and green used for both folder icons and learning/review states | **CONFIRMED** | `storage.ts:27, 34` vs `DashboardHome.tsx:321, 341`. Commercial Law is amber; Macroeconomics is emerald. In SRS cards, amber signifies Learning and emerald signifies Due Review. |
| **10** | Jargon on Home (SM-2, SRS, "short-term interval steps") | **CONFIRMED** | `DashboardHome.tsx:225-235, 265, 333, 538`. Technical algorithm internals are exposed directly in user-facing UI labels, tooltips, and badges. |
| **11** | Forecast scale flattens small bars; labels around 10px | **CONFIRMED** | `DashboardHome.tsx:378, 401-409`. Bar height is clamped with `Math.max(8, ...)` so that small values (e.g. 2 or 5 cards against 114) all render as flat 8% stubs. Day labels use `text-[10px]`. |
| **12** | Same "cards due" message repeated three times with three entry points | **CONFIRMED** | `DashboardHome.tsx:270, 517, 726`. "114 cards due today" appears in the Priority Hero, the Course shelf card ("114 due"), and the Deck card ("Study 114 cards"). |
| **13** | Ctrl K hint should adapt on Mac | **CONFIRMED** | `AppHeader.tsx:101-102` and `ShortcutsModal.tsx:14`. While `AppHeader.tsx` attempts `isMac ? '⌘K' : 'Ctrl K'`, `ShortcutsModal.tsx` and modal footers hardcode `Ctrl Z`, `Ctrl V`, and `Ctrl Enter` without macOS `⌘` adaptations. |

---

## Part 2: Ranked Findings (P0 to P3)

```
P0: Critical Architecture, Content Integrity, or Core Logic Flaws
P1: Significant Functional, Scheduling, or UX Experience Issues
P2: Visual Design Direction & Consistency Improvements
P3: Minor Polish, Accessibility & Edge Cases
```

---

### Priority 0 (P0) — Critical Integrity & Non-Negotiables

#### 1. Content Mutation in CSV Import Parser (`formatNumberedList`)
- **Status**: `NEEDS-REVIEW`
- **Violation**: Non-Negotiable #1 ("Never lose or alter user content. Cards survive imports exactly.")
- **What is wrong**: The parser runs all card fronts and backs through `formatNumberedList()`. This function regex-replaces semicolons, commas, and "and" conjunctions preceding numbers with newlines, and forcefully strips trailing commas and semicolons. If an accounting question or answer contains legal or financial prose like `"According to standard 1. Objectivity, 2. Integrity"`, the text is mutated on import.
- **Evidence**: [`src/lib/csv.ts:225-248`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/csv.ts#L225-L248) and [`src/lib/csv.ts:366-367`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/csv.ts#L366-L367)
- **Exact Code**:
  ```typescript
  // csv.ts:225-245
  if (hasSeqDot) {
    str = str.replace(/([:;])\s*(?=1\.\s+)/gi, '$1\n');
    str = str.replace(/(?:,\s*(?:and\s+)?|\s*;\s*(?:and\s+)?|\s+and\s+)(?=\d+\.\s+)/gi, '\n');
  }
  const lines = str.split('\n').map((line, idx, arr) => {
    let l = line.trim();
    if (/^\(?\d+[\.)]/.test(l) && idx < arr.length - 1) {
      l = l.replace(/[,;]$/, ''); // MUTATES CONTENT: strips trailing punctuation!
    }
    return l;
  });
  ```
- **Proposed Fix**: Remove `formatNumberedList` from raw card ingestion in `parseFlashcards` and `parsePastedText`. Ingestion must preserve original text byte-for-byte. Move any optional list beautification to the display/rendering layer (`FormattedCardText.tsx`) without altering stored card strings.
- **Effort**: Low (1–2 hours).

---

#### 2. Uncapped Global Daily Limits & Disconnected 7-Day Queue Forecast
- **Status**: `NEEDS-REVIEW`
- **What is wrong**:
  1. Daily new card and review caps only exist per-deck (`deck.settings.newPerDay = 20`). In global study sessions (`GlobalReviewMode`), cards are pulled sequentially across all decks without an overarching session cap. A student with 5 decks receives 100+ new cards on day one, inducing severe SRS review avalanche.
  2. The 7-Day Forecast widget on Home combines unlike metrics: Day 0 includes all due cards (new + learning + review), whereas Days 1–6 only count existing review-phase cards matching that future date (`card.state === 'review' && card.dueDate === dStr'`), completely ignoring new card pipelines and learning cards.
- **Evidence**: [`src/modes/DashboardHome.tsx:119-154`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L119-L154) and [`src/modes/GlobalReviewMode.tsx:72-86`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/GlobalReviewMode.tsx#L72-L86)
- **Exact Code**:
  ```typescript
  // DashboardHome.tsx:126-136
  if (i === 0) {
    count = reviewStats.totalDue; // 114 (67 new + 12 learning + 35 review)
  } else {
    for (const deck of displayedDecks) {
      for (const card of deck.cards) {
        if (card.state === 'review' && card.dueDate === dStr) {
          count++; // Only looks for review state! Yields 5, 0, 2, 0, 0, 0
        }
      }
    }
  }
  ```
- **Proposed Fix**:
  1. Add an app-level or global session cap for new cards and reviews per day.
  2. Normalize the forecast algorithm: forecast review counts based on active intervals and scheduled graduates, or clearly label Day 0 as "Ready Now" and Days 1–6 as "Scheduled Reviews".
- **Effort**: Medium (3–4 hours).

---

#### 3. Storage Eviction Risk & Synchronous Persistence Bottleneck
- **Status**: `NEEDS-REVIEW`
- **Violation**: Non-Negotiable #1 & #7 ("Decks of 5,000 cards stay smooth", data survives sync).
- **What is wrong**: All application data (decks, cards, review logs, folders) is serialized as a single JSON blob into browser `localStorage` (`recall.data.v1`).
  - `localStorage` has a hard 5MB quota limit across most mobile and desktop browsers. A deck with 5,000 accounting cards (long questions, journal entries, review history logs) will exceed 5MB and throw `QuotaExceededError`.
  - Serializing and parsing megabytes of JSON on every card review blocks the main JavaScript thread, directly violating the <100ms response guarantee.
  - Browser cache eviction policies can wipe `localStorage` if device storage is constrained, risking complete student data loss without IndexedDB persistence and `navigator.storage.persist()`.
- **Evidence**: [`src/lib/storage.ts:224-260`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/storage.ts#L224-L260)
- **Exact Code**:
  ```typescript
  // storage.ts:252-258
  export function saveData(data: AppData): boolean {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); // Synchronous stringify & save
      return true;
    } catch (err) {
      console.error('[recall] Failed to save data (storage full?)', err);
      return false; // Silently fails if quota exceeded!
    }
  }
  ```
- **Proposed Fix**: Transition to a unified repository interface backed by IndexedDB (with automatic version migration and export backup). Request `navigator.storage.persist()` on supported browsers.
- **Effort**: Large (6–8 hours).

---

#### 4. File System Access API Incompatible with Mobile Browsers
- **Status**: `NEEDS-REVIEW`
- **Violation**: Non-Negotiable #6 ("Mobile is first-class: every screen works at 390px with touch. No desktop-only browser API without a fallback.")
- **What is wrong**: The "Sync Folder" feature relies exclusively on `window.showDirectoryPicker` (the File System Access API). This API is strictly desktop Chrome/Edge only. It is completely unavailable on mobile Safari (iOS) and mobile Chrome (Android). On mobile devices, attempting folder sync produces an error toast directing users to "use Chrome or Edge on desktop".
- **Evidence**: [`src/lib/fsSync.ts:23-26`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/fsSync.ts#L23-L26) and [`src/components/Sidebar.tsx:104-108`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/Sidebar.tsx#L104-L108)
- **Exact Code**:
  ```typescript
  // fsSync.ts:24-26
  export function isFileSystemAccessSupported(): boolean {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }
  // Sidebar.tsx:105-108
  if (!isFileSystemAccessSupported()) {
    toast.push('File System Access API is not supported in this browser. Please use Chrome or Edge.');
    return;
  }
  ```
- **Proposed Fix**: Provide a mobile-friendly file repository alternative: multi-file upload (`<input type="file" webkitdirectory multiple>`) or cloud sync backend fallback.
- **Effort**: Medium (4–5 hours).

---

### Priority 1 (P1) — Major UX & Functional Issues

#### 5. Course "Learned" Progress Bar Metric Misalignment
- **Status**: `NEEDS-REVIEW`
- **What is wrong**: The Course Card progress bar calculates `maturePct = Math.round((matureCount / totalCards) * 100)`, where `mature` is strictly cards with interval >= 21 days (`MATURE_INTERVAL = 21`). However, the UI label above the bar reads **"Learned"**. If a student has 47 cards in progress (12 in learning steps and 35 in early review intervals like 1d, 4d, 6d), `matureCount` is 0. The card displays `"Not started"` with an empty bar, completely demoralizing the student.
- **Evidence**: [`src/modes/DashboardHome.tsx:463-472`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L463-L472) and [`src/modes/DashboardHome.tsx:543-555`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L543-L555)
- **Screenshot Evidence**: `docs/ux/screenshots/desktop-1440-dark-01-home.png` (Course card shows "Not started" at 0% while 50 cards are due).
- **Exact Code**:
  ```typescript
  // DashboardHome.tsx:463-472
  for (const d of folderDecks) {
    const c = deckCounts(d, now);
    folderDue += c.new + c.learning + c.review;
    matureCount += c.mature; // interval >= 21
  }
  const maturePct = totalCards ? Math.round((matureCount / totalCards) * 100) : 0;
  // DashboardHome.tsx:543-546
  <span className="font-bold font-mono text-slate-700 dark:text-zinc-200">
    {maturePct === 0 ? 'Not started' : `${maturePct}%`}
  </span>
  ```
- **Proposed Fix**: Align the label with the metric: either display a multi-segment progress bar (New vs In Progress vs Mastered), or calculate "In Progress / Studied" as cards with `reps > 0` or state !== `'new'`.
- **Effort**: Low (2 hours).

---

#### 6. Flawed Study Duration Estimate (~8s Hardcoded)
- **Status**: `NEEDS-REVIEW`
- **What is wrong**: The estimated finish time is hardcoded as `reviewStats.totalDue * 8` seconds. For accounting questions (reading a complex problem, calculating ratios, verifying debit/credit journal entries), 8 seconds is impossible. For 114 cards, it estimates "about 15 min" (8 seconds per card), creating false expectations.
- **Evidence**: [`src/modes/DashboardHome.tsx:110-116`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L110-L116)
- **Exact Code**:
  ```typescript
  // DashboardHome.tsx:110-116
  const estimatedTimeStr = useMemo(() => {
    if (reviewStats.totalDue === 0) return '0 min';
    const totalSecs = reviewStats.totalDue * 8; // 8 seconds per card
    if (totalSecs < 60) return '< 1 min';
    const mins = Math.max(1, Math.round(totalSecs / 60));
    return `about ${mins} min`;
  }, [reviewStats.totalDue]);
  ```
- **Proposed Fix**: Base time estimate on user's actual historical review duration logged in `history.t`, or use an accounting-realistic baseline of 25–35 seconds per card.
- **Effort**: Low (1–2 hours).

---

#### 7. Habit Streak Calculation Disconnect & Dot Legend Absence
- **Status**: `NEEDS-REVIEW`
- **What is wrong**:
  1. In `Sidebar.tsx`, `calculateStreak` checks if `statsDays[srsToday()]` has reviews; if not, it checks `addDays(today, -1)`. If neither has reviews, streak is 0. Meanwhile, the 7-day dot strip displays 4 filled amber dots from earlier in the week, creating an apparent contradiction ("0 days streak" with 4 glowing dots).
  2. The 7 dots have no legend or explanatory tooltip.
  3. `Sidebar.tsx:521` contains a grammatical code typo: `{streak === 1 ? 'day streak' : 'day streak'}`.
- **Evidence**: [`src/components/Sidebar.tsx:48-57`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/Sidebar.tsx#L48-L57) and [`src/components/Sidebar.tsx:515-562`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/Sidebar.tsx#L515-L562)
- **Exact Code**:
  ```typescript
  // Sidebar.tsx:520-522
  <span className="text-xs font-semibold text-[var(--text-primary)]">
    {streak === 1 ? 'day streak' : 'day streak'} {/* TYPO: always 'day streak' */}
  </span>
  ```
- **Proposed Fix**: Add a clear tooltip/legend for the weekly habit strip. Fix streak pluralization (`${streak} day streak` vs `${streak} days streak`). Clarify current streak vs weekly active days.
- **Effort**: Low (1 hour).

---

#### 8. Celebration Checkmark on "Reviewed today: 0 cards"
- **Status**: Confirmed UX Bug
- **What is wrong**: On Home, next to "SM-2", the badge reads "Reviewed today: 0 cards" accompanied by an emerald green checkmark icon (`CheckCircle2 text-emerald-500`). Showing a green completed checkmark when 0 reviews have occurred is confusing and counter-intuitive.
- **Evidence**: [`src/modes/DashboardHome.tsx:240-243`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L240-L243)
- **Screenshot Evidence**: `docs/ux/screenshots/desktop-1440-dark-01-home.png`
- **Exact Code**:
  ```typescript
  <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-1">
    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
    <span>Reviewed today: <strong className="text-[var(--text-primary)]">{todayReviewed}</strong> cards</span>
  </div>
  ```
- **Proposed Fix**: Show a neutral clock or counter icon when `todayReviewed === 0`, and only render the emerald checkmark when the daily goal or review queue is completed.
- **Effort**: Low (30 minutes).

---

#### 9. Misleading "Live" Badge on Disconnected Sync Folder
- **Status**: Confirmed UX Bug
- **What is wrong**: When no watched folder is connected, the sidebar button displays an active badge reading "Live". This misleads users into believing background synchronization is actively running.
- **Evidence**: [`src/components/Sidebar.tsx:498-501`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/Sidebar.tsx#L498-L501)
- **Exact Code**:
  ```typescript
  <span className="shrink-0 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-primary)]">
    Live
  </span>
  ```
- **Proposed Fix**: Change badge to "Connect" or "Setup" when no folder is active. Only display "Live" or "Synced" when an active directory handle is confirmed.
- **Effort**: Low (30 minutes).

---

#### 10. Triple Redundancy of Review Call-to-Action on Home
- **Status**: Confirmed UX Clutter
- **What is wrong**: On the Home screen, the same "cards due" message is repeated three times:
  1. Priority Hero: "114 cards due today ... Start Daily SRS Review"
  2. Course Shelf Card: "114 due"
  3. Study Set Card: "Study 114 cards"
  All three trigger overlapping review experiences.
- **Evidence**: [`src/modes/DashboardHome.tsx:270, 517, 726`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L270)
- **Proposed Fix**: Give each shelf a distinct purpose: The Priority Hero handles the primary global review session; the Course shelf shows broader curriculum progress; individual deck cards focus on set exploration and casual study.
- **Effort**: Medium (2 hours).

---

### Priority 2 (P2) — Visual Design Direction & Consistency

#### 11. Overly Saturated Neon Theme Presets vs Calm Editorial Direction
- **Status**: Visual Direction Non-Compliance
- **What is wrong**: The current palette system features vivid, glowing themes (Linear Indigo `#6366f1`, Raycast Cyber `#0ea5e9`, Crimson Ruby `#f43f5e`, Mint Matrix `#10b981`) with heavy neon glow effects (`box-shadow: 0 4px 14px var(--accent-glow)`). This contradicts the project's design mandate:
  > *"Calm, editorial, tactile. Soft charcoal dark (around #14161b) and warm paper light (around #f6f4ef), off-white and dark slate text, never pure black or white. Generous whitespace, soft layered surfaces instead of borders and glows, one accent colour."*
- **Evidence**: [`src/lib/theme.ts:15-64`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/theme.ts#L15-L64) and [`src/index.css:9-125`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/index.css#L9-L125)
- **Proposed Fix**: Re-tune the core color tokens:
  - Dark mode: Soft charcoal `#14161b` background, layered `#1c1e24` surfaces.
  - Light mode: Warm paper `#f6f4ef` background, soft `#ffffff` surfaces.
  - Eliminate neon drop-shadows and glows in favor of quiet layered depth. Preserve "Brutalist Mono" as a selectable option.
- **Effort**: Medium (3 hours).

---

#### 12. Sans-Serif Typeface on Card Faces
- **Status**: Design Direction Non-Compliance
- **What is wrong**: Card fronts and backs in [`FormattedCardText.tsx`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/FormattedCardText.tsx#L312) explicitly specify `font-sans`. The project requires:
  > *"A readable serif for card faces, a clean sans for UI, mono only for numerals and metadata."*
- **Evidence**: [`src/components/FormattedCardText.tsx:312, 324`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/FormattedCardText.tsx#L312)
- **Proposed Fix**: Apply an elegant, highly readable serif font family (e.g. `font-serif` / Georgia / Charter) to card face content, while retaining sans-serif for UI labels and mono for numbers.
- **Effort**: Low (1 hour).

---

#### 13. Technical Jargon Exposing SRS Internals
- **Status**: Design Direction Non-Compliance
- **What is wrong**: Home screen and cards are littered with algorithmic jargon: `"SM-2"`, `"SuperMemo 2"`, `"SRS"`, `"Short-term interval steps"`, and `"SM-2 mature threshold"`.
- **Evidence**: [`src/modes/DashboardHome.tsx:225-235, 333, 538`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L225)
- **Proposed Fix**: Replace technical jargon with human, editorial phrasing:
  - "SM-2 Scheduling" → "Spaced Repetition"
  - "Short-term interval steps" → "Cards in practice"
  - "SM-2 mature threshold" → "Long-term mastery"
- **Effort**: Low (1 hour).

---

#### 14. Conflicting Semantic Colours (Course Folders vs Card States)
- **Status**: Design Direction Non-Compliance
- **What is wrong**: The initial courses are assigned amber and emerald (`storage.ts:27, 34`). At the same time, amber is the system color for "Learning" cards and emerald is the system color for "Review" cards. This creates visual ambiguity when amber badges appear for both courses and learning queues.
- **Evidence**: [`src/lib/storage.ts:27, 34`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/storage.ts#L27) and [`src/modes/DashboardHome.tsx:321, 341`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L321)
- **Proposed Fix**: Reserve desaturated amber and emerald strictly for SRS learning and review states. Use quiet neutral tints or distinctive non-competing hues (e.g. slate, warm grey, subtle indigo) for courses.
- **Effort**: Low (1 hour).

---

#### 15. Inconsistent Platform Shortcuts (Mac ⌘ vs Windows Ctrl)
- **Status**: Minor Polish
- **What is wrong**: While the search bar in `AppHeader.tsx` adapts (`⌘K` vs `Ctrl K`), `ShortcutsModal.tsx` hardcodes `Ctrl Z`, and `EditCardModal.tsx` contains corrupted text `Ctrl ?`.
- **Evidence**: [`src/components/EditCardModal.tsx:86`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/EditCardModal.tsx#L86) and [`src/components/ShortcutsModal.tsx:14`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/ShortcutsModal.tsx#L14)
- **Proposed Fix**: Create a shared `formatHotkey(shortcut)` helper that renders `⌘` on macOS and `Ctrl` on Windows/Linux.
- **Effort**: Low (1 hour).

---

### Priority 3 (P3) — Accessibility, Mobile Targets & Edge Cases

#### 16. Touch Targets Below 44x44px Minimum (WCAG 2.2 AA)
- **Status**: Accessibility Non-Compliance
- **What is wrong**: Multiple interactive buttons (e.g. deck settings `!h-7 !w-7` [28x28px], quick action icons `!h-8 !w-8` [32x32px], and folder edit buttons) measure well below the WCAG 2.2 Level AA target size minimum of 44x44 CSS pixels.
- **Evidence**: [`src/modes/DashboardHome.tsx:663, 734, 746, 758`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DashboardHome.tsx#L663)
- **Proposed Fix**: Expand button touch hit areas using minimum bounding padding (`min-w-[44px] min-h-[44px]`) or invisible hit-slop wrappers.
- **Effort**: Low (1–2 hours).

---

#### 17. Color-Only Indicators in Dot Track
- **Status**: Accessibility Non-Compliance
- **What is wrong**: The 7-day dot strip in `Sidebar.tsx` conveys review status purely through amber fill vs dark grey fill (`bg-amber-400` vs `bg-slate-300`). Color-blind users cannot easily discern active streak days.
- **Evidence**: [`src/components/Sidebar.tsx:552-560`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/Sidebar.tsx#L552-L560)
- **Proposed Fix**: Add distinct shape or icon indicators (e.g. checkmark or ring outline) alongside color changes.
- **Effort**: Low (1 hour).

---

#### 18. Large Deck Performance in Deck Editor (No Virtualisation)
- **Status**: Performance Scalability
- **What is wrong**: While the Casual Flashcard Mode handles large card sets by virtualizing the track slider, the Card Browser / Deck Editor (`DeckEditorView.tsx`) renders table rows without DOM virtualisation (`react-window` or `@tanstack/react-virtual`). A deck of 5,000 cards will mount 5,000 table rows, causing severe frame drops.
- **Evidence**: [`src/modes/DeckEditorView.tsx:600-740`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/DeckEditorView.tsx#L600)
- **Proposed Fix**: Implement list virtualisation for the deck table view.
- **Effort**: Medium (3–4 hours).

---

## Part 3: Summary Matrix

| Finding ID | Area | Severity | Effort | Status |
| :--- | :--- | :---: | :---: | :--- |
| **P0-1** | CSV Import Content Mutation | P0 | 1–2h | `NEEDS-REVIEW` |
| **P0-2** | Uncapped Global Daily Limits & Broken Forecast | P0 | 3–4h | `NEEDS-REVIEW` |
| **P0-3** | Storage Eviction Risk (localStorage 5MB limit) | P0 | 6–8h | `NEEDS-REVIEW` |
| **P0-4** | Desktop-Only File System Access API on Mobile | P0 | 4–5h | `NEEDS-REVIEW` |
| **P1-5** | "Learned" Progress Bar 0% Disconnect | P1 | 2h | `NEEDS-REVIEW` |
| **P1-6** | Unrealistically Fast Duration Estimate (8s/card) | P1 | 1–2h | `NEEDS-REVIEW` |
| **P1-7** | Habit Streak Disconnect & Pluralization Bug | P1 | 1h | `NEEDS-REVIEW` |
| **P1-8** | Green Checkmark on 0 Cards Reviewed | P1 | 30m | Confirmed |
| **P1-9** | Misleading "Live" Sync Folder Badge | P1 | 30m | Confirmed |
| **P1-10** | Triple Redundancy of Review CTAs | P1 | 2h | Confirmed |
| **P2-11** | Saturated Neon Themes vs Calm Editorial Palette | P2 | 3h | Confirmed |
| **P2-12** | Sans-Serif Font on Card Faces (Serif Required) | P2 | 1h | Confirmed |
| **P2-13** | Algorithmic Technical Jargon (SM-2, SRS) | P2 | 1h | Confirmed |
| **P2-14** | Conflicting Color Semantics (Folders vs States) | P2 | 1h | Confirmed |
| **P2-15** | Keyboard Shortcut OS Adaptation (Mac vs Win) | P2 | 1h | Confirmed |
| **P3-16** | Touch Targets Below 44x44px Minimum | P3 | 1–2h | Confirmed |
| **P3-17** | Color-Only Indicators in Dot Track | P3 | 1h | Confirmed |
| **P3-18** | Lack of Virtualisation in Deck Editor | P3 | 3–4h | Confirmed |
