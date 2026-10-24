# Work Package E: Scheduler (FSRS + SM-2 Bridge) & Anki (.apkg) Import

## Status
- **Branch**: `subagent-Scheduler-and-Import-Engineer-self-f4bf7a06`
- **Item 21 (FSRS Scheduler + SM-2 Bridge + DeckSettingsModal UI)**: Completed & Verified (107 test files / 944 tests green)
- **Item 22 (Anki `.apkg` Import + HTML/Cloze Sanitizer + Scheduling Bridge + ImportModal & CreateDeckModal UI)**: In Progress

---

## Plan & Architecture

### Item 21: FSRS-Style Scheduling & Lossless SM-2 Bridge
1. **Core Engine (`src/lib/fsrs.ts`)**:
   - Implement FSRS v4.5/v5 memory model:
     - Stability $S > 0$ (days), Difficulty $D \in [1, 10]$.
     - Power-law forgetting curve: $R(t, S) = \left(1 + \frac{19}{81}\frac{t}{S}\right)^{-0.5}$.
     - Next interval for target retention $r \in [0.75, 0.97]$ (default `0.90`):
       $$I(r, S) = \frac{81}{19} \cdot S \cdot \left(r^{-2} - 1\right)$$
       (Notice at $r = 0.9$, $\frac{81}{19}(0.9^{-2} - 1) = \frac{81}{19}\left(\frac{100}{81} - 1\right) = 1.0$, so $I(0.9, S) = S$!)
     - Initial stability $S_0(G)$ and initial difficulty $D_0(G)$ for first rating $G \in \{1, 2, 3, 4\}$.
     - Difficulty update with mean reversion on subsequent reviews.
     - Recall stability update $S'_{\text{recall}}(D, S, R, G)$ for $G \in \{2, 3, 4\}$ and post-lapse stability $S'_{\text{forget}}(D, S, R)$ for $G = 1$.
   - **SM-2 <-> FSRS Bridge (`deriveFsrsStateFromSm2Card(card)`)**:
     - Replays `card.history` through FSRS if history entries exist.
     - If `card` has prior SM-2 progression (`interval > 0` or `reps > 0`) before history or without history, seeds initial $(S, D)$ from SM-2 `(interval, easeFactor, reps, lapses)`:
       - $S_0 = \max(0.5, \text{interval})$
       - $D_0 = \text{clamp}(1, 10, 11 - 3.5 \times (\text{easeFactor} - 1.3))$
     - Maps FSRS $(S, D)$ cleanly back onto `SRSCard` (`state`, `interval`, `dueDate`, `dueAt`, `reps`, `lapses`, `easeFactor`, `history`) without any breaking stored-schema change.
2. **Per-Deck Scheduler Settings (`src/lib/fsrs.ts` & `src/lib/sm2.ts` & `src/store/StoreContext.tsx`)**:
   - Stored via `readSetting` / `writeSetting`:
     - `recall.deck.scheduler.<deckId>`: `'sm2' | 'fsrs'` (default `'sm2'`)
     - `recall.deck.retention.<deckId>`: number in `[0.75, 0.97]` (default `0.90`)
   - Wire `scheduleForDeck` / `previewLabelsForDeck` (and optional `deckId` parameter on `previewLabels` / `schedule` in `sm2.ts`, `StoreContext.tsx`, `ReviewMode.tsx`, `GlobalReviewMode.tsx`).
3. **DeckSettingsModal UI (`src/components/DeckSettingsModal.tsx`)**:
   - Scheduler selector: `SM-2 (Classic)` (default) vs `FSRS (Modern Memory Model)`.
   - Desired Retention slider + presets (`85%`, `90%`, `95%`).
   - SM-2 bridge status note showing how many existing cards in the deck will be bridged automatically.

### Item 22: Anki `.apkg` Import
1. **Pure-TS ZIP + SQLite3 B-tree Reader & Anki Importer (`src/lib/import/apkg.ts`)**:
   - Pure-TS ZIP reader supporting Store (method 0) and Deflate (method 8, using `DecompressionStream('deflate-raw')` / Node `zlib.inflateRawSync` fallback).
   - Pure-TS SQLite3 binary format reader supporting B-tree table interior & leaf pages, overflow pages, varints, and record serial types for `col`, `notes`, `cards`, `revlog` tables in `collection.anki2` / `collection.anki21`.
   - Anki HTML & Cloze Sanitizer:
     - Converts `<br>`, `<div>`, `<p>` to newlines, strips HTML tags, decodes HTML entities.
     - Converts `{{c1::answer::hint}}` and `{{c1::answer}}` cloze deletions into clean question (`[...] (hint)` or `[...]`) and answer text.
     - Strips `[sound:...]` and `<img ...>` media references while counting and reporting skipped media items.
   - Scheduling Bridge (`includeScheduling` option, default `false`):
     - Maps Anki `cards` (`type`, `queue`, `ivl`, `factor`, `reps`, `lapses`, `due`) and `revlog` into `SRSCard` state.
2. **ImportModal & CreateDeckModal Integration**:
   - Wire `.apkg` upload and drag-and-drop into `ImportModal.tsx` and `CreateDeckModal.tsx`.
   - Provide "Include Anki scheduling data (intervals, ease & review state)" checkbox (default off).
   - Display skipped media count notice when media references were stripped.
