# Lossless Import UI & Workflow Architecture

`docs/ux/import.md` details the architecture, UI controls, safety mechanisms, and verification harness for the lossless import subsystem (Session 6).

---

## 1. Overview & Architecture

The import system bridges Gemini NotebookLM CSV/TSV exports and user clipboard pastes into Recall study sets without losing or altering a single character.

```
                    ┌───────────────────────────────┐
                    │      User Input Channels      │
                    │ (Paste Box / Drag-Drop / Clip)│
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │   Web Worker (Off-Main-Thread)│
                    │   src/lib/import/importWorker │
                    ├───────────────────────────────┤
                    │ • parseImport()               │
                    │ • verifyRoundTrip()           │
                    │ • Physical Line Reconciliation│
                    └───────────────┬───────────────┘
                                    │
                                    ▼
                    ┌───────────────────────────────┐
                    │     Lossless Import Modal     │
                    │  src/components/ImportModal   │
                    ├───────────────────────────────┤
                    │ • Line Reconciliation Banner  │
                    │ • Lossless Round-Trip Badge   │
                    │ • Ignored Content Inspector   │
                    │ • "Needs Attention" Fixer     │
                    │ • Virtualised Card Windowing  │
                    │ • Destination & Duplicates    │
                    └───────┬───────────────┬───────┘
                            │               │
        ┌───────────────────┘               └───────────────────┐
        ▼                                                       ▼
┌───────────────────────────────┐               ┌───────────────────────────────┐
│     Repository Commit         │               │    Import History & Undo      │
│ • notifyBeforeRiskyOperation  │               │ • readSetting / writeSetting  │
│ • store.addDeck / appendCards │               │ • 30-Day Auto-Pruning         │
│ • Instant Casual Mode Avail   │               │ • 1-Click Exact State Restore │
└───────────────────────────────┘               └───────────────────────────────┘
```

---

## 2. Guarantees & Invariants

1. **Byte-for-Byte Fidelity**:
   - User content is never mutated, trimmed, converted to lowercase/uppercase, or stripped of currency symbols (`£`, `$`, `€`), math formulas (`$5\% \text{ to } 10\$$`), or journal pipes (`Dr X £100 | Cr Y £100`).
   - Only wrapping RFC 4180 quotes are removed and doubled quotes `""` are unescaped to `"`.
2. **Physical Line Reconciliation Audit**:
   - Every input line is audited via:
     $$\text{totalPhysicalLines} = \text{headerLines} + \text{cardLines} + \text{blankLines} + \text{ignoredLines} + \text{attentionLines}$$
   - The UI displays an explicit badge confirming exact reconciliation.
3. **Zero Content Loss**:
   - Markdown code fences (```` ```csv ````) and conversational prose are surfaced with exact line numbers and require confirmation before discarding.
   - Malformed rows (wrong column counts, unescaped quotes) route to the "Needs Attention" queue where users can fix them inline, import them as raw cards, or explicitly skip them.
4. **Main Thread Responsiveness via Web Worker**:
   - All parsing runs inside `src/lib/import/importWorker.ts` with transparent fallback for Node/test environments (`workerClient.ts`).
   - Large 5,000-row pastes under 4x CPU throttle parse without UI lockup or input lag.
5. **Mobile-First Touch & Viewport Standards**:
   - Validated at 390px and 320px viewports. Touch targets $\ge 44$px, font size 16px on mobile inputs (prevents iOS auto-zoom), zero horizontal scroll.
   - Global keyboard shortcuts are prevented from firing while typing in the paste textarea or when any modal is open (`[data-modal]`).

---

## 3. UI Component Controls

| Control / Section | Behavior & Specification |
| :--- | :--- |
| **Paste Textarea** | `data-testid="paste-textarea"`. Accepts multi-thousand line strings; listens to input and paste events. |
| **Paste from Clipboard** | One-tap button requesting `navigator.clipboard.readText()`. |
| **Drag & Drop** | Global drop zone overlay supporting `.csv`, `.tsv`, and `.txt` files up to 15 MB. |
| **Ignored Wrapper Content** | Collapsible amber panel listing line numbers and text of detected markdown fences and preamble. |
| **Needs Attention Panel** | Row-by-row editor for malformed rows. Provides "Fix inline", "Import as is", or "Skip". |
| **Delimiter Selector** | Displays tab (`\t`) or semicolon (`;`) choice only when single-column warning is detected. |
| **Round-Trip Badge** | Green badge when `verifyRoundTrip` succeeds; red badge showing difference if serialization differs. |
| **Duplicate Selector** | Handles duplicates within paste and against target deck: `Ask me` (default), `Skip`, `Keep both`, `Update answer`. |
| **Target Destination** | Toggle between creating a new set (with auto-suggested name from first card) or appending to an existing deck/folder. |
| **Virtualised Card Preview** | Windowed DOM rendering (`VirtualizedCardList`), rendering only $\approx 6-15$ cards at any scroll position for 5,000+ card pastes. |
| **Card Search & Inline Edit** | Real-time card filtering by front/back text with instant inline editing. |

---

## 4. Import History & 30-Day Undo Engine

Located in `src/lib/import/history.ts`:
- **Repository Boundary**: Operates strictly through `readSetting` and `writeSetting` under setting key `recall.import_history.v1`.
- **Stored Data**: Every import records `id`, `timestamp`, `rawText`, `sourceName`, `delimiter`, `deckId`, `deckName`, `cardCount`, `isNewDeck`, `addedCardIds`, and pre-import `previousDeckState`.
- **1-Click Undo**: Reverts created deck or deletes appended cards, restoring the exact pre-import state.
- **Reopen**: Restores raw text and parse options directly back into the paste tab.
- **Auto-Pruning**: Records older than 30 days are automatically pruned on retrieval.

---

## 5. Export Safety & Red Team Hardening

1. **Spreadsheet Formula Protection (`A6-1`)**:
   - Optional "Safe for spreadsheets" toggle in the deck export dropdown.
   - When enabled, fields beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'` to prevent DDE / CSV injection in Excel / Google Sheets.
   - Off by default so that default exports remain 100% byte-for-byte lossless.
2. **Windows Device Name Sanitization (`A1-1`)**:
   - `getDeckCsvFilename()` sanitizes deck titles into safe filenames.
   - Strips characters `< > : " / \ | ? * \0` and prevents collision with reserved Windows names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`).
3. **Risky Operation Snapshot**:
   - `getBackupManager().notifyBeforeRiskyOperation()` is automatically invoked immediately prior to committing any import or card deletion.

---

## 6. Verification & Test Coverage

| Test Suite | File | Focus |
| :--- | :--- | :--- |
| **Vitest Boundary Cases** | `tests/import/lossless-edge-cases.test.ts` | Whitespace preservation, curly quotes, pipe characters, malformed rows, line balance, multiline cells, markdown fences. |
| **History Engine Tests** | `src/lib/import/history.test.ts` | Record, retrieve, prune, 1-click undo for new decks and appended decks. |
| **Worker Parity Tests** | `src/lib/import/workerClient.test.ts` | Main thread fallback and worker client parity. |
| **Export Safety Tests** | `src/lib/backup/export.test.ts` | Windows device name guards and spreadsheet formula escaping. |
| **Playwright E2E Suite** | `scripts/verify-lossless-import-e2e.mjs` | Real browser verification: `accounting-sample.csv`, pipe entries, code fences, 1-click undo, and 5,000-row paste under 4x CPU throttle. |
| **Casual Mode & Perf** | `scripts/perf/compare.mjs`, `scripts/verify-casual-mode-browser.mjs` | Validates zero regression in casual mode wheel physics and input latency. |
