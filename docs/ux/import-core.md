# Import Core Engine Specification

`src/lib/import/` provides the parsing and verification engine for flashcard CSV/TSV input. It is pure TypeScript logic: zero imports from React, UI, DOM, or storage. It is fully deterministic, worker-safe, and tested with Vitest.

---

## 1. Guarantees & Non-Negotiables

1. **Byte-for-Byte Fidelity**:
   - Only wrapping quotes are stripped; doubled quotes `""` are unescaped to `"`.
   - Never trims inner or outer whitespace inside fields.
   - Never normalizes case, curly quotes (`“”‘’`), symbols (`£`, `€`, `¥`, `±`, `÷`), LaTeX math (`$\%$, $\frac{}{}$`), or emoji (`💡`, `📚`, `✅`).
   - Text containing pipe characters (`|`, e.g. journal entries `Dr X £100 | Cr Y £100`) is never split or misidentified as a delimiter.

2. **Full Physical Line Reconciliation**:
   - Every physical line in the input is accounted for exactly once:
     $$\text{totalPhysicalLines} = \text{headerLines} + \text{cardLines} + \text{blankLines} + \text{ignoredLines} + \text{attentionLines}$$
   - Line numbers are mutually disjoint and cover $1 \dots N$ without gaps or overlaps (`reconciliation.isBalanced === true`).
   - For multi-line quoted fields, all spanned physical lines are tracked in `cardLines` and `[lineStart, lineEnd]`.

3. **Zero Content Loss**:
   - Malformed rows (wrong field count, unbalanced or unescaped quotes) are **never dropped**.
   - Placed in `needsAttention` with exact line number, raw string, reason, and best-effort `suggested` parse.

4. **Code Fences & Prose Transparency**:
   - Detects and strips markdown code fences (```` ```csv ````, ```` ``` ````) and surrounding prose.
   - Reports every ignored line with `lineNumber`, `text`, and `reason: 'fence' | 'prose'`. Never silently discards wrapper text.

5. **Header Flexibility**:
   - Headers are optional. If absent, the first row is parsed directly as a card.
   - Recognizes `Question/Answer`, `Front/Back`, `Term/Definition` (case-insensitive).
   - Extra columns (`Tags`, `Hint`, `Notes`) map automatically to card fields.

6. **Delimiter Diagnostics**:
   - Default delimiter is `,`. Tab-separated (`\t`) input is fully supported.
   - Warns with `delimiterWarning` (`singleColumnSuspected: true`, `suggestedDelimiter: '\t' | ';'`) if a comma parse yields single-column data containing tabs or semicolons.

7. **Lossless Round-Trip Serialization**:
   - `exportToCsv` serializes cards back to RFC 4180 / Gemini paste format.
   - `verifyRoundTrip` compares exported output with original normalized input and yields an exact diff if differences exist.

8. **Performance & Worker Ready**:
   - Parses and reconciles 5,000 cards in < 50ms (< 100ms budget).
   - Independent of `window`, `document`, and browser DOM APIs.

---

## 2. API Reference

```typescript
import {
  parseImport,
  exportToCsv,
  verifyRoundTrip,
  detectDuplicates,
  type ImportResult,
  type ImportOptions,
  type ParsedCard,
  type NeedsAttentionRow,
  type LineReconciliation,
  type DuplicateMatch,
  type DelimiterWarning,
} from './src/lib/import';
```

### `parseImport(rawInput: string, options?: ImportOptions): ImportResult`
Parses raw CSV/TSV text, strips code fences/prose, extracts cards, reconciles lines, and flags duplicates/delimiter issues.

- **Options**:
  - `delimiter?: string` — Defaults to `','`.
  - `existingQuestions?: string[]` — Existing deck question list for duplicate checking.
  - `allowSingleColumn?: boolean` — Set to allow single column cards without warning.

- **Result**:
  - `cards: ParsedCard[]` — Valid cards with `lineStart`, `lineEnd`, and raw source.
  - `needsAttention: NeedsAttentionRow[]` — Malformed rows with suggested fixes.
  - `ignored: IgnoredLine[]` — Code fences and prose lines.
  - `reconciliation: LineReconciliation` — Full physical line audit and balance boolean.
  - `duplicates: DuplicateMatch[]` — In-paste and existing duplicate warnings.
  - `delimiterWarning?: DelimiterWarning` — Suggested delimiter if single-column parse suspected.
  - `delimiter: string` — Delimiter used.
  - `hasHeader: boolean` — Whether a recognized header was detected.
  - `headerColumns?: string[]` — Header columns if detected.

### `exportToCsv(cards, options?): string`
Serializes cards into Gemini / RFC 4180 CSV format (`Question,Answer` or `Question,Answer,Tags,Hint,Notes`).

### `verifyRoundTrip(rawInput, result): RoundTripResult`
Compares input with re-serialized CSV after line-ending normalization (`isLossless: boolean`, `diff?: string`).

### `detectDuplicates(cards, existingQuestions?): DuplicateMatch[]`
Flags `exact_in_paste`, `exact_existing`, and soft `near_in_paste` / `near_existing` (whitespace and case-insensitive).

---

## 3. Wiring Guide (For UI & Storage Sessions)

```typescript
// In ImportModal.tsx or Web Worker
import { parseImport, type ImportResult } from '../lib/import';

function handlePasteImport(pastedText: string, currentDeckQuestions: string[]) {
  const result: ImportResult = parseImport(pastedText, {
    delimiter: selectedDelimiter, // optional, defaults to ','
    existingQuestions: currentDeckQuestions,
  });

  if (result.delimiterWarning?.singleColumnSuspected) {
    // Show prompt: "Looks like tab-separated data. Switch to Tab delimiter?"
  }

  // 1. Valid cards ready for staging/review:
  const stageCards = result.cards.map((c) => ({
    front: c.question,
    back: c.answer,
    tags: c.tags,
    hint: c.hint,
    notes: c.notes,
  }));

  // 2. Reconciliation badge:
  const isHealthy = result.reconciliation.isBalanced;

  // 3. User attention review:
  const needsAttentionList = result.needsAttention; // display suggested edits

  // 4. Duplicate alerts:
  const dupAlerts = result.duplicates;
}
```
