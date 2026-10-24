/**
 * src/lib/cloze.ts
 * Cloze deletion engine for Anki-style cards:
 * "The {{c1::mitochondria::organelle}} is the {{c2::powerhouse}} of the cell"
 */

import type { SRSCard } from '../types';
import { checkWrittenAnswer } from './studyQuestions';

export const CLOZE_REGEX = /\{\{c(\d+)::(.*?)(?:::([^}]+))?\}\}/g;

export interface ClozeDeletion {
  index: number;
  answer: string;
  hint?: string;
  raw: string;
}

export function isClozeCard(card: Pick<SRSCard, 'front' | 'back'>): boolean {
  CLOZE_REGEX.lastIndex = 0;
  return CLOZE_REGEX.test(card.front) || CLOZE_REGEX.test(card.back);
}

export function isClozeText(text: string): boolean {
  CLOZE_REGEX.lastIndex = 0;
  return CLOZE_REGEX.test(text);
}

export function extractClozeDeletions(text: string): ClozeDeletion[] {
  const matches: ClozeDeletion[] = [];
  const re = new RegExp(CLOZE_REGEX.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const index = parseInt(match[1], 10);
    const answer = match[2]?.trim() ?? '';
    const hint = match[3]?.trim();
    matches.push({
      index,
      answer,
      hint: hint || undefined,
      raw: match[0],
    });
  }

  return matches;
}

export function getClozeIndices(text: string): number[] {
  const deletions = extractClozeDeletions(text);
  const set = new Set<number>();
  for (const d of deletions) {
    set.add(d.index);
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Replaces the active cloze deletion with `[...hint]` or `[...]`, while rendering
 * all other (inactive) cloze deletions as their raw answer text.
 */
export function renderClozePrompt(text: string, activeIndex: number = 1): string {
  const re = new RegExp(CLOZE_REGEX.source, 'g');
  return text.replace(re, (_raw, idxStr, answer, hint) => {
    const idx = parseInt(idxStr, 10);
    if (idx === activeIndex) {
      return hint ? `[...${hint}]` : '[...]';
    }
    return answer;
  });
}

/**
 * Renders the cloze text with the active deletion revealed (and bracketed),
 * and inactive deletions rendered normally.
 */
export function renderClozeAnswer(text: string, activeIndex: number = 1): string {
  const re = new RegExp(CLOZE_REGEX.source, 'g');
  return text.replace(re, (_raw, idxStr, answer) => {
    const idx = parseInt(idxStr, 10);
    if (idx === activeIndex) {
      return `[${answer}]`;
    }
    return answer;
  });
}

/**
 * Grades user input against the expected cloze answer using case/whitespace tolerance
 * and existing fuzzy grading.
 */
export function gradeClozeAnswer(userAnswer: string, expectedAnswer: string): boolean {
  const cleanUser = userAnswer.trim();
  const cleanExp = expectedAnswer.trim();
  if (cleanUser.toLowerCase() === cleanExp.toLowerCase()) {
    return true;
  }
  const check = checkWrittenAnswer(cleanUser, cleanExp);
  return check.correct;
}
