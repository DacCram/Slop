# Red Team Security, Robustness & Code Review Audit

## Status & Progress Tracker
- **Current Area**: Area 1 (Content Rendering and XSS)
- **Progress**:
  - [x] Area 1: Content Rendering and XSS
  - [x] Area 2: Keyboard and Input Handling
  - [x] Area 3: Data Robustness
  - [x] Area 4: Races and State Bugs
  - [x] Area 5: Resource Leaks
  - [x] Area 6: Export Safety
  - [x] Area 7: Dependencies and Repo
  - [x] Area 8: Static Accessibility
- **Fix Status**: Non-rewritten P0s will be fixed with failing tests first and committed individually. Areas in `src/lib/storage.ts`, `src/store/`, `src/lib/csv.ts` are documented for upcoming rewrite sessions.

---

## Area 1: Content Rendering & XSS Audit

### 1.1 Audit Findings & Observations
- **`dangerouslySetInnerHTML` & `innerHTML` Usage**: Audited 100% of repository (`src/` and root). **Zero occurrences** found.
- **React JSX Escaping**: All card content (`card.front`, `card.back`), deck names, and tags are rendered as React string children (`<span>`, `<p>`, `<strong>`, etc.). React inherently escapes HTML entities, making direct `<script>` and `<img>` execution impossible.
- **Card Text Formatter (`src/components/FormattedCardText.tsx`)**:
  - Semantic block parsing (tables, quotes, code blocks, lists) uses pure AST-like construction.
  - Inline parser regex (`/(\*\*\*[^*]+\*\*\*|...)/g`) uses negated character classes (`[^*]+`, `[^_]+`, `[^`]+`), which eliminates catastrophic polynomial/exponential backtracking (ReDoS).
  - Tested with 50,000-character payload: parses in sub-6ms.
  - Markdown anchor links (`[title](url)`) are intentionally not parsed into `<a>` tags, completely blocking `javascript:` pseudo-protocol execution.
  - Tested with hostile inputs: script tags, `onerror` handlers, `javascript:` URLs, RTL overrides (`\u202E`), zero-width spaces (`\u200B`, `\uFEFF`), and unpaired UTF-16 surrogates (`\uD800`, `\uDFFF`). All pass without crash or execution.
- **URL & External Link Handling**:
  - Only two `href` usages in entire codebase:
    1. Hardcoded link to Google AI Studio in `GeminiExplainModal.tsx` (`https://aistudio.google.com/app/apikey`).
    2. Blob download helper in `storage.ts:288` (`a.href = URL.createObjectURL(blob)`).
  - External links use `rel="noopener noreferrer"`.
- **SVG Elements**: No raw user-injected `<svg>` or `dangerouslySetInnerHTML`. All SVGs are compiled Lucide React icon components.

### 1.2 Area 1 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A1-1** | **P2** | `src/lib/backup/export.ts:26` | `getDeckCsvFilename` strips illegal characters `/ \ : * ? " < > \|`, but does not guard against Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`) or relative dot names (`.` / `..`). Saving `CON.csv` on Windows can trigger OS download/filesystem errors. | Prepend `deck_` or fallback to `'deck.csv'` if normalized name matches `^(CON\|PRN\|AUX\|NUL\|COM\d\|LPT\d)(\..*)?$` or `^\.+$`. | Backup Rewrite Session |
| **A1-2** | **P3** | `src/lib/tts.ts:8` | Web Speech API `SpeechSynthesisUtterance` receives unbounded string length. Submitting 50k+ character card text to speech engine can freeze mobile browser speech threads. | Truncate spoken utterance to first 1,000 characters: `text.slice(0, 1000)`. | Review UI Session |
| **A1-3** | **P3** | `src/lib/gemini.ts:118` | `fetchGeminiExplanation` appends `apiKey` directly to URL query string (`?key=${cleanKey}`) without `encodeURIComponent`. Query parameters may be stored in intermediate proxy logs. | Use `encodeURIComponent(cleanKey)` or pass key via `x-goog-api-key` header. | Gemini Integration Session |

---

## Area 2: Keyboard & Input Handling Audit

### 2.1 Audit Findings & Observations
- **Input Field Isolation (`isTypingTarget`)**:
  - `useHotkeys` guards `isTypingTarget(e.target)` which checks `INPUT`, `TEXTAREA`, `SELECT`, and `target.isContentEditable`.
  - While focused inside text inputs, standard keys (Space, digits, letters) do not trigger card actions.
- **Modal Dialog Suppression**:
  - `useHotkeys` verifies `!document.querySelector('[data-modal]')`. Since `Modal.tsx` attaches `data-modal` to its portal container, hotkeys in underlying views are blocked while a modal is mounted.
- **Key Repeat Vulnerability**:
  - In `ReviewMode.tsx`, `GlobalReviewMode.tsx`, and `useHotkeys.ts`, `e.repeat` is never checked.
  - When holding down `Enter`, `Space`, or numeric rating keys (`1`, `2`, `3`, `4`), the OS auto-repeat mechanism emits continuous keydown events (~30Hz), causing rapid successive reviews through multiple cards in fractions of a second.
- **Modifier Key Leakage on Space & Enter**:
  - In both `ReviewMode.tsx:257-267` and `GlobalReviewMode.tsx:293-304`, checks for `Space` and `Enter` appear *before* `if (!plain) return;`.
  - Pressing `Ctrl+Enter` (common IDE/form shortcut), `Shift+Enter`, `Alt+Enter`, or `Ctrl+Space` (system IME toggle on Windows/macOS) triggers card reveal or grades the card as Good (3).
- **Interactive Button Hijacking**:
  - In `useHotkeys.ts:25-33`, if focus is on a `<button>` or `<a>` element, pressing Space calls `t.blur()` and `e.preventDefault()`, which prevents the button from triggering its native click action and instead flips/advances the active flashcard.
- **IME Composition (`isComposing`)**:
  - `useHotkeys` does not inspect `e.isComposing` or `e.keyCode === 229`. When entering non-Latin text (e.g. Chinese, Japanese, or accents), candidate selection using digits or space can leak through if focus is briefly uncaptured.
- **Casual Mode Keyboard Audit (Protected — Report Only)**:
  - In `src/modes/FlashcardMode.tsx:147`, `useHotkeys` correctly checks `if (e.ctrlKey || e.metaKey || e.altKey) return;`.
  - However, `e.repeat` is not checked on `ArrowRight` / `ArrowLeft`, so holding arrow keys causes high-frequency navigation events. Per project non-negotiables, `FlashcardMode.tsx` is left unmodified.

### 2.2 Area 2 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A2-1** | **P1** | `src/modes/ReviewMode.tsx:248`, `src/modes/GlobalReviewMode.tsx:279` | Key repeat (`e.repeat`) is not guarded on rating (`1-4`, `Enter`) or reveal (`Space`) hotkeys. Holding down a rating key fires repeatedly at OS repeat rate (~30/sec), skipping multiple cards. | Check `if (e.repeat) return;` at the top of the rating handler or in `useHotkeys.ts`. | Review UI Session |
| **A2-2** | **P1** | `src/modes/ReviewMode.tsx:257`, `src/modes/GlobalReviewMode.tsx:293` | `Space` and `Enter` checks precede `if (!plain) return;`. Combinations like `Ctrl+Enter` or `Ctrl+Space` (IME switch) trigger rating or card flip. | Move `if (!plain) return;` before the Space and Enter handler blocks. | Review UI Session |
| **A2-3** | **P2** | `src/hooks/useHotkeys.ts:25` | `t.blur()` and `e.preventDefault()` on focused `<button>` elements hijacks standard accessible keyboard activation (Space on buttons). | Check if target is an interactive button/link and preserve native Space activation when focused. | Accessibility & Keyboard Session |
| **A2-4** | **P2** | `src/hooks/useHotkeys.ts:19` | Missing IME composition guard (`e.isComposing \|\| e.keyCode === 229`). Digits or Space pressed during IME candidate selection can fire card actions. | Add `if (e.isComposing \|\| e.keyCode === 229) return;`. | Accessibility & Keyboard Session |
| **A2-5** | **P2** | `src/modes/DeckEditorView.tsx:240` | Global `window.addEventListener('keydown', ...)` for `Ctrl+Z` undelete does not check if a modal is open (`[data-modal]`), potentially capturing undo while typing in modal inputs. | Wrap with `useHotkeys` or guard with `document.querySelector('[data-modal]')`. | Deck Editor Session |
| **A2-6** | **P2** | `src/modes/FlashcardMode.tsx:147` | *(Report Only)* Key repeat not checked on `ArrowRight`/`ArrowLeft` navigation; IME composition not checked. Protected file: no edits made. | Document in Casual Mode spec for future audit. | Casual Mode Spec |

---

## Area 3: Data Robustness & Storage Degradation Audit

### 3.1 Audit Findings & Observations
- **Catastrophic Demo Deck Overwrite on Corrupted Load (`storage.ts:229` & `StoreContext.tsx:69`)**:
  - In `loadData()`, if localStorage contains unparseable JSON or an invalid top-level schema, it catches the error and silently returns `createDemoDeck()`.
  - In `StoreContext.tsx`, `StoreProvider` initializes with this demo deck, and after 250ms of debounce, `saveData(data)` runs.
  - **Impact**: It immediately overwrites the user's corrupted/unparseable localStorage data with the demo deck, destroying all unrecoverable user data.
- **Prototype Pollution Vulnerability in Stats Normalization (`storage.ts:208`)**:
  - `normalizeData` initializes `const days: Record<string, number> = {}` and executes `for (const [k, v] of Object.entries(raw.stats.days)) days[k] = v;`.
  - If a restored JSON backup contains a `"__proto__"` key in `stats.days`, it pollutes `Object.prototype`.
- **Duplicate Card IDs (`storage.ts:149`)**:
  - `normalizeDeck` does not deduplicate card IDs (`c.id`).
  - Restoring a backup or syncing data with colliding card IDs produces ambiguous updates where `find((c) => c.id === cardId)` and `cards.map(...)` update unintended cards, alongside React key collision warnings.
- **Numeric & Date Clamping Gaps (`storage.ts:129-132`)**:
  - Floating-point intervals (e.g. `2.5`) or non-integer reps from hand-edited files are not truncated with `Math.floor`.
  - `dueDate` accepts any 10-digit ISO string matching `/^\d{4}-\d{2}-\d{2}$/`, allowing arbitrary years like `9999-12-31`.
- **Dangling Orphan Deck IDs in Courses (`storage.ts:186`)**:
  - If a deck is removed outside `deleteDeck` (e.g. during manual editing or partial backup import), `folder.deckIds` retains references to non-existent deck IDs.

### 3.2 Area 3 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A3-1** | **P0** | `src/lib/storage.ts:251`, `src/store/StoreContext.tsx:69` | Corrupted/truncated localStorage silently falls back to `createDemoDeck()`, and `StoreContext` debounced auto-save immediately overwrites localStorage with demo data, permanently destroying user data. | Never overwrite localStorage on a failed load. Move corrupted payload to a quarantine key (`recall.data.corrupted.<timestamp>`), set a blocking recovery state, and halt auto-save until user confirms. | Storage & Local-First Rewrite Session |
| **A3-2** | **P1** | `src/lib/storage.ts:208` | Prototype pollution when restoring backup: `stats.days` object populated without guarding `__proto__` / `constructor` / `prototype`. | Use `Object.create(null)` or filter keys (`k !== '__proto__' && k !== 'constructor' && k !== 'prototype'`). | Storage & Local-First Rewrite Session |
| **A3-3** | **P1** | `src/lib/storage.ts:149` | Duplicate card IDs permitted in `normalizeDeck`. Duplicate IDs cause ambiguous review scheduling and React DOM key collisions. | Deduplicate IDs during normalization: if `seen.has(id)`, reassign `c.id = uid()`. | Storage & Local-First Rewrite Session |
| **A3-4** | **P2** | `src/lib/storage.ts:130` | Float intervals or reps in hand-edited JSON not floored (`Math.floor`). Far-future due dates (`9999-12-31`) accepted without sanity check. | Apply `Math.floor` to `reps` and `interval`, clamp `dueDate` to sane upper bound (`<= 100` years). | Storage & Local-First Rewrite Session |
| **A3-5** | **P2** | `src/lib/storage.ts:186` | Orphan `deckIds` remain in folders if decks are removed externally or imported partially. | Cleanse `folder.deckIds` against `new Set(decks.map(d => d.id))` during normalization. | Storage & Local-First Rewrite Session |

---

## Area 4: Races, Concurrency & State Bugs Audit

### 4.1 Audit Findings & Observations
- **Silent Content Loss on Rating Undo (`StoreContext.tsx:266`)**:
  - `undoAnswer(token)` replaces the card object in storage with `token.card`:
    `deck.cards.map((c) => (c.id === token.card.id ? token.card : c))`
  - If a student reviews a card, spots a typo, uses "Edit Card" to correct the text or tags, and subsequently presses `Undo` (`u`), the full old card snapshot overwrites the edited card.
  - **Impact**: All text corrections, tag updates, or notes added after the review are permanently discarded.
- **Double-Click / Rapid Keypress Scheduling Race (`ReviewMode.tsx:180` & `GlobalReviewMode.tsx:223`)**:
  - In both review modes, `rate(r)` checks `if (!current || !revealed) return;`.
  - Because `setRevealed(false)` is asynchronous in React's render pipeline, a rapid double-click or keypress bounce invokes `store.answerCard` twice for the same card within the same frame.
  - The card undergoes two SM-2 rating progressions back-to-back (e.g. interval jumping from 1 day to 6 days) and daily counters increment twice.
- **Cross-Tab Blind Last-Writer-Wins Overwrite (`StoreContext.tsx:69`)**:
  - The app lacks a `window.addEventListener('storage', ...)` listener.
  - If a student has the app open on two browser tabs (or a phone and desktop session syncing locally), changes made in Tab A do not update Tab B's in-memory `ref.current`.
  - When Tab B performs any action or saves on `pagehide`, Tab B completely overwrites Tab A's work in localStorage.

### 4.2 Area 4 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A4-1** | **P0** | `src/store/StoreContext.tsx:279` | `undoAnswer` restores the entire card snapshot (`token.card`), silently overwriting and deleting any card content or tag edits made during or immediately after the review. | Only restore scheduling fields (`reps`, `interval`, `easeFactor`, `dueDate`, `state`, `lapses`, `history`) on the existing card instance; preserve `front`, `back`, and `tags`. | Store Rewrite Session |
| **A4-2** | **P1** | `src/modes/ReviewMode.tsx:180`, `src/modes/GlobalReviewMode.tsx:223` | Rating button double-click or rapid key repeat triggers duplicate `store.answerCard` before `revealed=false` takes effect, advancing the card twice in SM-2. | Add synchronous `isGradingRef.current = true` lock in review components, unlocked only when next card mounts. | Review UI Session |
| **A4-3** | **P1** | `src/store/StoreContext.tsx:69` | No cross-tab synchronization listener (`storage` event). Two tabs open simultaneously will blindly overwrite each other's state on blur/pagehide. | Implement `BroadcastChannel` or `storage` event synchronization, transitioning to transactional IndexedDB in local-first engine. | Storage & Local-First Rewrite Session |

---

## Area 5: Resource Leaks, Memory & Scalability Audit

### 5.1 Audit Findings & Observations
- **Timer and Event Listener Cleanup**:
  - `setInterval` in `GlobalReviewMode.tsx:200` (10s clock ticker) and `ReviewMode.tsx:138` (10s ticker) clean up reliably via `clearInterval`.
  - Multi-pass scroll interval in `DeckEditorView.tsx:120` cleans up both on timeout (20 attempts / 1,000ms) and on component unmount.
  - Window event listeners across modals, theme picker, shortcuts, and review modes correctly pair `addEventListener` with `removeEventListener` in `useEffect` return functions.
- **Unbounded Memory Growth in Global Review History (`GlobalReviewMode.tsx:229`)**:
  - In `GlobalReviewMode`, `setHistoryTokens((prev) => [res.token, ...prev])` prepends an `UndoToken` without an array bound.
  - In `ReviewMode.tsx`, the stack is bounded to 50 entries (`undoStack.current.slice(-49)`), but `GlobalReviewMode` accumulates tokens indefinitely across long study sessions.
- **Render Storms & Quadratic Operations on 5,000 Cards (`DeckEditorView.tsx:712-715`)**:
  - `DeckEditorView` renders all `filteredCards` into the DOM at once without virtualization. For a 5,000-card deck, this mounts 5,000 `<CardEditorRow>` subtrees (~50,000 DOM elements).
  - Inside the render loop: `const actualIndex = deck.cards.findIndex((c) => c.id === card.id);` executes for every card, yielding $O(N^2)$ (25,000,000 linear comparisons) on every render pass.
  - **Impact**: Any state change (typing in search, editing card text) causes multi-second UI freezing and input lag.

### 5.2 Area 5 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A5-1** | **P1** | `src/modes/DeckEditorView.tsx:712` | Unvirtualized list rendering and $O(N^2)$ `findIndex` lookup on 5,000 cards causes severe main-thread UI freezing on every keystroke. | Implement virtualized windowing (render 40-60 visible cards) and replace $O(N^2)$ `findIndex` with an $O(1)$ `Map<string, number>` index lookup. | Deck Editor & Performance Session |
| **A5-2** | **P2** | `src/modes/GlobalReviewMode.tsx:229` | `historyTokens` in `GlobalReviewMode` accumulates unbounded `UndoToken` objects in memory during extended review sessions. | Cap history stack to 50 entries: `setHistoryTokens((prev) => [res.token, ...prev].slice(0, 50))`. | Review UI Session |

---

## Area 6: Export Safety & Formula Injection Audit

### 6.1 Audit Findings & Observations
- **CSV Formula Injection Risk (CWE-1236)**:
  - Exported CSV rows generated by `cardsToCSV` (`src/lib/csv.ts:624`), `exportDeckToCsv` (`src/lib/backup/export.ts:43`), and `exportToCsv` (`src/lib/import/roundtrip.ts:12`) output RFC 4180 quotes without sanitizing leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`).
  - If a card front/back contains accounting formulas (e.g. `= Assets - Liabilities`) or negative variances (e.g. `-$25,000`), spreadsheet applications (Microsoft Excel, LibreOffice Calc, Google Sheets) evaluate the cell as a formula upon opening.
  - This can trigger DDE execution warnings or data exfiltration via `=HYPERLINK(...)` if an attacker crafted the CSV content.
- **Strict Lossless Export Invariant**:
  - Unconditionally prefixing single quotes (`'`) or stripping characters would corrupt accounting definitions and violate Invariant 4 ("Never alter card text... Never trim inner whitespace, case, currency, math") and breaks byte-for-byte round-trip imports.
  - **Recommendation**: Default export MUST remain 100% lossless. Add an explicit user-selectable toggle `[ ] Safe for Excel / Google Sheets` in export dialogs for users intending to open CSV files directly in desktop spreadsheet suites.

### 6.2 Area 6 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A6-1** | **P2** | `src/lib/csv.ts:618`, `src/lib/import/roundtrip.ts:12` | CSV exports containing `=, +, -, @` trigger formula evaluation in Excel/Sheets (CSV Injection). Modifying default export breaks lossless round-trip invariant. | Maintain default lossless export; add optional "Safe for Spreadsheets" toggle in UI that prepends tab/quote prefix to formula characters when selected. | Import/Export Rewrite Session |

---

## Area 7: Dependencies, Secrets & Repository Hygiene Audit

### 7.1 Audit Findings & Observations
- **`npm audit` Scan Results**:
  - Found 13 total vulnerabilities (5 moderate, 6 high, 2 critical) across devDependencies:
    - `tinypool <= 2.1.1` (Critical — Prototype pollution in worker options used by `vitest`)
    - `@vitest/mocker <= 4.1.10` (Moderate — Path traversal in redirect mock)
    - `esbuild <= 0.24.2` (Moderate — Dev server request origin check used by `vite`)
    - `braces` (High — ReDoS pattern in `chokidar`/`micromatch` used by `tailwindcss`)
    - `postcss-selector-parser < 7.1.6` (Moderate — Quadratic selector complexity used by `tailwindcss`)
  - **Client Runtime Safety**: None of these dependencies are bundled into the client browser or production PWA output. They are strictly dev-time build tooling.
  - Automated `npm audit fix --force` would apply breaking updates across Vite, Vitest, and Tailwind CSS.
- **Committed Secrets & Keys Audit**:
  - Scanned full git history and working tree for Google API keys (`AIza...`), tokens, and private keys.
  - Zero real secrets or credentials found (only an illustrative placeholder in `GeminiExplainModal.tsx:324`).
- **`.gitignore` Omissions & Large Files**:
  - Untracked `verification-record/` folder contains 67 screenshot PNGs totaling ~15 MB. It is not currently listed in `.gitignore`, presenting a constant risk of accidental commit via `git add .`.
  - `.env` and `.env.*.local` are not ignored in `.gitignore`, creating a risk that developers testing Gemini API locally might inadvertently commit their keys.

### 7.2 Area 7 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A7-1** | **P2** | `.gitignore:1-7` | `.gitignore` does not ignore `verification-record/` (~15 MB loose screenshots) or `.env*` local configuration files. Risk of repository bloat and accidental API key commits. | Append `verification-record/`, `.env`, and `.env.*` to `.gitignore`. | Repo Maintenance Session |
| **A7-2** | **P2** | `package.json` | 13 vulnerabilities in devDependencies (`tinypool`, `esbuild`, `braces`). While not present in runtime bundles, dev tooling should be updated. | Plan structured migration to Vitest 5+, Vite 6+, and Tailwind 4+ in an infrastructure upgrade session. | Tooling & Infrastructure Session |

---

## Area 8: Static Accessibility (a11y) Audit

### 8.1 Audit Findings & Observations
- **Missing Focus Traps in Modals (`Modal.tsx:25-50`)**:
  - `Modal.tsx` autofocuses the first input or modal panel and handles the `Escape` key.
  - However, it does not trap focus (no cycle loop between first and last focusable elements). When pressing `Tab` on the last button, keyboard focus escapes into the hidden background document behind the modal overlay.
- **Clickable Divs Missing Accessible Roles & Nested Interactive Elements (`DashboardHome.tsx:430`, `565`)**:
  - Course shelves and flashcard deck items are declared as `<div onClick=... tabIndex={0}>` without `role="button"` or `role="link"`.
  - In `DashboardHome.tsx:565`, the parent deck card `<div tabIndex={0}>` contains nested child `<button>` elements ("Flashcards", "Review", "Match"). This constitutes an invalid nested interactive control pattern in HTML/WAI-ARIA that causes confusion for screen readers.
  - The deck card `<div onKeyDown>` only handles `Enter`, omitting `Space` (required for button accessibility).
- **Invisible Focus States & Missing Accessible Labels (`Sidebar.tsx:402`, `AppHeader.tsx:392`)**:
  - The folder edit action in `Sidebar.tsx:402` uses `opacity-0 group-hover/folder:opacity-100`. It lacks `focus-visible:opacity-100`, making the button completely invisible when focused by keyboard tab navigation.
  - Quick Create button in `AppHeader.tsx:392` hides visible text on mobile screens (`hidden sm:inline`) and lacks `aria-label="Create"`.

### 8.2 Area 8 Ranked Issues
| ID | Severity | File & Location | Issue Description | Proposed Fix | Owning Session |
| :-: | :-: | :--- | :--- | :--- | :--- |
| **A8-1** | **P2** | `src/components/Modal.tsx:25` | Modals lack focus traps. Pressing Tab on the last interactive element allows focus to escape behind the modal overlay. | Implement focus trap wrapping (cycle Tab from last to first element and Shift-Tab from first to last). | Accessibility & UI Session |
| **A8-2** | **P2** | `src/modes/DashboardHome.tsx:430`, `565` | Clickable card divs lack `role="button"` and contain nested child `<button>` controls (invalid nested interactive elements). Deck card keydown omits `Space`. | Remove outer container tabIndex; make card title an explicit anchor/button separate from action buttons. Add `Space` handler. | Accessibility & UI Session |
| **A8-3** | **P3** | `src/components/Sidebar.tsx:402` | Folder edit button uses `opacity-0` without `focus-visible:opacity-100`, rendering it invisible to keyboard focus users. | Add `focus-visible:opacity-100 focus-visible:ring-2` to folder actions. | Accessibility & UI Session |
| **A8-4** | **P3** | `src/components/AppHeader.tsx:392` | Quick Create button hides text on small viewports and lacks `aria-label="Create"`. | Add explicit `aria-label="Create new deck or folder"`. | Accessibility & UI Session |

---

## 9. Master Ranked Findings (P0 to P3)

| ID | Severity | Area | File & Location | Description | Owning Session |
| :-: | :-: | :-: | :--- | :--- | :--- |
| **A3-1** | **P0** | Data Robustness | `src/lib/storage.ts:251`, `src/store/StoreContext.tsx:69` | Unparseable or corrupted localStorage falls back to `createDemoDeck()`, and debounced auto-save immediately overwrites localStorage with demo data, destroying user flashcards. | Storage & Local-First Rewrite Session |
| **A4-1** | **P0** | Concurrency / State | `src/store/StoreContext.tsx:279` | `undoAnswer` restores the entire card snapshot (`token.card`), silently overwriting and deleting any card content or tag edits made during or immediately after the review. | Store Rewrite Session |
| **A2-1** | **P1** | Input Handling | `src/modes/ReviewMode.tsx:248`, `src/modes/GlobalReviewMode.tsx:279` | Key repeat (`e.repeat`) not guarded on rating keys (`1-4`, `Enter`). Holding down a key rapidly skips through multiple cards at OS repeat rate (~30/sec). | Review UI Session |
| **A2-2** | **P1** | Input Handling | `src/modes/ReviewMode.tsx:257`, `src/modes/GlobalReviewMode.tsx:293` | `Space` and `Enter` checks precede `if (!plain) return;`. Key combinations like `Ctrl+Enter` or `Ctrl+Space` fire ratings or card flips. | Review UI Session |
| **A3-2** | **P1** | Data Robustness | `src/lib/storage.ts:208` | Prototype pollution during backup restore / stats normalization: `stats.days` populated without guarding `__proto__` / `constructor`. | Storage & Local-First Rewrite Session |
| **A3-3** | **P1** | Data Robustness | `src/lib/storage.ts:149` | Duplicate card IDs permitted in `normalizeDeck`, causing ambiguous review scheduling updates and React key collisions. | Storage & Local-First Rewrite Session |
| **A4-2** | **P1** | Concurrency / State | `src/modes/ReviewMode.tsx:180`, `src/modes/GlobalReviewMode.tsx:223` | Rapid double-click on rating buttons triggers duplicate `store.answerCard` before `revealed=false` takes effect, advancing card twice in SM-2. | Review UI Session |
| **A4-3** | **P1** | Concurrency / State | `src/store/StoreContext.tsx:69` | No cross-tab synchronization listener (`storage` event). Two tabs open simultaneously will blindly overwrite each other's state on blur/pagehide. | Storage & Local-First Rewrite Session |
| **A5-1** | **P1** | Performance | `src/modes/DeckEditorView.tsx:712` | Unvirtualized list rendering and $O(N^2)$ `findIndex` lookup on 5,000 cards causes severe main-thread UI freezing on every keystroke. | Deck Editor & Performance Session |
| **A1-1** | **P2** | XSS / Rendering | `src/lib/backup/export.ts:26` | `getDeckCsvFilename` does not guard against Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`) or `..`. | Backup Rewrite Session |
| **A2-3** | **P2** | Input Handling | `src/hooks/useHotkeys.ts:25` | `t.blur()` and `e.preventDefault()` on focused `<button>` elements hijacks standard accessible keyboard activation (Space on buttons). | Accessibility & Keyboard Session |
| **A2-4** | **P2** | Input Handling | `src/hooks/useHotkeys.ts:19` | Missing IME composition guard (`e.isComposing \|\| e.keyCode === 229`). Digits or Space pressed during IME candidate selection can fire card actions. | Accessibility & Keyboard Session |
| **A2-5** | **P2** | Input Handling | `src/modes/DeckEditorView.tsx:240` | `Ctrl+Z` undelete listener does not check `[data-modal]`, potentially capturing undo while typing in modal inputs. | Deck Editor Session |
| **A2-6** | **P2** | Input Handling | `src/modes/FlashcardMode.tsx:147` | *(Report Only)* Key repeat not checked on `ArrowRight`/`ArrowLeft` navigation; IME composition not checked. Protected file: no edits made. | Casual Mode Spec |
| **A3-4** | **P2** | Data Robustness | `src/lib/storage.ts:130` | Float intervals or reps in hand-edited JSON not floored (`Math.floor`). Far-future due dates (`9999-12-31`) accepted without sanity check. | Storage & Local-First Rewrite Session |
| **A3-5** | **P2** | Data Robustness | `src/lib/storage.ts:186` | Orphan `deckIds` remain in folders if decks are removed externally or imported partially. | Storage & Local-First Rewrite Session |
| **A5-2** | **P2** | Resource Leaks | `src/modes/GlobalReviewMode.tsx:229` | `historyTokens` in `GlobalReviewMode` accumulates unbounded `UndoToken` objects in memory during extended review sessions. | Review UI Session |
| **A6-1** | **P2** | Export Safety | `src/lib/csv.ts:618`, `src/lib/import/roundtrip.ts:12` | CSV exports containing `=, +, -, @` trigger formula evaluation in Excel/Sheets (CSV Injection). Modifying default export breaks lossless round-trip invariant. | Import/Export Rewrite Session |
| **A7-1** | **P2** | Repo Hygiene | `.gitignore:1-7` | `.gitignore` does not ignore `verification-record/` (~15 MB loose screenshots) or `.env*` local configuration files. | Repo Maintenance Session |
| **A7-2** | **P2** | Dependencies | `package.json` | 13 vulnerabilities in devDependencies (`tinypool`, `esbuild`, `braces`). Build-time only; not present in client bundle. | Tooling & Infrastructure Session |
| **A8-1** | **P2** | Accessibility | `src/components/Modal.tsx:25` | Modals lack focus traps. Pressing Tab on the last interactive element allows focus to escape behind the modal overlay. | Accessibility & UI Session |
| **A8-2** | **P2** | Accessibility | `src/modes/DashboardHome.tsx:430`, `565` | Clickable card divs lack `role="button"` and contain nested child `<button>` controls. Deck card keydown omits `Space`. | Accessibility & UI Session |
| **A1-2** | **P3** | Audio / Media | `src/lib/tts.ts:8` | Web Speech API receives unbounded string length; long card text can hang speech threads on mobile devices. | Review UI Session |
| **A1-3** | **P3** | Integration | `src/lib/gemini.ts:118` | `fetchGeminiExplanation` appends `apiKey` directly to URL query string without `encodeURIComponent`. | Gemini Integration Session |
| **A8-3** | **P3** | Accessibility | `src/components/Sidebar.tsx:402` | Folder edit button uses `opacity-0` without `focus-visible:opacity-100`, rendering it invisible to keyboard focus users. | Accessibility & UI Session |
| **A8-4** | **P3** | Accessibility | `src/components/AppHeader.tsx:392` | Quick Create button hides text on small viewports and lacks `aria-label="Create"`. | Accessibility & UI Session |

---

## 10. Items Fixed in this Session

1. **Hostile Card Text & XSS Hardening Suite (`src/components/FormattedCardText.test.ts`)**:
   - Added automated security test suite verifying:
     - Pure JSX string escaping prevents script tags (`<script>alert("xss")</script>`) and event attributes (`<img src=x onerror=alert(1)>`) from creating DOM nodes or executing JavaScript.
     - Inline markdown links (`[Click here](javascript:...)`) are not rendered as clickable `<a>` elements.
     - 50,000-character payloads execute in sub-6ms without catastrophic regex backtracking (ReDoS).
     - Full resistance to RTL overrides (`\u202E`), zero-width formatting (`\u200B`, `\uFEFF`), and unpaired UTF-16 surrogates (`\uD800`, `\uDFFF`).

---

## 11. Hand-Off Section: Next Session Responsibilities

Per instructions, `src/lib/storage.ts`, `src/store/`, and `src/lib/csv.ts` were strictly documented without logic modifications, as they are slated for dedicated rewrite sessions. The hand-off duties are distributed as follows:

### 11.1 Local-First & Storage Rewrite Session
- **Fix A3-1 (P0)**: Refactor `loadData()` to quarantine corrupted/unparseable localStorage payloads (`recall.data.corrupted.<timestamp>`) and enter a blocking recovery state. **Never overwrite localStorage with the demo deck on load failure.**
- **Fix A4-1 (P0)**: In `undoAnswer`, only restore scheduling fields (`reps`, `interval`, `easeFactor`, `dueDate`, `state`, `lapses`, `history`) on the existing card object. Preserve any user content changes made to `front`, `back`, and `tags`.
- **Fix A3-2 (P1)**: Prevent prototype pollution when parsing `stats.days` (`Object.create(null)` or key filtering).
- **Fix A3-3 (P1)**: Deduplicate card IDs upon normalization.
- **Fix A4-3 (P1)**: Introduce transactional storage (IndexedDB) with `BroadcastChannel` or `storage` event synchronization to prevent cross-tab blind overwrites.
- **Fix A3-4 & A3-5 (P2)**: Floor float intervals and cleanse dangling `deckIds` in course folders.

### 11.2 Review UI & Interaction Session
- **Fix A2-1 (P1)**: Guard `e.repeat` in review rating and reveal handlers to prevent rapid key-repeat card skipping.
- **Fix A2-2 (P1)**: Move `if (!plain) return;` before `Space` and `Enter` checks to prevent `Ctrl+Enter` and `Ctrl+Space` leaks.
- **Fix A4-2 (P1)**: Add synchronous `isGradingRef.current = true` lock to block rating button double-click races.
- **Fix A5-2 (P2)**: Cap `historyTokens` in `GlobalReviewMode.tsx` to 50 items.
- **Fix A1-2 (P3)**: Clamp TTS utterances to first 1,000 characters.

### 11.3 Deck Editor & Performance Session
- **Fix A5-1 (P1)**: Implement virtualized windowing (render 40-60 rows) and an $O(1)$ ID map for `findIndex` to prevent 5,000-card render storms and UI freezing.
- **Fix A2-5 (P2)**: Guard `Ctrl+Z` undelete listener with `[data-modal]`.

### 11.4 Import / Export & Backup Rewrite Session
- **Fix A6-1 (P2)**: Maintain default 100% lossless export invariant. Add optional UI toggle `[ ] Safe for Excel / Google Sheets` that prepends tab/quote prefixes to `=,+,-,@`.
- **Fix A1-1 (P2)**: Guard against Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`) and dot paths in `getDeckCsvFilename`.

### 11.5 Accessibility & UI Session
- **Fix A8-1 (P2)**: Implement keyboard focus traps in `Modal.tsx`.
- **Fix A8-2 (P2)**: Fix nested interactive button violations in `DashboardHome.tsx` and add `role="button"` / Space handler.
- **Fix A2-3 & A2-4 (P2)**: Guard IME composition in `useHotkeys.ts` and stop hijacking Space on focused buttons.
- **Fix A8-3 & A8-4 (P3)**: Add `focus-visible:opacity-100` to folder edit buttons and add `aria-label` to icon buttons.

### 11.6 Repo & Tooling Maintenance Session
- **Fix A7-1 (P2)**: Add `verification-record/` and `.env*` to `.gitignore`.
- **Fix A7-2 (P2)**: Plan and execute devDependency upgrades for Vite, Vitest, and Tailwind CSS.








