const ACCOUNTING_SYNONYM_REPLACEMENTS: [RegExp, string][] = [
  // Debts / obligations -> liabilities
  [/\b(?:debts?|obligations?)\b/gi, 'liabilities'],
  // Within a year / within 12 months / within one year
  [/\b(?:within\s+)?(?:a|1|one)\s+years?\b/gi, 'within 12 months'],
  [/\bwithin\s+a\s+twelve\s+month\s+period\b/gi, 'within 12 months'],
  // Consumed / used up
  [/\b(?:used\s+up|consumed)\b/gi, 'consumed'],
  // Turned into cash / converted to cash / realised
  [/\b(?:turned\s+into\s+cash|converted\s+(?:in)?to\s+cash|realised|realized)\b/gi, 'realised'],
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
  // Why ... do not agree / differences between
  [/\b(?:why|reasons?\s+(?:why)?)\s+(.+?)\s+(?:do\s+not|don't)\s+agree\b/gi, 'differences between $1'],
  [/\b(?:reasons?\s+for\s+differences?|differences?\s+between)\b/gi, 'differences between'],
  // Prudence & caution synonyms
  [/\b(?:being\s+careful|acting\s+carefully|exercise\s+of\s+caution|exercising\s+care|exercise\s+caution)\b/gi, 'exercising caution'],
  [/\bjudgments?\b/gi, 'judgements'],
  [/\bunder\s+conditions\s+of\s+uncertainty\b/gi, 'under uncertainty'],
  // Going concern synonyms: business / company / firm / enterprise -> entity
  [/\b(?:business(?:es)?|compan(?:y|ies)|enterprises?|firms?)\b/gi, 'entity'],
  // Keep operating / continue operating / continue in operation / stay in business -> continue to operate
  [/\b(?:keep\s+operating|continues?\s+operating|continue\s+in\s+operation(?:al\s+existence)?|stay\s+in\s+business|remain\s+in\s+operation|continues?\s+to\s+operate)\b/gi, 'continue to operate'],
  [/\boperational\s+existence\b/gi, 'operate'],
  [/\bcontinue\s+in\s+existence\b/gi, 'continue to operate'],
  [/\b(?:for|in|into)\s+the\s+foreseeable\s+future\b/gi, 'foreseeable future'],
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
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/[£$€¥]/g, '')
    .replace(/\b(\d+)\.(?:0|00)\b/g, '$1')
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

export interface WrittenGradeResult {
  correct: boolean;
  similarity: number;
  status: 'correct' | 'close' | 'partial' | 'incorrect';
  earnedRatio: number; // 0 to 1
  matchedParts: string[];
  missingParts: string[];
  feedbackText: string;
}

export const STOPWORDS = new Set<string>([
  'a',
  'about',
  'above',
  'after',
  'again',
  'against',
  'all',
  'am',
  'an',
  'and',
  'any',
  'are',
  'aren',
  'arent',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'being',
  'below',
  'between',
  'both',
  'but',
  'by',
  'can',
  'cannot',
  'could',
  'did',
  'didn',
  'didnt',
  'do',
  'does',
  'doesn',
  'doesnt',
  'doing',
  'don',
  'dont',
  'down',
  'during',
  'each',
  'few',
  'for',
  'from',
  'further',
  'had',
  'hadn',
  'hadnt',
  'has',
  'hasn',
  'hasnt',
  'have',
  'haven',
  'havent',
  'having',
  'he',
  'her',
  'here',
  'hers',
  'herself',
  'him',
  'himself',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'isn',
  'isnt',
  'it',
  'its',
  'itself',
  'me',
  'more',
  'most',
  'must',
  'my',
  'myself',
  'no',
  'nor',
  'not',
  'of',
  'off',
  'on',
  'once',
  'only',
  'or',
  'other',
  'ought',
  'our',
  'ours',
  'ourselves',
  'out',
  'over',
  'own',
  'same',
  'she',
  'should',
  'so',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'theirs',
  'them',
  'themselves',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'too',
  'under',
  'until',
  'up',
  'very',
  'was',
  'wasn',
  'wasnt',
  'we',
  'were',
  'weren',
  'werent',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'whom',
  'why',
  'with',
  'won',
  'wont',
  'would',
  'you',
  'your',
  'yours',
  'yourself',
  'yourselves',
]);

export function isStopword(token: string): boolean {
  return STOPWORDS.has(token.toLowerCase().trim());
}

/**
 * Extracts substantive accounting tokens from text, filtering out punctuation and stopwords.
 */
export function extractSubstantiveTokens(text: string): string[] {
  return (text ?? '')
    .split(/\s+/)
    .map((w) => w.replace(/[^\w]/g, '').toLowerCase().trim())
    .filter((w) => w.length > 1 && !isStopword(w));
}

/**
 * Cleans a prompt-side question text (e.g. "What is accounting?") into a clean term (e.g. "Accounting")
 * for definition -> term question directions and answer display.
 */
export function cleanQuestionTerm(raw: string): string {
  if (!raw) return '';
  let term = raw.trim();
  term = term.replace(/\*\*/g, '').replace(/\*/g, '').trim();

  const questionPrefixRegex = /^(?:what\s+(?:is\s+meant\s+by(?:\s+(?:the|an?))?|is(?:\s+(?:the|an?))?|are(?:\s+the)?|does|do|was|were)|define(?:\s+(?:the|an?))?|describe(?:\s+(?:the|an?))?|explain(?:\s+(?:the|an?))?)\s+/i;
  if (questionPrefixRegex.test(term)) {
    term = term.replace(questionPrefixRegex, '').trim();
    term = term.replace(/\s+mean\s*[?!.]*$/i, '').trim();
  }

  term = term.replace(/[?!.:;]+$/, '').trim();

  const leadingArticleRegex = /^(?:the|a|an)\s+/i;
  if (leadingArticleRegex.test(term) && term.split(/\s+/).length > 1) {
    term = term.replace(leadingArticleRegex, '').trim();
  }

  if (term.length > 0) {
    term = term.charAt(0).toUpperCase() + term.slice(1);
  }

  return term || raw.trim();
}

/**
 * Splits an answer string into distinct key sub-parts when separated by conjunctions/delimiters,
 * equations (=), or formulas (+, -, /, ÷).
 * E.g. "Assets = Liabilities + Equity" -> ["Assets", "Liabilities", "Equity"]
 * E.g. "Relevance and faithful representation" -> ["relevance", "faithful representation"]
 */
export function splitMultiPartAnswer(raw: string): string[] {
  const clean = (raw ?? '').trim();
  if (!clean) return [];

  // If separated by semicolons
  if (clean.includes(';')) {
    const parts = clean
      .split(';')
      .map((p) => p.trim())
      .filter((p) => {
        const norm = normalizeAnswerForGrading(p);
        return norm.length > 1 && !isStopword(norm);
      });
    if (parts.length >= 2) return parts;
  }

  // Formula / Equation with '=' (e.g. "Assets = Liabilities + Equity", "Profit = Revenue - Expenses")
  if (clean.includes('=')) {
    const parts = clean
      .split(/\s*(?:=|\+|\u00F7|\/|\s-\s)\s*/)
      .map((p) => p.replace(/[()]/g, '').trim())
      .filter((p) => {
        const norm = normalizeAnswerForGrading(p);
        return norm.length > 1 && !isStopword(norm);
      });
    if (parts.length >= 2) return parts;
  }

  // Formula with math operators (+, -, /, ÷) e.g. "(Cost - Residual Value) / Useful Life"
  if (
    clean.length <= 120 &&
    /[+\u00F7\/]|\s-\s/.test(clean) &&
    !/\b(?:such as|for example|so that|in order to|whereby|which|that)\b/i.test(clean)
  ) {
    const parts = clean
      .split(/\s*(?:[+\u00F7\/]|\s-\s)\s*/)
      .map((p) => p.replace(/[()]/g, '').trim())
      .filter((p) => {
        const norm = normalizeAnswerForGrading(p);
        return norm.length > 1 && !isStopword(norm);
      });
    if (parts.length >= 2) return parts;
  }

  // If separated by 'and' or '&' (e.g. "Relevance and faithful representation")
  // Do NOT split long prose with explanatory clauses like "so that", "such as", "whereby", "in order to"
  if (
    /\b(?:and|&)\b/i.test(clean) &&
    clean.length <= 100 &&
    !/\b(?:such as|for example|e\.g\.|so that|in order to|whereby|which)\b/i.test(clean)
  ) {
    const parts = clean
      .split(/\s*(?:&|\band\b)\s*/i)
      .map((p) => p.trim())
      .filter((p) => {
        const norm = normalizeAnswerForGrading(p);
        return norm.length > 1 && !isStopword(norm);
      });
    if (parts.length >= 2) return parts;
  }

  // If short comma-separated list of items (e.g. "asset, liability, equity")
  if (
    clean.includes(',') &&
    clean.length <= 80 &&
    !/\b(?:such as|for example|so that|in order to|whereby|which|that)\b/i.test(clean)
  ) {
    const parts = clean
      .split(',')
      .map((p) => p.trim())
      .filter((p) => {
        const norm = normalizeAnswerForGrading(p);
        return norm.length > 1 && !isStopword(norm);
      });
    if (parts.length >= 2) return parts;
  }

  return [clean];
}

function gradeSingleWrittenAnswer(
  normUser: string,
  normExpected: string,
  _userInput: string,
  expectedAnswer: string,
): WrittenGradeResult {
  // Check numerical constraints first
  const expectedNums: string[] = normExpected.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const userNums: string[] = normUser.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  if (expectedNums.length > 0) {
    const allNumsPresent = expectedNums.every((n) => userNums.includes(n));
    if (!allNumsPresent) {
      return {
        correct: false,
        similarity: 0.3,
        status: 'incorrect',
        earnedRatio: 0,
        matchedParts: [],
        missingParts: expectedNums.filter((n) => !userNums.includes(n)),
        feedbackText: `Incorrect number: expected ${expectedNums.join(', ')}`,
      };
    }
  }

  // Exact match
  if (normUser === normExpected) {
    return {
      correct: true,
      similarity: 1,
      status: 'correct',
      earnedRatio: 1,
      matchedParts: [expectedAnswer],
      missingParts: [],
      feedbackText: 'Correct',
    };
  }

  // Check multi-part answers (e.g. "Assets = Liabilities + Equity" or "Relevance and faithful representation")
  const expectedParts = splitMultiPartAnswer(expectedAnswer);
  if (expectedParts.length >= 2) {
    const matchedParts: string[] = [];
    const missingParts: string[] = [];

    for (const part of expectedParts) {
      const normPart = normalizeAnswerForGrading(part);
      if (!normPart) continue;

      // Check if user text contains this part or very close synonym/typo
      if (normUser.includes(normPart)) {
        matchedParts.push(part);
        continue;
      }

      // Check tokens of this part (substantive non-stopwords)
      const partTokens = extractSubstantiveTokens(normPart);
      if (partTokens.length > 0) {
        const userWords = new Set(extractSubstantiveTokens(normUser));
        const matchedTokens = partTokens.filter((t) => userWords.has(t) || normUser.includes(t));
        if (matchedTokens.length / partTokens.length >= 0.75) {
          matchedParts.push(part);
          continue;
        }
      }

      // Check edit distance for short single-term parts
      if (normPart.length >= 4) {
        const userWords = extractSubstantiveTokens(normUser);
        const closeWord = userWords.some((w) => {
          const max = Math.max(w.length, normPart.length);
          return max >= 4 && editDistance(w, normPart) / max <= 0.2;
        });
        if (closeWord) {
          matchedParts.push(part);
          continue;
        }
      }

      missingParts.push(part);
    }

    if (matchedParts.length === expectedParts.length) {
      return {
        correct: true,
        similarity: 1,
        status: 'correct',
        earnedRatio: 1,
        matchedParts,
        missingParts: [],
        feedbackText: 'Correct',
      };
    }

    if (matchedParts.length > 0) {
      const ratio = matchedParts.length / expectedParts.length;
      const earned = Math.round(ratio * 100) / 100;
      return {
        correct: false,
        similarity: ratio,
        status: 'partial',
        earnedRatio: earned,
        matchedParts,
        missingParts,
        feedbackText: `Partially correct (${matchedParts.length} of ${expectedParts.length} parts) · key term missing: ${missingParts.join(', ')}`,
      };
    }
  }

  // Continuous / single-concept definition grading
  const maxLen = Math.max(normUser.length, normExpected.length);
  const dist = editDistance(normUser, normExpected);
  const editSimilarity = maxLen > 0 ? 1 - dist / maxLen : 0;

  if (editSimilarity >= 0.82 && maxLen >= 5) {
    return {
      correct: true,
      similarity: editSimilarity,
      status: editSimilarity >= 0.95 ? 'correct' : 'close',
      earnedRatio: 1,
      matchedParts: [expectedAnswer],
      missingParts: [],
      feedbackText: editSimilarity >= 0.95 ? 'Correct' : 'Close enough: minor spelling variation accepted',
    };
  }

  // Token overlap check using substantive non-stopword tokens
  const expectedTokens = extractSubstantiveTokens(normExpected);
  const userTokenList = extractSubstantiveTokens(normUser);
  const userTokens = new Set(userTokenList);

  if (expectedTokens.length >= 2) {
    const matchedTokens = expectedTokens.filter((t) => userTokens.has(t));
    const tokenRatio = matchedTokens.length / expectedTokens.length;

    if (tokenRatio >= 0.70) {
      return {
        correct: true,
        similarity: tokenRatio,
        status: tokenRatio >= 0.85 ? 'correct' : 'close',
        earnedRatio: 1,
        matchedParts: matchedTokens,
        missingParts: expectedTokens.filter((t) => !userTokens.has(t)),
        feedbackText: tokenRatio >= 0.85 ? 'Correct' : 'Close enough: key concepts matched',
      };
    }

    // Substantive multi-word phrase covering the primary concept clause (e.g. going concern: "the business will keep operating")
    const userMatched = userTokenList.filter((t) => expectedTokens.includes(t)).length;
    const userCoverage = userTokenList.length > 0 ? userMatched / userTokenList.length : 0;
    if (userCoverage >= 0.80 && userTokenList.length >= 2 && (normExpected.startsWith(normUser) || tokenRatio >= 0.40)) {
      return {
        correct: true,
        similarity: Math.max(0.85, tokenRatio),
        status: 'close',
        earnedRatio: 1,
        matchedParts: matchedTokens,
        missingParts: [],
        feedbackText: 'Close enough: core principle matched',
      };
    }

    if (tokenRatio >= 0.25 || (matchedTokens.length >= 1 && expectedTokens.length <= 4)) {
      const missingTokens = expectedTokens.filter((t) => !userTokens.has(t));
      if (matchedTokens.length > 0) {
        const earned = Math.max(0.25, Math.round(tokenRatio * 10) / 10);
        return {
          correct: false,
          similarity: tokenRatio,
          status: 'partial',
          earnedRatio: earned,
          matchedParts: matchedTokens,
          missingParts: missingTokens,
          feedbackText: `Close enough concept attempted · key term missing: ${missingTokens.slice(0, 3).join(', ')}`,
        };
      }
    }
  }

  // Single word answer typo tolerance
  if (expectedTokens.length === 1 && userTokenList.length === 1) {
    const singleDist = editDistance(userTokenList[0], expectedTokens[0]);
    const singleMax = Math.max(userTokenList[0].length, expectedTokens[0].length);
    if (singleMax >= 4 && singleDist <= 2) {
      return {
        correct: true,
        similarity: 1 - singleDist / singleMax,
        status: 'close',
        earnedRatio: 1,
        matchedParts: [expectedAnswer],
        missingParts: [],
        feedbackText: 'Close enough: minor spelling variation accepted',
      };
    }
  }

  return {
    correct: false,
    similarity: editSimilarity,
    status: 'incorrect',
    earnedRatio: 0,
    matchedParts: [],
    missingParts: expectedTokens.slice(0, 3),
    feedbackText: expectedTokens.length > 0 ? `Key term missing: ${expectedTokens.slice(0, 3).join(', ')}` : 'Incorrect',
  };
}

/**
 * Smart fuzzy grading for written / short-answer responses.
 * Follows unified tolerance policy:
 * - Synonyms and minor typos accepted
 * - Key terms strictly required
 * - Partial credit for multi-part answers (e.g. 1 of 2 parts)
 * - Returns structured feedback with matched/missing parts
 */
export function checkWrittenAnswer(
  userInput: string,
  expectedAnswer: string,
  alternateAnswers?: string[],
): WrittenGradeResult {
  const normUser = normalizeAnswerForGrading(userInput);
  const normExpected = normalizeAnswerForGrading(expectedAnswer);

  if (!normUser || !normExpected) {
    return {
      correct: false,
      similarity: 0,
      status: 'incorrect',
      earnedRatio: 0,
      matchedParts: [],
      missingParts: [expectedAnswer],
      feedbackText: 'Unanswered or empty response',
    };
  }

  // If alternate answers are provided (e.g. full question text vs cleaned term),
  // grade against expectedAnswer first, but also check alternates.
  if (alternateAnswers && alternateAnswers.length > 0) {
    const primary = gradeSingleWrittenAnswer(normUser, normExpected, userInput, expectedAnswer);
    if (primary.correct) return primary;

    let bestResult = primary;
    for (const alt of alternateAnswers) {
      const normAlt = normalizeAnswerForGrading(alt);
      if (!normAlt) continue;
      const altResult = gradeSingleWrittenAnswer(normUser, normAlt, userInput, alt);
      if (altResult.correct) return altResult;
      if (altResult.earnedRatio > bestResult.earnedRatio) {
        bestResult = altResult;
      }
    }
    return bestResult;
  }

  return gradeSingleWrittenAnswer(normUser, normExpected, userInput, expectedAnswer);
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
  alternateAnswers?: string[];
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

  // Answer -> Question: prompt is definition, answer is term
  if (direction === 'definition') {
    const cleanedTerm = cleanQuestionTerm(front);
    return {
      promptText: back,
      answerText: cleanedTerm,
      promptLabel: 'Definition / Answer',
      answerLabel: 'Term',
      answerSide: 'front',
      flippedForLength: false,
      alternateAnswers: cleanedTerm.toLowerCase() !== front.toLowerCase() ? [front] : undefined,
    };
  }

  // Smart Auto: respects direction and lengths cleanly without inverting prompt and expected answer
  if (direction === 'smart' && preferConciseAnswer && back.length > 60 && front.length <= 60) {
    const cleanedTerm = cleanQuestionTerm(front);
    return {
      promptText: back,
      answerText: cleanedTerm,
      promptLabel: 'Definition (Recall Term)',
      answerLabel: 'Term',
      answerSide: 'front',
      flippedForLength: true,
      alternateAnswers: cleanedTerm.toLowerCase() !== front.toLowerCase() ? [front] : undefined,
    };
  }

  // Question -> Answer: prompt is question, answer is definition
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
  const rawCorrect = (answerSide === 'back' ? targetCard.back : targetCard.front).trim();
  const correctText = answerSide === 'front' ? cleanQuestionTerm(rawCorrect) : rawCorrect;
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
    const rawCand = (answerSide === 'back' ? c.back : c.front).trim();
    const candidateText = (answerSide === 'front' ? cleanQuestionTerm(rawCand) : rawCand).trim();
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


