# Technical Architecture Specification

> **Session 1 Audit**: Comprehensive documentation of data models, persistence mechanisms, synchronization pipelines, CSV/RFC 4180 parsing edge cases, and mobile constraints.

---

## 1. Data Model Architecture

The data hierarchy follows a clean tree: `AppData` → `Folder` (Course) → `Deck` (Study Set) → `SRSCard` (Flashcard).

```mermaid
erDiagram
    AppData ||--o{ Folder : contains
    AppData ||--o{ Deck : contains
    Folder ||--o{ Deck : references
    Deck ||--o{ SRSCard : contains
    Deck ||--|| DeckSettings : configures
    Deck ||--|| DailyCounters : tracks
    SRSCard ||--o{ ReviewLogEntry : logs
```

### Core TypeScript Interfaces (`src/types.ts`)

#### 1. `SRSCard`
```typescript
export interface SRSCard {
  id: string;
  front: string;
  back: string;
  reps: number;             // Consecutive successful recalls (starts at 0)
  interval: number;         // Current interval in days (starts at 0)
  easeFactor: number;       // Starts at 2.5, floor at 1.3
  dueDate: string;          // ISO date string (YYYY-MM-DD)
  state: 'new' | 'learning' | 'review';
  starred?: boolean;
  hidden?: boolean;         // Soft delete / suspend

  // Intra-day & learning extensions
  step?: number;            // Current index into LEARNING_STEPS
  dueAt?: number;           // Millisecond timestamp for minute-level steps
  relearning?: boolean;     // Lapsed from review, undergoing relearn
  lapses?: number;          // Total lapse count
  tags?: string[];
  createdAt?: number;
  lastReviewed?: number;
  history?: ReviewLogEntry[];
}
```

#### 2. `ReviewLogEntry`
```typescript
export interface ReviewLogEntry {
  t: number;   // Timestamp (ms)
  r: Rating;   // Rating (1: Again, 2: Hard, 3: Good, 4: Easy)
  ivl: number; // Next interval in days
  ef: number;  // Ease factor post-review
  s: CardState;// State prior to review ('new' | 'learning' | 'review')
}
```

#### 3. `Deck`
```typescript
export interface Deck {
  id: string;
  name: string;
  title?: string;
  folderId?: string;       // Foreign key to Folder
  description?: string;
  source?: string;         // Origin file path or import signature
  createdAt: number;
  updatedAt: number;
  lastStudied?: string;
  cards: SRSCard[];
  settings: DeckSettings;  // { newPerDay: 20, reviewsPerDay: 200 }
  daily: DailyCounters;    // { date, newDone, reviewDone, newBonus, reviewBonus }
  matchScores: MatchScore[];
}
```

#### 4. `Folder` (Course)
```typescript
export interface Folder {
  id: string;
  name: string;            // e.g. "Financial Accounting"
  description?: string;
  color?: string;          // Accent palette key (indigo, amber, emerald, etc.)
  deckIds: string[];       // Array of associated Deck IDs
  createdAt: string;
}
```

---

## 2. Storage Layer & Eviction Risk Analysis

### Current Implementation
- **Primary Data Store**: Synchronous `localStorage` under key `recall.data.v1`.
- **Directory Handle Store**: IndexedDB database `recall_fs_sync`, object store `handles`, key `watched_directory`.
- **UI Preferences**: Separate `localStorage` keys:
  - `recall.theme.mode`: `'dark' | 'light'`
  - `recall.theme.preset`: `'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'monochrome'`
  - `recall.activeDeck`: UUID string or `null`
  - `recall.activeFolder`: UUID string or `null`
  - `recall.view`: `'home' | 'library' | 'global-srs'`
  - `recall.mode`: `'review' | 'flashcards' | 'match' | 'browse'`

### Eviction & Scalability Risks
1. **Quota Ceiling (5MB)**: Most modern mobile and desktop browsers enforce a strict 5MB quota on `localStorage`. A typical 5,000-card deck with accounting explanations, multi-line journal entries, and 60 review log history entries per card consumes approximately 8MB–12MB of JSON, triggering an unhandled `QuotaExceededError`.
2. **Main Thread Blocking**: `JSON.stringify(data)` and `JSON.parse(raw)` execute synchronously on every card review rating, causing UI freeze and frame drops on large databases.
3. **Browser Cache Eviction**: Browsers (especially iOS Safari) can evict `localStorage` when device storage is constrained, resulting in permanent student data loss.
4. **Lack of Automated Snapshots**: There is currently no automatic backup rotation before imports or migrations.

---

## 3. How the Sync Folder Works

The watched folder sync pipeline bridges external file systems and Recall's internal store:

```mermaid
flowchart TD
    A["User Selects Directory (showDirectoryPicker)"] --> B["Save Directory Handle to IndexedDB"]
    B --> C["Verify Permissions (queryPermission / requestPermission)"]
    C --> D["Recursive Scan (scanDirectoryFiles)"]
    D --> E["Filter for *.csv Files"]
    E --> F["Parse Path & Names (parseCourseAndDeckName)"]
    F --> G["Parse Flashcards (parseFlashcards)"]
    G --> H{"Deck Exists in Store?"}
    H -- Yes --> I["Smart Merge (mergeDeckCards) Preserves SM-2 Stats"]
    H -- No --> J["Create New Deck & Course Folder"]
    I --> K["Update localStorage & Last Sync Timestamp"]
    J --> K
```

### Detailed Sync Steps:
1. **Directory Selection & Persistence**: Uses `window.showDirectoryPicker({ mode: 'read' })` to obtain a `FileSystemDirectoryHandle`. The handle is stored in IndexedDB (`recall_fs_sync / handles / watched_directory`).
2. **Recursive Traversal**: `scanDirectoryFiles()` recursively iterates entries. Files ending in `.csv` are read via `file.text()`.
3. **Path Parsing (`parseCourseAndDeckName`)**:
   - Subfolder structure: `AC116/Topic 1 - Principles.csv` creates course folder `"AC116"` and deck `"Topic 1 - Principles"`.
   - File prefix: `AC116 - Financial Accounting.csv` splits on hyphen into course `"AC116"` and deck `"Financial Accounting"`.
4. **Card Merging (`mergeDeckCards`)**:
   - Matches incoming cards to existing cards by normalized front text (`front.trim().toLowerCase()`).
   - **Matched cards**: Updates `back` and `tags`, but strictly preserves existing SM-2 scheduling fields (`reps`, `interval`, `easeFactor`, `dueDate`, `step`, `history`, `lapses`).
   - **Unmatched cards**: Appended as new cards with initial ease factor (2.5).
   - **Missing cards**: Existing cards missing from the CSV are **not** deleted by default, protecting user data from accidental file truncations.

---

## 4. Current CSV / Text Ingestion Behaviour

This section details exactly how `parseCSV()`, `parseFlashcards()`, and `parsePastedText()` process varied text inputs:

| Text Pattern | Parser Handling & Mechanics | Output & Risk Assessment |
| :--- | :--- | :--- |
| **Commas (`,`)** | Used as the default delimiter unless tab/semicolon/pipe is detected. Within quoted fields (`"Dr Cash, £100"`), commas are treated as literal text. Outside quotes, commas split columns. | Safe if properly quoted. |
| **Quotes (`"`)** | Evaluated via standard RFC 4180 state machine. Opening quotes are recognized if at field start (`field.trim() === ''`). Escaped quotes (`""`) inside quotes collapse into a single double quote (`"`). Stray unescaped quotes inside unquoted fields are appended literally. | Safe for standard exports. |
| **Newlines (`\r\n`, `\n`, `\r`)** | Inside quotes: newlines accumulate into the field string, preserving multiline questions/answers. Outside quotes: triggers row termination. | **Content Risk**: `formatNumberedList()` intercepts numbered items and forcibly alters newlines and punctuation. |
| **Pipe Characters (`\|`)** | Included in candidate delimiter list: `CANDIDATES = ['\t', ',', ';', '\|']`. If an unquoted accounting entry has many pipes (`Dr X £100 \| Cr Y £100`), the delimiter detector can mistakenly choose `\|` instead of `,`. | **High Risk**: May split lines incorrectly if CSV delimiter is unquoted. |
| **£ Symbol (Pound Sterling)** | Standard UTF-8 character. Preserved intact by JavaScript string primitives. Not affected by BOM stripping. | Fully preserved. |
| **Curly Apostrophes (`‘` / `’`)** | Handled as standard Unicode text. Retained literally. | Fully preserved. |
| **Curly Quotes (`“` / `”`)** | **Not recognized** as RFC 4180 quotes. If Gemini outputs typographic curly quotes, the parser will not enter quoted mode; any commas inside them will cause unwanted column splits. | **Risk**: Unintended column split if AI outputs curly quotes. |
| **Blank Lines** | Rows where all cells contain only whitespace are stripped: `rows.filter(r => r.some(c => c.trim() !== ''))`. | Fully filtered without producing empty cards. |
| **Header Rows** | Tested via `isHeaderRow()`. If columns match known vocabulary (`front`, `back`, `question`, `answer`, `term`, `definition`), row 1 is discarded. | Safe detection; preserves genuine content on row 1 if words differ. |
| **Multiline Fields** | Fully supported by state machine: `inQuotes` flag stays active across line breaks until a closing quote is encountered. | Fully compliant with RFC 4180. |

---

## 5. Phone / Mobile Blockers (Viewports at 390px)

The following architectural and layout factors currently degrade or block mobile use:

1. **File System Access API (`showDirectoryPicker`)**:
   - **Blocker**: Desktop-only API. Unsupported in Safari iOS and mobile Chrome.
   - **Impact**: Watched folder sync is 100% inoperable on phones.
2. **Sub-44px Touch Targets**:
   - **Blocker**: Settings icon (`!h-7 !w-7` = 28px) and study mode icons (`!h-8 !w-8` = 32px) fall short of the WCAG 2.2 AA 44x44px minimum touch target size.
   - **Impact**: Frequent touch target misses and accidental navigation on mobile touchscreens.
3. **Table Editor Horizontal Overflow**:
   - **Blocker**: The Deck Editor table (`DeckEditorView.tsx`) renders fixed column widths (`w-80`, `w-96`) without touch-optimized row cards.
   - **Impact**: Severe horizontal scrolling and clipped action buttons on 390px viewports.
4. **Hover-Only Action Buttons**:
   - **Blocker**: Card star, edit, and deletion buttons rely on CSS `group-hover:opacity-100`.
   - **Impact**: On touch devices with no pointer hover, action icons are either permanently hidden or require double-tapping.
5. **Modal Fixed Viewport Sizing**:
   - **Blocker**: Modals using fixed margins (`max-h-[92vh]`) overflow on mobile devices when virtual soft keyboards open during editing.
   - **Impact**: Inputs slide underneath the on-screen keyboard, preventing user input.
6. **Double Tap to Edit Gesture**:
   - **Blocker**: Card editing in table rows requires a desktop double-click event (`onDoubleClick`).
   - **Impact**: Inoperable or unreliable on mobile touchscreens.
