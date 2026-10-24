const ACCOUNTING_SYNONYM_REPLACEMENTS: [RegExp, string][] = [
  // Debts / obligations -> liabilities
  [/\b(?:debts?|obligations?)\b/gi, 'liabilities'],
  // Within a year / within 12 months / within one year
  [/\bwithin\s+(?:a|1|one)\s+years?\b/gi, 'within 12 months'],
  [/\bwithin\s+a\s+twelve\s+month\s+period\b/gi, 'within 12 months'],
  [/\bnormal\s+operating\s+cycle\b/gi, 'operating cycle'],
  // Creditors -> trade payables
  [/\b(?:trade\s+creditors?|creditors?)\b/gi, 'trade payables'],
  // Debtors -> trade receivables
  [/\b(?:trade\s+debtors?|debtors?)\b/gi, 'trade receivables'],
  // Short-term loans / debts -> short term debt
  [/\b(?:short[- ]term\s+loans?|short[- ]term\s+debts?|bank\s+overdrafts?)\b/gi, 'short term debt'],
  // Sales / turnover -> revenue
  [/\b(?:turnover|sales)\b/gi, 'revenue'],
  // Stock -> inventory
  [/\bstock\b/gi, 'inventory'],
  // Capitalised / recognised spelling normalization
  [/\bcapitali[sz]ed\b/gi, 'capitalized'],
  [/\brecogni[sz]ed\b/gi, 'recognized'],
  // Settled / paid / discharged
  [/\b(?:paid|satisfied|cleared|discharged)\b/gi, 'settled'],
  // Examples: such as / for example / e.g.
  [/\b(?:for\s+example|e\.?g\.?)\b/gi, 'such as'],
];

export function applyAccountingSynonyms(str: string): string {
  let s = str;
  for (const [pattern, replacement] of ACCOUNTING_SYNONYM_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }
  return s.replace(/\s+/g, ' ').trim();
}

import type { SRSCard } from '../types';
import { isClozeText, extractClozeDeletions } from './cloze';

export type PromptDirection = 'smart' | 'term' | 'definition';

const FALLBACK_ACCOUNTING_DISTRACTORS = [
  'Recognised in Other Comprehensive Income (OCI) under IAS 1',
  'Measured at amortised cost using the effective interest method',
  'Dr Retained Earnings | Cr Provision for Liabilities',
  'Disclosed as a contingent liability in the notes to the financial statements',
  'Capitalised as an intangible asset under IAS 38 when development criteria are met',
  'Recognised over time based on performance obligation satisfaction under IFRS 15',
];

/**
 * Normalizes text for written answer grading, handling accounting figures (£1,200 -> 1200),
 * markdown bolding, articles, and punctuation.
 */
export function normalizeAnswerForGrading(raw: string): string {
  let text = (raw ?? '')
    .toLowerCase()
    .replace(/\*\*/g, '')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/[£$€]/g, '')
    .trim();

  // Strip trailing question marks and punctuation
  text = text.replace(/[?!.]+\s*$/, '').trim();

  // Strip leading question wrappers: "What is/are", "What does", "What do", etc.
  text = text.replace(/^(?:what|which|who|where|when|why|how)\s+(?:is|are|was|were|do|does|did|can|could|should|would|will)\s+/i, '');

  // Apply accounting synonyms FIRST before stripping single letter articles
  text = applyAccountingSynonyms(text);

  return text
    .replace(/[^\w\s.|+-]/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes Levenshtein edit distance between two strings (capped for performance).
 */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > 40) return Math.abs(a.length - b.length);

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Smart fuzzy grading for written / short-answer responses.
 * Ensures numerical figures (e.g. 1200 vs 1500) must match while forgiving minor spelling typos.
 */
export function checkWrittenAnswer(
  userInput: string,
  expectedAnswer: string,
): { correct: boolean; similarity: number } {
  const normUser = normalizeAnswerForGrading(userInput);
  const normExpected = normalizeAnswerForGrading(expectedAnswer);

  if (!normUser || !normExpected) {
    return { correct: false, similarity: 0 };
  }

  if (normUser === normExpected) {
    return { correct: true, similarity: 1 };
  }

  // If the expected answer contains specific numbers, require those numbers to match
  const expectedNums: string[] = normExpected.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const userNums: string[] = normUser.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  if (expectedNums.length > 0) {
    const allNumsPresent = expectedNums.every((n) => userNums.includes(n));
    if (!allNumsPresent) {
      return { correct: false, similarity: 0.3 };
    }
  }

  const maxLen = Math.max(normUser.length, normExpected.length);
  const dist = editDistance(normUser, normExpected);
  const editSimilarity = maxLen > 0 ? 1 - dist / maxLen : 0;

  if (editSimilarity >= 0.82 && maxLen >= 5) {
    return { correct: true, similarity: editSimilarity };
  }

  // Token overlap check for multi-word answers
  const expectedTokens = normExpected.split(' ').filter((w) => w.length > 2);
  const userTokenList = normUser.split(' ').filter((w) => w.length > 2);
  const userTokens = new Set(userTokenList);
  if (expectedTokens.length >= 2) {
    const matched = expectedTokens.filter((t) => userTokens.has(t)).length;
    const tokenRatio = matched / expectedTokens.length;
    if (tokenRatio >= 0.85) {
      return { correct: true, similarity: tokenRatio };
    }

    // Check if user's response accurately matches the core concept or phrase
    if (userTokenList.length >= 2) {
      const userMatched = userTokenList.filter((t) => expectedTokens.includes(t)).length;
      const userCoverage = userMatched / userTokenList.length;
      if (userCoverage === 1 && (normExpected.startsWith(normUser) || normExpected.includes(normUser) || tokenRatio >= 0.6)) {
        return { correct: true, similarity: Math.max(0.85, tokenRatio) };
      }
    }
  }

  return { correct: false, similarity: editSimilarity };
}

/**
 * Resolves the prompt and target answer for a card according to the selected direction,
 * applying Smart Accounting Adaptation for long answers (> 60 chars).
 */
export function resolvePromptAndAnswer(
  card: SRSCard,
  direction: PromptDirection,
  preferConciseAnswer = false,
): {
  promptText: string;
  answerText: string;
  promptLabel: string;
  answerLabel: string;
  answerSide: 'front' | 'back';
  flippedForLength: boolean;
} {
  const front = card.front.trim();
  const back = card.back.trim();

  if (isClozeText(front)) {
    const deletions = extractClozeDeletions(front);
    const target = deletions[0]?.answer ?? back;
    return {
      promptText: front,
      answerText: target,
      promptLabel: 'Fill in the blank',
      answerLabel: 'Missing term',
      answerSide: 'front',
      flippedForLength: false,
    };
  }

  if (isClozeText(back)) {
    const deletions = extractClozeDeletions(back);
    const target = deletions[0]?.answer ?? front;
    return {
      promptText: back,
      answerText: target,
      promptLabel: 'Fill in the blank',
      answerLabel: 'Missing term',
      answerSide: 'back',
      flippedForLength: false,
    };
  }

  if (direction === 'definition') {
    return {
      promptText: back,
      answerText: front,
      promptLabel: 'Definition / Answer',
      answerLabel: 'Question / Term',
      answerSide: 'front',
      flippedForLength: false,
    };
  }

  if (direction === 'smart' && preferConciseAnswer && back.length > 60 && front.length <= 60) {
    return {
      promptText: back,
      answerText: front,
      promptLabel: 'Definition (Recall Term)',
      answerLabel: 'Question / Term',
      answerSide: 'front',
      flippedForLength: true,
    };
  }

  return {
    promptText: front,
    answerText: back,
    promptLabel: 'Question / Term',
    answerLabel: 'Answer / Definition',
    answerSide: 'back',
    flippedForLength: false,
  };
}

/**
 * Selects plausible distractors from the card pool for Multiple Choice questions.
 */
export function buildMultipleChoiceOptions(
  targetCard: SRSCard,
  pool: SRSCard[],
  answerSide: 'front' | 'back',
  seed = 0,
  distractorCount = 3,
): { options: string[]; correctIndex: number; correctText: string } {
  const clampedDistractors = Math.max(1, Math.min(5, Math.floor(distractorCount)));
  const correctText = (answerSide === 'back' ? targetCard.back : targetCard.front).trim();
  const normCorrect = normalizeAnswerForGrading(correctText);

  const candidates: string[] = [];
  const seen = new Set<string>([normCorrect]);

  // Sort pool by length similarity to target answer so distractors look plausible
  const sortedPool = [...pool]
    .filter((c) => c.id !== targetCard.id)
    .sort((a, b) => {
      const textA = (answerSide === 'back' ? a.back : a.front).trim();
      const textB = (answerSide === 'back' ? b.back : b.front).trim();
      const diffA = Math.abs(textA.length - correctText.length);
      const diffB = Math.abs(textB.length - correctText.length);
      return diffA - diffB;
    });

  for (const c of sortedPool) {
    const candidateText = (answerSide === 'back' ? c.back : c.front).trim();
    const norm = normalizeAnswerForGrading(candidateText);
    if (!candidateText || seen.has(norm)) continue;
    seen.add(norm);
    candidates.push(candidateText);
    if (candidates.length >= Math.max(6, clampedDistractors + 3)) break;
  }

  // Deterministically or pseudo-randomly pick up to clampedDistractors distractors
  const distractors: string[] = [];
  const poolCopy = [...candidates];
  let rawHash = 7;
  const hashSource = targetCard.id || targetCard.front || correctText;
  for (let i = 0; i < hashSource.length; i++) {
    rawHash = (Math.imul(rawHash, 31) + hashSource.charCodeAt(i)) | 0;
  }
  let hash = (Math.imul(rawHash ^ (Math.imul(seed, 2654435761) | 0), 1664525) + 1013904223) >>> 0;
  while (distractors.length < clampedDistractors && poolCopy.length > 0) {
    const idx = hash % poolCopy.length;
    distractors.push(poolCopy.splice(idx, 1)[0]);
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
  }

  for (const fallback of FALLBACK_ACCOUNTING_DISTRACTORS) {
    if (distractors.length >= clampedDistractors) break;
    const norm = normalizeAnswerForGrading(fallback);
    if (!seen.has(norm)) {
      seen.add(norm);
      distractors.push(fallback);
    }
  }

  const allOptions = [correctText, ...distractors.slice(0, clampedDistractors)];
  // Deterministic shuffle based on card ID + seed
  const shuffled = [...allOptions];
  for (let i = shuffled.length - 1; i > 0; i--) {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    const j = hash % (i + 1);
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const correctIndex = shuffled.indexOf(correctText);
  return {
    options: shuffled,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    correctText,
  };
}

/**
 * Generates a True / False question for a card using plausible distractors when False.
 */
export function buildTrueFalseQuestion(
  targetCard: SRSCard,
  pool: SRSCard[],
  answerSide: 'front' | 'back',
  seed = 0,
): {
  displayedAnswer: string;
  isTrue: boolean;
  correctText: string;
} {
  const mc = buildMultipleChoiceOptions(targetCard, pool, answerSide, seed);
  const distractors = mc.options.filter((_, idx) => idx !== mc.correctIndex);
  let rawHash = 11;
  const hashSource = targetCard.id || targetCard.front || targetCard.back;
  for (let i = 0; i < hashSource.length; i++) {
    rawHash = (Math.imul(rawHash, 17) + hashSource.charCodeAt(i)) | 0;
  }
  const hash = Math.abs((rawHash ^ (Math.imul(seed, 2654435761) | 0)) | 0);
  const shouldBeTrue = distractors.length === 0 || hash % 2 === 0;

  if (shouldBeTrue) {
    return {
      displayedAnswer: mc.correctText,
      isTrue: true,
      correctText: mc.correctText,
    };
  }

  const chosenDistractor = distractors[hash % distractors.length] ?? mc.correctText;
  return {
    displayedAnswer: chosenDistractor,
    isTrue: false,
    correctText: mc.correctText,
  };
}


