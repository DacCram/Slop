import type { ParsedCard, DuplicateMatch } from './types';

function normalize(str: string): string {
  return str.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function detectDuplicates(
  cards: ParsedCard[],
  existingQuestions: string[] = []
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];

  // Track exact and normalized questions seen in the paste
  const exactSeenInPaste = new Map<string, ParsedCard>();
  const normalizedSeenInPaste = new Map<string, ParsedCard>();

  // Prepare existing maps
  const exactExistingMap = new Map<string, number>();
  const normalizedExistingMap = new Map<string, { original: string; index: number }>();

  existingQuestions.forEach((eq, idx) => {
    if (!exactExistingMap.has(eq)) {
      exactExistingMap.set(eq, idx);
    }
    const norm = normalize(eq);
    if (!normalizedExistingMap.has(norm)) {
      normalizedExistingMap.set(norm, { original: eq, index: idx });
    }
  });

  for (const card of cards) {
    const q = card.question;
    const normQ = normalize(q);

    // 1. Exact in paste
    if (exactSeenInPaste.has(q)) {
      const prior = exactSeenInPaste.get(q)!;
      matches.push({
        type: 'exact_in_paste',
        question: q,
        matchedQuestion: prior.question,
        lineNumber: card.lineStart,
      });
    } else {
      exactSeenInPaste.set(q, card);

      // Check near in paste only if not an exact match
      if (normalizedSeenInPaste.has(normQ)) {
        const prior = normalizedSeenInPaste.get(normQ)!;
        matches.push({
          type: 'near_in_paste',
          question: q,
          matchedQuestion: prior.question,
          lineNumber: card.lineStart,
        });
      } else {
        normalizedSeenInPaste.set(normQ, card);
      }
    }

    // 2. Exact in existing
    if (exactExistingMap.has(q)) {
      const idx = exactExistingMap.get(q)!;
      matches.push({
        type: 'exact_existing',
        question: q,
        matchedQuestion: existingQuestions[idx],
        lineNumber: card.lineStart,
        existingIndex: idx,
      });
    } else if (normalizedExistingMap.has(normQ)) {
      // 3. Near in existing
      const { original, index } = normalizedExistingMap.get(normQ)!;
      matches.push({
        type: 'near_existing',
        question: q,
        matchedQuestion: original,
        lineNumber: card.lineStart,
        existingIndex: index,
      });
    }
  }

  return matches;
}
