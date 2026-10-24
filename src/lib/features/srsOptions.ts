/**
 * src/lib/features/srsOptions.ts
 * Pure functions for SRS-only study options:
 * 1. Reverse mode (Answer -> Question)
 * 2. Type-in answer verification and comparison
 *
 * Excluded from Casual Mode (FlashcardMode.tsx).
 */

import type { SRSCard } from '../../types';
import { isClozeText, extractClozeDeletions } from '../cloze';
import { readSetting, writeSetting } from '../repo';

export function isSrsReverseEnabled(): boolean {
  return readSetting('recall.srs.reverse') === 'true';
}

export function setSrsReverseEnabled(enabled: boolean): void {
  writeSetting('recall.srs.reverse', enabled ? 'true' : 'false');
}

export function isSrsTypeInEnabled(): boolean {
  return readSetting('recall.srs.type_in') === 'true';
}

export function setSrsTypeInEnabled(enabled: boolean): void {
  writeSetting('recall.srs.type_in', enabled ? 'true' : 'false');
}

export interface CardFaceContent {
  prompt: string;
  answer: string;
  promptLabel: string;
  answerLabel: string;
}

export interface AnswerComparison {
  typed: string;
  expected: string;
  isExactMatch: boolean;
  isCloseMatch: boolean;
  similarityScore: number; // 0 to 1
}

/**
 * Returns prompt and answer according to reverse mode flag.
 * Stored card is never modified.
 */
export function getCardFaceContent(
  card: Pick<SRSCard, 'front' | 'back'>,
  isReverse: boolean
): CardFaceContent {
  if (isReverse) {
    return {
      prompt: card.back,
      answer: card.front,
      promptLabel: 'Answer (Reverse)',
      answerLabel: 'Question',
    };
  }

  return {
    prompt: card.front,
    answer: card.back,
    promptLabel: 'Question',
    answerLabel: 'Answer',
  };
}

/**
 * Normalizes an answer string for fair comparison:
 * - Collapses whitespace
 * - Trims ends
 * - Lowercases
 * - Removes trailing periods/commas that don't belong to numbers
 */
export function normalizeAnswer(text: string): string {
  if (!text) return '';
  let str = text.trim().toLowerCase().replace(/\s+/g, ' ');
  // Remove trailing period or comma if not immediately preceded by digits without spaces (e.g. "asset." -> "asset")
  str = str.replace(/(?<!\d)[.,;!?]+$/, '');
  return str.trim();
}

/**
 * Calculates Levenshtein edit distance between two strings.
 */
function levenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix = Array.from({ length: bn + 1 }, (_, i) => [i]);
  for (let j = 0; j <= an; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= bn; i++) {
    for (let j = 1; j <= an; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }

  return matrix[bn][an];
}

/**
 * Compares typed answer against expected answer and yields similarity score.
 */
export function compareAnswer(typed: string, expected: string): AnswerComparison {
  if (isClozeText(expected)) {
    const deletions = extractClozeDeletions(expected);
    for (const d of deletions) {
      const res = compareAnswer(typed, d.answer);
      if (res.isExactMatch || res.isCloseMatch) {
        return res;
      }
    }
  }

  const normTyped = normalizeAnswer(typed);
  const normExpected = normalizeAnswer(expected);

  if (!normTyped) {
    return {
      typed,
      expected,
      isExactMatch: false,
      isCloseMatch: false,
      similarityScore: 0,
    };
  }

  if (normTyped === normExpected) {
    return {
      typed,
      expected,
      isExactMatch: true,
      isCloseMatch: true,
      similarityScore: 1,
    };
  }

  const maxLen = Math.max(normTyped.length, normExpected.length);
  const dist = levenshteinDistance(normTyped, normExpected);
  const similarityScore = Math.max(0, Math.min(1, 1 - dist / maxLen));

  return {
    typed,
    expected,
    isExactMatch: false,
    isCloseMatch: similarityScore >= 0.8,
    similarityScore: Math.round(similarityScore * 100) / 100,
  };
}
