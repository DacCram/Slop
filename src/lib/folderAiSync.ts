/**
 * src/lib/folderAiSync.ts
 *
 * Export an entire Course Folder to a single AI-assistant-friendly CSV
 * (card_id,deck,front,back,tags) and re-import the AI's additions, edits,
 * and removals while preserving 100% of FSRS/SM-2 progress for already
 * learned, learning, and due cards.
 */

import Papa from 'papaparse';
import type { Deck, SRSCard } from '../types';
import { createCard } from './storage';
import { normalizeKey } from './sync';

export interface FolderAiCsvRow {
  cardId: string;
  deckName: string;
  front: string;
  back: string;
  tags: string[];
  /** Explicit hidden state when the CSV includes a `hidden` column; undefined if column was omitted. */
  hidden?: boolean;
  rowNumber: number;
}

export interface FolderAiEditedItem {
  existing: SRSCard;
  oldDeckId: string;
  oldDeckName: string;
  targetDeckName: string;
  newFront: string;
  newBack: string;
  newTags: string[];
  newHidden?: boolean;
}

export interface FolderAiAddedItem {
  targetDeckName: string;
  front: string;
  back: string;
  tags: string[];
  hidden?: boolean;
  isNewDeck: boolean;
}

export interface FolderAiRemovedItem {
  card: SRSCard;
  deckId: string;
  deckName: string;
  hasProgress: boolean;
}

export interface FolderAiSyncPlan {
  unchanged: { card: SRSCard; deckId: string; deckName: string }[];
  edited: FolderAiEditedItem[];
  added: FolderAiAddedItem[];
  removed: FolderAiRemovedItem[];
  protectedFromRemoval: FolderAiRemovedItem[];
  newDeckNames: string[];
  removeMissing: boolean;
  protectLearnedFromRemoval: boolean;
}

export interface FolderAiExportResult {
  filename: string;
  csv: string;
  cardCount: number;
  deckCount: number;
  learnedCount: number;
  hiddenCount: number;
}

function escapeCsvCell(value: string | undefined | null): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function getFolderCsvFilename(folderName: string): string {
  const trimmed = (folderName || '').trim();
  const sanitized = trimmed
    .replace(/[/\\:*?"<>|]+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.csv$/i, '');

  if (!sanitized || /^\.+$/.test(sanitized)) {
    return 'folder-ai-export.csv';
  }
  return `${sanitized}-ai-export.csv`;
}

/**
 * Returns true if a card has any spaced-repetition progress (learned, learning,
 * reviewed, or has FSRS/SM-2 history). Used to protect learned/due cards.
 */
export function hasCardProgress(card: SRSCard): boolean {
  if (card.state && card.state !== 'new') return true;
  if ((card.reps ?? 0) > 0) return true;
  if ((card.interval ?? 0) > 0) return true;
  if ((card.lapses ?? 0) > 0) return true;
  if ((card.fsrs?.reps ?? 0) > 0) return true;
  if ((card.fsrs?.stability ?? 0) > 0) return true;
  if ((card.history?.length ?? 0) > 0) return true;
  return false;
}

/**
 * Exports all decks in a folder (including hidden cards, marked as "hidden")
 * to a single RFC-4180 CSV with columns:
 *   card_id,deck,front,back,tags,hidden
 */
export function exportFolderToAiCsv(folderName: string, decks: Deck[]): FolderAiExportResult {
  const lines: string[] = ['card_id,deck,front,back,tags,hidden'];
  let cardCount = 0;
  let learnedCount = 0;
  let hiddenCount = 0;

  for (const deck of decks) {
    for (const card of deck.cards) {
      cardCount++;
      if (hasCardProgress(card)) learnedCount++;
      if (card.hidden) hiddenCount++;
      const tagsStr = (card.tags ?? []).filter(Boolean).join(' ');
      lines.push(
        [
          escapeCsvCell(card.id),
          escapeCsvCell(deck.name),
          escapeCsvCell(card.front),
          escapeCsvCell(card.back),
          escapeCsvCell(tagsStr),
          card.hidden ? 'hidden' : '',
        ].join(','),
      );
    }
  }

  return {
    filename: getFolderCsvFilename(folderName),
    csv: lines.join('\n') + '\n',
    cardCount,
    deckCount: decks.length,
    learnedCount,
    hiddenCount,
  };
}

/**
 * Generates a ready-to-paste prompt for ChatGPT, Claude, or Gemini that
 * instructs the AI how to preserve card_id so SRS progress is never lost.
 */
export function buildAiAssistantPrompt(folderName: string, decks: Deck[]): string {
  const deckNames = decks.map((d) => d.name).join(', ');
  return [
    `Review the flashcards from my "${folderName}" folder (${decks.length} sets: ${deckNames || 'None'}).`,
    `Please suggest and apply improvements: add missing key concepts, fix inaccuracies or unclear wording, and remove redundant/low-value cards.`,
    ``,
    `IMPORTANT CSV RULES (so my spaced-repetition progress is preserved when I import this back):`,
    `1. Return the final result as valid CSV with the exact header: card_id,deck,front,back,tags,hidden`,
    `2. KEEP card_id UNCHANGED for any existing card you keep or edit (even if you rewrite its front or back).`,
    `3. LEAVE card_id BLANK for brand-new cards you add.`,
    `4. DELETE the row for any card you want removed.`,
    `5. Keep "deck" matching an existing deck name (or use a new deck name to create a new set in this folder).`,
    `6. Cards marked "hidden" in the hidden column are currently hidden from study (keep "hidden" to leave them hidden, or clear it to unhide).`,
    `7. Quote any fields containing commas, quotes, or newlines per RFC-4180.`,
  ].join('\n');
}

/**
 * Strips optional markdown code fences (```csv ... ```) if the user pasted
 * directly from an AI assistant chat response.
 */
export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = (raw ?? '').trim();
  const fenceMatch = trimmed.match(/```(?:csv|tsv|txt|text)?\s*\r?\n([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function parseTagsField(raw: string | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  );
}

/**
 * Parses AI-returned CSV text into FolderAiCsvRow entries.
 * Supports both full `card_id,deck,front,back,tags` CSVs and simplified
 * `deck,front,back` or `front,back` CSVs.
 */
export function parseFolderAiCsv(
  rawText: string,
  defaultDeckName: string,
): { rows: FolderAiCsvRow[]; warnings: string[] } {
  const cleaned = stripMarkdownCodeFences(rawText).replace(/^\uFEFF/, '');
  if (!cleaned) {
    return { rows: [], warnings: [] };
  }

  const warnings: string[] = [];
  const parsed = Papa.parse<Record<string, string>>(cleaned, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'),
  });

  const headers = parsed.meta.fields ?? [];
  const findCol = (candidates: string[]): string | undefined =>
    candidates.find((c) => headers.includes(c));

  const idCol = findCol(['card_id', 'cardid', 'id']);
  const deckCol = findCol(['deck', 'deck_name', 'set', 'set_name', 'topic']);
  const frontCol = findCol(['front', 'question', 'term', 'prompt', 'q']);
  const backCol = findCol(['back', 'answer', 'definition', 'a']);
  const tagsCol = findCol(['tags', 'tag', 'labels']);
  const hiddenCol = findCol(['hidden', 'is_hidden', 'visibility']);

  if (!frontCol || !backCol) {
    warnings.push(
      'Could not find "front"/"question" and "back"/"answer" header columns. Make sure the CSV starts with: card_id,deck,front,back,tags,hidden',
    );
    return { rows: [], warnings };
  }

  const rows: FolderAiCsvRow[] = [];
  parsed.data.forEach((record, idx) => {
    const front = (record[frontCol] ?? '').trim();
    const back = (record[backCol] ?? '').trim();
    const cardId = idCol ? (record[idCol] ?? '').trim() : '';
    const deckName = (deckCol ? (record[deckCol] ?? '').trim() : '') || defaultDeckName;
    const tags = tagsCol ? parseTagsField(record[tagsCol]) : [];
    let hidden: boolean | undefined;
    if (hiddenCol) {
      const rawHidden = (record[hiddenCol] ?? '').trim().toLowerCase();
      hidden = rawHidden === 'hidden' || rawHidden === 'true' || rawHidden === '1' || rawHidden === 'yes';
    }

    if (!front && !back) return;
    if (!front || !back) {
      warnings.push(`Row ${idx + 2} skipped: missing ${!front ? 'front/question' : 'back/answer'}.`);
      return;
    }

    rows.push({
      cardId,
      deckName,
      front,
      back,
      tags,
      hidden,
      rowNumber: idx + 2,
    });
  });

  return { rows, warnings };
}

/**
 * Computes a lossless sync plan for an entire folder:
 * - Matches by `card_id` first (so even full front+back rewrites keep 100% of FSRS/SM-2 progress).
 * - Falls back to normalized `(deck, front)` and then normalized `front` if `card_id` was omitted.
 * - Optionally removes cards omitted from the CSV while protecting already-learned/due cards by default.
 */
export function computeFolderAiSyncPlan(
  folderDecks: Deck[],
  incomingRows: FolderAiCsvRow[],
  options?: {
    removeMissing?: boolean;
    protectLearnedFromRemoval?: boolean;
  },
): FolderAiSyncPlan {
  const removeMissing = options?.removeMissing ?? false;
  const protectLearnedFromRemoval = options?.protectLearnedFromRemoval ?? true;

  const existingDeckByNormName = new Map<string, Deck>();
  const cardById = new Map<string, { card: SRSCard; deck: Deck }>();
  const cardByDeckFront = new Map<string, { card: SRSCard; deck: Deck }>();
  const cardByFront = new Map<string, { card: SRSCard; deck: Deck }[]>();

  for (const deck of folderDecks) {
    const normDeck = normalizeKey(deck.name);
    if (!existingDeckByNormName.has(normDeck)) {
      existingDeckByNormName.set(normDeck, deck);
    }
    for (const card of deck.cards) {
      cardById.set(card.id, { card, deck });
      const dfKey = `${normDeck}::${normalizeKey(card.front)}`;
      if (!cardByDeckFront.has(dfKey)) {
        cardByDeckFront.set(dfKey, { card, deck });
      }
      const fKey = normalizeKey(card.front);
      const list = cardByFront.get(fKey) ?? [];
      list.push({ card, deck });
      cardByFront.set(fKey, list);
    }
  }

  const matchedIds = new Set<string>();
  const unchanged: { card: SRSCard; deckId: string; deckName: string }[] = [];
  const edited: FolderAiEditedItem[] = [];
  const added: FolderAiAddedItem[] = [];
  const newDeckNameSet = new Set<string>();

  for (const row of incomingRows) {
    const normTargetDeck = normalizeKey(row.deckName);
    const resolvedTargetDeck = existingDeckByNormName.get(normTargetDeck);
    const canonicalTargetDeckName = resolvedTargetDeck ? resolvedTargetDeck.name : row.deckName.trim();

    let match: { card: SRSCard; deck: Deck } | undefined;

    // 1. Primary match: exact card_id
    if (row.cardId && cardById.has(row.cardId) && !matchedIds.has(row.cardId)) {
      match = cardById.get(row.cardId);
    }

    // 2. Fallback match: normalized (deck, front)
    if (!match) {
      const dfKey = `${normTargetDeck}::${normalizeKey(row.front)}`;
      const candidate = cardByDeckFront.get(dfKey);
      if (candidate && !matchedIds.has(candidate.card.id)) {
        match = candidate;
      }
    }

    // 3. Fallback match: unambiguous normalized front across the folder
    if (!match) {
      const candidates = (cardByFront.get(normalizeKey(row.front)) ?? []).filter(
        (c) => !matchedIds.has(c.card.id),
      );
      if (candidates.length === 1) {
        match = candidates[0];
      }
    }

    if (match) {
      matchedIds.add(match.card.id);
      const frontChanged = match.card.front.trim() !== row.front.trim();
      const backChanged = match.card.back.trim() !== row.back.trim();
      const existingTags = match.card.tags ?? [];
      const nextTags = row.tags.length > 0 ? row.tags : existingTags;
      const tagsChanged =
        row.tags.length > 0 &&
        JSON.stringify([...row.tags].sort()) !== JSON.stringify([...existingTags].sort());
      const deckChanged = normalizeKey(match.deck.name) !== normTargetDeck;
      const hiddenChanged =
        row.hidden !== undefined && Boolean(match.card.hidden) !== row.hidden;

      if (deckChanged && !resolvedTargetDeck) {
        newDeckNameSet.add(canonicalTargetDeckName);
      }

      if (frontChanged || backChanged || tagsChanged || deckChanged || hiddenChanged) {
        edited.push({
          existing: match.card,
          oldDeckId: match.deck.id,
          oldDeckName: match.deck.name,
          targetDeckName: canonicalTargetDeckName,
          newFront: row.front,
          newBack: row.back,
          newTags: nextTags,
          newHidden: row.hidden !== undefined ? row.hidden : match.card.hidden,
        });
      } else {
        unchanged.push({
          card: match.card,
          deckId: match.deck.id,
          deckName: match.deck.name,
        });
      }
    } else {
      const isNewDeck = !resolvedTargetDeck;
      if (isNewDeck) {
        newDeckNameSet.add(canonicalTargetDeckName);
      }
      added.push({
        targetDeckName: canonicalTargetDeckName,
        front: row.front,
        back: row.back,
        tags: row.tags,
        hidden: row.hidden,
        isNewDeck,
      });
    }
  }

  const removed: FolderAiRemovedItem[] = [];
  const protectedFromRemoval: FolderAiRemovedItem[] = [];

  if (removeMissing) {
    for (const deck of folderDecks) {
      for (const card of deck.cards) {
        if (!matchedIds.has(card.id)) {
          const learned = hasCardProgress(card);
          const item: FolderAiRemovedItem = {
            card,
            deckId: deck.id,
            deckName: deck.name,
            hasProgress: learned,
          };
          if (protectLearnedFromRemoval && learned) {
            protectedFromRemoval.push(item);
          } else {
            removed.push(item);
          }
        }
      }
    }
  }

  return {
    unchanged,
    edited,
    added,
    removed,
    protectedFromRemoval,
    newDeckNames: Array.from(newDeckNameSet),
    removeMissing,
    protectLearnedFromRemoval,
  };
}

/**
 * Applies a FolderAiSyncPlan to produce updated card arrays for existing decks
 * and newly created decks, preserving 100% of SRS progress on all existing cards.
 */
export function applyFolderAiSyncPlan(
  folderDecks: Deck[],
  plan: FolderAiSyncPlan,
): {
  updatedDecks: Map<string, SRSCard[]>;
  newDecks: Array<{ name: string; cards: SRSCard[] }>;
  summary: {
    added: number;
    edited: number;
    unchanged: number;
    removed: number;
    protectedCount: number;
    newDecksCount: number;
  };
} {
  const removedIdSet = new Set(plan.removed.map((r) => r.card.id));
  const editedById = new Map<string, FolderAiEditedItem>();
  for (const item of plan.edited) {
    editedById.set(item.existing.id, item);
  }

  const deckByNormName = new Map<string, Deck>();
  const nextCardsByDeckId = new Map<string, SRSCard[]>();
  const movedInByNewDeckName = new Map<string, SRSCard[]>();

  for (const deck of folderDecks) {
    deckByNormName.set(normalizeKey(deck.name), deck);
    nextCardsByDeckId.set(deck.id, []);
  }

  // 1. Preserve existing cards in original order (applying content edits while keeping all SRS fields)
  for (const deck of folderDecks) {
    for (const card of deck.cards) {
      if (removedIdSet.has(card.id)) continue;

      const edit = editedById.get(card.id);
      if (!edit) {
        nextCardsByDeckId.get(deck.id)!.push(card);
        continue;
      }

      // Preserve ALL SRS scheduling metadata (reps, interval, easeFactor, dueDate, state, fsrs, sm2, history, lapses)
      const updatedCard: SRSCard = {
        ...card,
        front: edit.newFront,
        back: edit.newBack,
        tags: edit.newTags.length > 0 ? edit.newTags : card.tags,
        ...(edit.newHidden !== undefined ? { hidden: edit.newHidden } : {}),
      };

      const targetDeck = deckByNormName.get(normalizeKey(edit.targetDeckName));
      if (targetDeck) {
        nextCardsByDeckId.get(targetDeck.id)!.push(updatedCard);
      } else {
        const list = movedInByNewDeckName.get(edit.targetDeckName) ?? [];
        list.push(updatedCard);
        movedInByNewDeckName.set(edit.targetDeckName, list);
      }
    }
  }

  // 2. Append brand-new cards into existing or new decks
  const addedByNewDeckName = new Map<string, SRSCard[]>();
  for (const item of plan.added) {
    const newCard = createCard(item.front, item.back, item.tags);
    if (item.hidden) {
      newCard.hidden = true;
    }
    const targetDeck = deckByNormName.get(normalizeKey(item.targetDeckName));
    if (targetDeck) {
      nextCardsByDeckId.get(targetDeck.id)!.push(newCard);
    } else {
      const list = addedByNewDeckName.get(item.targetDeckName) ?? [];
      list.push(newCard);
      addedByNewDeckName.set(item.targetDeckName, list);
    }
  }

  // 3. Collect newly introduced decks
  const newDeckNameSet = new Set<string>([
    ...movedInByNewDeckName.keys(),
    ...addedByNewDeckName.keys(),
  ]);
  const newDecks: Array<{ name: string; cards: SRSCard[] }> = [];
  for (const name of newDeckNameSet) {
    const cards = [
      ...(movedInByNewDeckName.get(name) ?? []),
      ...(addedByNewDeckName.get(name) ?? []),
    ];
    if (cards.length > 0) {
      newDecks.push({ name, cards });
    }
  }

  return {
    updatedDecks: nextCardsByDeckId,
    newDecks,
    summary: {
      added: plan.added.length,
      edited: plan.edited.length,
      unchanged: plan.unchanged.length,
      removed: plan.removed.length,
      protectedCount: plan.protectedFromRemoval.length,
      newDecksCount: newDecks.length,
    },
  };
}
