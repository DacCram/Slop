import type { SRSCard } from '../../types';

export interface DeterministicExplanationInput {
  type: 'mc' | 'tf' | 'matching' | 'written';
  promptText: string;
  expectedAnswer: string;
  userAnswer?: string;
  isCorrect: boolean;
  tfDisplayedAnswer?: string;
  tfIsTrue?: boolean;
  matchingItems?: { cardId: string; promptText: string; correctAnswer: string }[];
  matchingAnswers?: Record<string, string>;
}

/**
 * Strips any raw HTML tags, normalizes whitespace to a single line, and replaces em/en dashes.
 * Never alters accounting figures or symbols.
 */
export function sanitizeExplanationText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[\u2014\u2013]/g, '·')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a clean single-line key fact from card text without mid-sentence truncation.
 */
export function extractKeyFactSentence(text: string, maxChars?: number): string {
  const clean = sanitizeExplanationText(text);
  if (!clean) return '';
  if (!maxChars || clean.length <= maxChars) return clean;

  // Prefer the first sentence if it fits within maxChars
  const sentenceMatch = clean.match(/^(.+?[.!?])(?:\s|$)/);
  if (sentenceMatch && sentenceMatch[1].length <= maxChars) {
    return sentenceMatch[1];
  }

  return clean;
}

/**
 * Deterministically builds a concise one-line "Why:" explanation from the card's prompt
 * and target answer facts so every graded question has immediate offline feedback.
 */
export function buildDeterministicWhyExplanation(input: DeterministicExplanationInput): string {
  const isMatchingAnswered =
    input.type === 'matching' &&
    Boolean(input.matchingAnswers && Object.keys(input.matchingAnswers).length > 0);
  const userAns = input.userAnswer?.trim();
  const isBlankOrSkipped =
    (!isMatchingAnswered && (!userAns || userAns === '(Unanswered)' || userAns === 'Unanswered')) ||
    Boolean(userAns && (userAns.startsWith('(Skipped') || userAns === 'Skipped' || userAns === '(Skipped)'));

  const promptFact = extractKeyFactSentence(input.promptText);
  const expectedFact = extractKeyFactSentence(input.expectedAnswer);

  if (isBlankOrSkipped) {
    return sanitizeExplanationText(
      `Unanswered concept for "${promptFact}": the required rule is "${expectedFact}". Re-study: ${promptFact}.`,
    );
  }

  const userFact = userAns ? extractKeyFactSentence(userAns) : '';

  if (input.type === 'tf') {
    if (input.tfIsTrue) {
      return sanitizeExplanationText(
        `Statement is True: "${promptFact}" is defined by ${expectedFact}`,
      );
    }
    const shownFact = extractKeyFactSentence(input.tfDisplayedAnswer ?? '');
    return sanitizeExplanationText(
      `Statement is False: "${promptFact}" requires "${expectedFact}", not "${shownFact}".`,
    );
  }

  if (input.type === 'matching' && input.matchingItems && input.matchingItems.length > 0) {
    const map = input.matchingAnswers ?? {};
    const firstMissed = input.matchingItems.find((it) => map[it.cardId] !== it.correctAnswer);
    if (!firstMissed || input.isCorrect) {
      const sample = input.matchingItems[0];
      return sanitizeExplanationText(
        `All ${input.matchingItems.length} pairs matched their target definitions, including "${extractKeyFactSentence(sample.promptText)}" -> "${extractKeyFactSentence(sample.correctAnswer)}".`,
      );
    }
    const chosen = map[firstMissed.cardId];
    const missedPrompt = extractKeyFactSentence(firstMissed.promptText);
    const missedExpected = extractKeyFactSentence(firstMissed.correctAnswer);
    if (chosen) {
      return sanitizeExplanationText(
        `Key distinction: "${missedPrompt}" maps to "${missedExpected}" rather than "${extractKeyFactSentence(chosen)}".`,
      );
    }
    return sanitizeExplanationText(
      `Unmatched pair: "${missedPrompt}" maps to "${missedExpected}".`,
    );
  }

  if (input.isCorrect) {
    return sanitizeExplanationText(
      `Confirmed: for "${promptFact}", the target rule is ${expectedFact}`,
    );
  }

  if (!userFact || userFact === '(Unanswered)' || userFact === '(Skipped)' || userFact === 'Unanswered' || userFact === 'Skipped') {
    return sanitizeExplanationText(
      `Unanswered concept for "${promptFact}": the required rule is "${expectedFact}". Re-study: ${promptFact}.`,
    );
  }

  return sanitizeExplanationText(
    `For "${promptFact}", the target definition is "${expectedFact}". You wrote "${userFact}", which confused this concept. Re-study: ${promptFact}.`,
  );
}

/**
 * Builds a grounded one-line Gemini explanation prompt for on-demand AI feedback.
 */
export function buildOneLineGeminiWhyPrompt(
  card: SRSCard,
  userAnswer?: string,
  isCorrect?: boolean,
  deckName?: string,
  promptText?: string,
  expectedAnswer?: string,
): string {
  const lines: string[] = [
    'Provide a single concise sentence (maximum 30 words) explaining the exact accounting reason why the target answer is correct for this exam question.',
    'Rules: Use formal ICAEW / IFRS / UK GAAP terminology. Do not use em dashes, HTML tags, greetings, or filler.',
  ];
  if (deckName) {
    lines.push(`Subject: ${sanitizeExplanationText(deckName)}`);
  }
  lines.push(`Question: ${sanitizeExplanationText(promptText ?? card.front)}`);
  lines.push(`Target Answer: ${sanitizeExplanationText(expectedAnswer ?? card.back)}`);
  if (userAnswer && userAnswer.trim()) {
    lines.push(
      `Student Response (${isCorrect ? 'Correct' : 'Incorrect'}): ${sanitizeExplanationText(userAnswer)}`,
    );
  }
  return lines.join('\n');
}
