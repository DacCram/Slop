# Feature Core Logic Specification

Pure functional modules located in `src/lib/features/` supporting accounting flashcard workflows, study planning, difficulty diagnostics, and habit tracking. No React, storage, or side-effects are used.

---

## 1. Module APIs

### 1.1 Accounting Journal Entry Parser (`src/lib/features/journal.ts`)

Parses debit/credit journal entry answers into structured line items with account names and optional figures, validating balance equations.

```ts
import { parseJournalEntry, type JournalEntry, type JournalLine } from '@/lib/features/journal';

function parseJournalEntry(text: string): JournalEntry | null;
```

#### Types:
```ts
interface JournalLine {
  type: 'debit' | 'credit';
  account: string;
  amount?: number;
}

interface JournalEntry {
  raw: string;                 // Unmodified original input string
  debits: JournalLine[];       // Ordered debit lines
  credits: JournalLine[];      // Ordered credit lines
  lines: JournalLine[];        // All lines (debits followed by credits)
  isBalanced: boolean | null;  // true if balanced, false if unbalanced, null if lines lack amounts
  totalDebit?: number;         // Sum of debits (if all lines have amounts)
  totalCredit?: number;        // Sum of credits (if all lines have amounts)
}
```

#### Guarantees & Edge Cases:
- **Conservative Guard**: Returns `null` unless the input starts with `Dr` or `Cr` and contains the `|` separator. Plain text (e.g. `"Debit"`, `"Sales invoice"`) or general prose containing `"Dr"` returns `null`.
- **Parenthetical Commas**: Commas inside parentheses (e.g. `Dr Sales (or Sales Returns) £100`) do not split lines.
- **Numbers & Zero**: Handles `£1,000.50`, `£1,200`, and legitimate `£0` values without treating `0` as falsy.
- **Floating Point Math**: Uses `< 0.005` epsilon comparisons for exact balancing.
- **Immutability**: The original string is strictly preserved in `entry.raw`.

#### UI Wiring Guide:
- **Target**: `src/components/FormattedCardText.tsx` or `src/components/StudyCanvas.tsx`.
- **How to Wire**:
  ```tsx
  import { parseJournalEntry } from '@/lib/features/journal';

  export function AnswerRenderer({ text }: { text: string }) {
    const journal = parseJournalEntry(text);
    if (!journal) {
      return <p className="prose-body">{text}</p>;
    }

    return (
      <div className="journal-table font-figure">
        {journal.debits.map((d, i) => (
          <div key={`dr-${i}`} className="journal-row debit">
            <span className="dr-tag">Dr</span>
            <span className="account">{d.account}</span>
            <span className="amount">{d.amount !== undefined ? `£${d.amount.toLocaleString()}` : ''}</span>
          </div>
        ))}
        {journal.credits.map((c, i) => (
          <div key={`cr-${i}`} className="journal-row credit pl-6">
            <span className="cr-tag">Cr</span>
            <span className="account">{c.account}</span>
            <span className="amount">{c.amount !== undefined ? `£${c.amount.toLocaleString()}` : ''}</span>
          </div>
        ))}
        {journal.isBalanced !== null && (
          <div className={journal.isBalanced ? "text-state-review" : "text-accent"}>
            {journal.isBalanced ? "Balanced entry" : `Unbalanced: Dr £${journal.totalDebit} != Cr £${journal.totalCredit}`}
          </div>
        )}
      </div>
    );
  }
  ```

---

### 1.2 Exam Readiness & Pacing Planner (`src/lib/features/exam.ts`)

Computes required new card pace, projected finish dates, and mastery retention readiness against target exam dates.

```ts
import { calculateExamPlan, type ExamPlanParams, type ExamPlanResult } from '@/lib/features/exam';

function calculateExamPlan(params: ExamPlanParams): ExamPlanResult;
```

#### Types:
```ts
interface ExamPlanParams {
  today: string;                        // SRS day (YYYY-MM-DD)
  examDate: string;                     // Target exam date (YYYY-MM-DD)
  totalCards: number;                   // Total cards in deck/folder
  cardsNotIntroduced: number;           // Unintroduced new cards
  currentNewPerDayCap: number;          // Active new/day cap
  cardProgress?: Pick<SRSCard, 'reps' | 'interval'>[];
  reasonableCapThreshold?: number;     // Flag pace above this (default: 100)
}

interface ExamPlanResult {
  daysUntilExam: number;
  requiredNewPerDay: number;
  projectedFinishDate: string | null;   // null if current cap <= 0
  readinessPercentage: number;          // Share of cards with reps >= 2 and interval >= 7
  warnings: ExamWarning[];
  warningCodes: ('EXAM_IN_PAST' | 'EXAM_TODAY' | 'IMPOSSIBLE_CAP' | 'NOTHING_LEFT')[];
}
```

#### Guarantees & Edge Cases:
- **Readiness Definition**: Strictly defined as `(cards with reps >= 2 and interval >= 7) / totalCards * 100`.
- **Calendar & DST Safety**: Uses `diffDays` and `addDays` from `src/lib/date.ts` to prevent hour/day drift across DST changes.
- **Zero Horizon**: Correctly reports `EXAM_TODAY` when `today === examDate`.
- **Zero Cap**: Returns `projectedFinishDate: null` without dividing by zero.

#### UI Wiring Guide:
- **Target**: `src/components/FolderModal.tsx` or Course Overview dashboard.
- **How to Wire**:
  ```tsx
  import { calculateExamPlan } from '@/lib/features/exam';
  import { srsToday } from '@/lib/date';

  const plan = calculateExamPlan({
    today: srsToday(),
    examDate: folder.settings.examDate ?? '2026-11-15',
    totalCards: folderCounts.total,
    cardsNotIntroduced: folderCounts.newTotal,
    currentNewPerDayCap: folder.settings.newPerDay ?? 20,
    cardProgress: folderCards,
  });
  ```

---

### 1.3 Weak Spots & Hardest Cards Ranking (`src/lib/features/weak.ts`)

Identifies persistent memory leeches and generates deterministic difficulty leaderboards.

```ts
import { isLeech, rankHardestCards, getHardestCards } from '@/lib/features/weak';

function isLeech(card: Pick<SRSCard, 'lapses'>, threshold?: number): boolean;
function rankHardestCards(cards: SRSCard[], limit?: number): SRSCard[];
```

#### Guarantees & Edge Cases:
- **Default Leech Threshold**: `threshold = 4` lapses. Supports legitimate threshold of 0.
- **Multi-tier Ordering**:
  1. `lapses` (descending)
  2. `easeFactor` (ascending: lower ease = harder)
  3. `mostRecentFailure` (descending: newer rating `1` in `history` = fresher problem)
  4. Original array index (guaranteed stable tie-break)
- **Failure Scan**: Inspects entire history array for maximum timestamp where `entry.r === 1` (does not simply inspect the final history entry).

#### UI Wiring Guide:
- **Target**: Deck Study Canvas, Library "Leeches" filter, or Home review suggestions.
- **How to Wire**:
  ```tsx
  import { isLeech, rankHardestCards } from '@/lib/features/weak';

  const leeches = deck.cards.filter((c) => isLeech(c));
  const top10Hardest = rankHardestCards(deck.cards, 10);
  ```

---

### 1.4 Study History & Heatmap Aggregations (`src/lib/features/history.ts`)

Generates daily review activity for heatmap grids and weekly retention trends.

```ts
import { getReviewsPerDay, getWeeklyRetentionSeries } from '@/lib/features/history';

function getReviewsPerDay(
  entriesOrCards: ReviewLogEntry[] | SRSCard[],
  weeks: number,
  now?: number,
  cutoffHour?: number
): DailyReviewCount[];

function getWeeklyRetentionSeries(
  entriesOrCards: ReviewLogEntry[] | SRSCard[],
  weeks: number,
  now?: number,
  cutoffHour?: number
): WeeklyRetentionItem[];
```

#### Guarantees & Edge Cases:
- **Late-Night Rollover**: Reviews at 1:00 AM (before the 4:00 AM cutoff) belong to the *previous* study day via `srsToday(entry.t, cutoffHour)`.
- **Retention Definition**: `(reviews with r === 3 or r === 4) / totalReviews * 100`. Rating `2` ("Hard") is correctly classified as non-retention.
- **Empty Weeks**: Weeks with 0 reviews yield `retentionPercentage: null`. Weeks where all reviews were failures yield legitimate `retentionPercentage: 0`.
- **Dual Input Format**: Accepts either raw `ReviewLogEntry[]` or full `SRSCard[]` collections.

#### UI Wiring Guide:
- **Target**: Stats View / Activity Heatmap component.
- **How to Wire**:
  ```tsx
  import { getReviewsPerDay, getWeeklyRetentionSeries } from '@/lib/features/history';

  const dailyHistory = getReviewsPerDay(allDecksCards, 12); // Last 12 weeks (84 days)
  const retentionTrends = getWeeklyRetentionSeries(allDecksCards, 8); // Last 8 weeks
  ```
