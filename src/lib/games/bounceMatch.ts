/**
 * src/lib/games/bounceMatch.ts
 * Bounce Match Game Engine & Collision Physics:
 * - Selects a key term (front) pinned at the top and 4, 6 (default), or 8 unique
 *   answer options (backs): 1 exact match + near-miss same-topic distractors.
 * - De-duplicates key terms across rounds in a session.
 * - Drives gentle constant-speed bouncing physics inside the play area bounds
 *   with pairwise AABB separation so options never overlap or hide behind UI.
 */

import type { Deck, SRSCard } from '../../types';
import { readSetting, writeSetting } from '../repo';
import { shuffle } from '../util';

export type BounceMatchOptionCount = 4 | 6 | 8;

export const BOUNCE_MATCH_OPTION_COUNTS: readonly BounceMatchOptionCount[] = [4, 6, 8];
export const DEFAULT_BOUNCE_MATCH_OPTION_COUNT: BounceMatchOptionCount = 6;
export const BOUNCE_MATCH_OPTION_COUNT_KEY = 'recall.bouncematch.optionCount';
export const BOUNCE_MATCH_HIGH_SCORE_KEY = 'recall.bouncematch.highScore';
export const MIN_BOUNCE_MATCH_CARDS = 4;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'what', 'which', 'are', 'was', 'were',
  'been', 'being', 'have', 'has', 'had', 'into', 'onto', 'over', 'under', 'per', 'use', 'used',
  'using', 'when', 'where', 'who', 'why', 'how', 'one', 'two', 'not', 'but', 'can', 'may', 'its',
  'their', 'your', 'our', 'any', 'all', 'each', 'more', 'most', 'other', 'such', 'than', 'then',
  'them', 'these', 'those', 'only', 'also', 'will', 'would', 'should', 'could', 'term', 'define',
  'definition', 'explain', 'describe', 'mean', 'means', 'meaning', 'called', 'known', 'refers',
  'refer', 'following', 'between', 'within', 'during', 'about', 'after', 'before', 'type', 'form',
  'entity', 'company', 'business', 'period', 'amount', 'value', 'total', 'item', 'items', 'card',
  'method', 'system', 'cost', 'costs', 'sale', 'sales', 'estimated', 'estimate', 'recorded', 'rate',
  'contra', 'asset', 'assets', 'expense', 'loss', 'income', 'statement',
]);

// Domain clusters so related concepts (e.g. bad debt vs allowance, FIFO vs weighted average,
// balance sheet vs income statement) group together even without exact word overlap.
const TOPIC_CLUSTERS: readonly string[][] = [
  ['receivable', 'receivables', 'debt', 'debts', 'bad', 'doubtful', 'allowance', 'uncollectible', 'aging', 'creditors', 'debtors', 'factoring'],
  ['inventory', 'fifo', 'lifo', 'weighted', 'average', 'cogs', 'goods', 'merchandise', 'perpetual', 'periodic', 'nrv', 'realizable', 'obsolete'],
  ['depreciation', 'amortization', 'accumulated', 'straight', 'reducing', 'declining', 'salvage', 'residual', 'useful', 'carrying', 'ppe', 'equipment', 'intangible', 'goodwill', 'impairment'],
  ['statement', 'position', 'balance', 'sheet', 'income', 'comprehensive', 'profit', 'equity', 'retained', 'earnings', 'shareholders', 'stockholders', 'liabilities', 'trial'],
  ['cash', 'flow', 'operating', 'investing', 'financing', 'direct', 'indirect', 'reconciliation', 'bank', 'overdraft', 'petty', 'liquidity', 'working', 'capital'],
  ['revenue', 'accrual', 'accrued', 'deferral', 'deferred', 'unearned', 'prepaid', 'adjusting', 'closing', 'matching', 'recognition', 'realization', 'performance', 'obligation'],
  ['journal', 'ledger', 'debit', 'credit', 'posting', 'double', 'entry', 'voucher', 'control', 'subsidiary', 'contra', 'normal'],
  ['share', 'shares', 'dividend', 'dividends', 'issued', 'authorized', 'treasury', 'par', 'preference', 'ordinary', 'reserves', 'bonus'],
  ['bond', 'bonds', 'note', 'notes', 'payable', 'lease', 'leases', 'provision', 'contingent', 'warranty', 'interest', 'discount', 'premium', 'maturity'],
  ['ratio', 'margin', 'turnover', 'return', 'roe', 'roa', 'current', 'quick', 'acid', 'gearing', 'solvency', 'eps'],
  ['variance', 'budget', 'budgeting', 'standard', 'overhead', 'absorption', 'marginal', 'breakeven', 'contribution', 'fixed', 'variable', 'costing', 'job', 'process', 'abc'],
];

const STEM_CLUSTER_MAP = (() => {
  const map = new Map<string, number>();
  TOPIC_CLUSTERS.forEach((words, clusterIdx) => {
    for (const w of words) {
      map.set(w, clusterIdx);
      if (w.length >= 5) map.set(w.slice(0, 5), clusterIdx);
    }
  });
  return map;
})();

export interface BounceMatchOption {
  id: string;
  cardId: string;
  front: string;
  text: string;
  isCorrect: boolean;
  relevanceScore?: number;
}

export interface BounceMatchRound {
  id: string;
  roundNumber: number;
  keyCardId: string;
  keyTerm: string;
  correctOptionId: string;
  correctAnswer: string;
  options: BounceMatchOption[];
}

export interface BounceBody {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  width: number;
  height: number;
}

export interface GenerateBounceRoundOptions {
  optionCount?: BounceMatchOptionCount;
  previousKeyCardId?: string;
  excludedKeyCardIds?: Iterable<string>;
  excludedKeyTerms?: Iterable<string>;
  decks?: Deck[];
}

export function normalizeBounceMatchOptionCount(value: unknown): BounceMatchOptionCount {
  const num = typeof value === 'number' ? value : Number(value);
  if (num === 4 || num === 6 || num === 8) return num;
  return DEFAULT_BOUNCE_MATCH_OPTION_COUNT;
}

export function loadBounceMatchOptionCount(): BounceMatchOptionCount {
  return normalizeBounceMatchOptionCount(readSetting(BOUNCE_MATCH_OPTION_COUNT_KEY));
}

export function saveBounceMatchOptionCount(count: BounceMatchOptionCount): void {
  writeSetting(BOUNCE_MATCH_OPTION_COUNT_KEY, String(normalizeBounceMatchOptionCount(count)));
}

/**
 * Loads the persisted personal best score for Bounce Match from repository settings.
 */
export function loadBounceMatchHighScore(): number {
  const raw = readSetting(BOUNCE_MATCH_HIGH_SCORE_KEY);
  const parsed = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Persists a Bounce Match score when it exceeds the stored personal best and returns the new best.
 */
export function saveBounceMatchHighScore(score: number): number {
  const cleanScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const next = Math.max(loadBounceMatchHighScore(), cleanScore);
  writeSetting(BOUNCE_MATCH_HIGH_SCORE_KEY, String(next));
  return next;
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function getEligibleCards(cards: SRSCard[]): SRSCard[] {
  return cards.filter(
    (c) => !c.hidden && c.front.trim().length > 0 && c.back.trim().length > 0,
  );
}

/**
 * Counts how many distinct key terms (fronts) are playable in the pool.
 * Used to cap a session cleanly at the number of unique terms without repeats.
 */
export function getDistinctEligibleTermsCount(cards: SRSCard[]): number {
  const fronts = new Set<string>();
  for (const c of getEligibleCards(cards)) {
    fronts.add(norm(c.front));
  }
  return fronts.size;
}

export function getDistinctEligibleBacksCount(cards: SRSCard[]): number {
  const backs = new Set<string>();
  for (const c of getEligibleCards(cards)) {
    backs.add(norm(c.back));
  }
  return backs.size;
}

/**
 * Returns true only if the deck/pool has at least `optionCount` active cards
 * and at least `optionCount` distinct answer definitions.
 */
export function canPlayBounceMatch(
  cards: SRSCard[],
  optionCount: BounceMatchOptionCount = 4,
): boolean {
  const eligible = getEligibleCards(cards);
  if (eligible.length < optionCount) return false;
  return getDistinctEligibleBacksCount(eligible) >= optionCount;
}

interface CardTopicProfile {
  tags: Set<string>;
  prefix: string | null;
  frontTokens: Set<string>;
  backTokens: Set<string>;
  stems: Set<string>;
  clusters: Set<number>;
  deckId?: string;
  folderId?: string;
}

function extractTokens(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/[-_]+/g, ' ');
  const tokens: string[] = [];
  for (const raw of cleaned.split(/\s+/)) {
    if (raw.length < 3 || STOP_WORDS.has(raw)) continue;
    tokens.push(raw);
  }
  return tokens;
}

function extractChapterOrPrefix(text: string): string | null {
  const match = text.trim().match(/^([A-Za-z0-9 &/-]{2,32}):\s+/);
  if (match) return norm(match[1]);
  const chMatch = text.match(/(?:chapter|topic|unit|module|ch|lesson)\s*([0-9a-z-]+)/i);
  if (chMatch) return `topic:${chMatch[1].toLowerCase()}`;
  return null;
}

function buildTopicProfile(
  card: SRSCard,
  deckInfo?: { deckId: string; folderId?: string },
): CardTopicProfile {
  const tags = new Set<string>();
  if (Array.isArray(card.tags)) {
    for (const tag of card.tags) {
      const cleaned = norm(tag);
      if (cleaned) tags.add(cleaned);
    }
  }
  const prefix = extractChapterOrPrefix(card.front) ?? extractChapterOrPrefix(card.back);
  if (prefix) tags.add(prefix);

  const frontTokens = new Set(extractTokens(card.front));
  const backTokens = new Set(extractTokens(card.back));
  const stems = new Set<string>();
  const clusters = new Set<number>();

  for (const tok of [...frontTokens, ...backTokens]) {
    if (tok.length >= 4) stems.add(tok.slice(0, Math.min(5, tok.length)));
    const cluster = STEM_CLUSTER_MAP.get(tok) ?? (tok.length >= 5 ? STEM_CLUSTER_MAP.get(tok.slice(0, 5)) : undefined);
    if (cluster !== undefined) clusters.add(cluster);
  }

  return {
    tags,
    prefix,
    frontTokens,
    backTokens,
    stems,
    clusters,
    deckId: deckInfo?.deckId,
    folderId: deckInfo?.folderId,
  };
}

/**
 * Scores how related a candidate distractor is to the target key card.
 * Higher scores indicate closer same-topic / same-chapter near-misses.
 */
export function scoreDistractorSimilarity(
  keyProfile: CardTopicProfile,
  candidateProfile: CardTopicProfile,
  keyCard: SRSCard,
  candidate: SRSCard,
): number {
  let score = 0;

  for (const tag of keyProfile.tags) {
    if (candidateProfile.tags.has(tag)) score += 40;
  }
  if (keyProfile.prefix && candidateProfile.prefix && keyProfile.prefix === candidateProfile.prefix) {
    score += 30;
  }

  for (const tok of keyProfile.frontTokens) {
    if (candidateProfile.frontTokens.has(tok)) score += 22;
    if (candidateProfile.backTokens.has(tok)) score += 10;
  }

  for (const tok of keyProfile.backTokens) {
    if (candidateProfile.backTokens.has(tok)) score += 14;
    if (candidateProfile.frontTokens.has(tok)) score += 10;
  }

  for (const stem of keyProfile.stems) {
    if (candidateProfile.stems.has(stem)) score += 6;
  }

  for (const cluster of keyProfile.clusters) {
    if (candidateProfile.clusters.has(cluster)) score += 32;
  }

  if (keyProfile.deckId && candidateProfile.deckId && keyProfile.deckId === candidateProfile.deckId) {
    score += 12;
  } else if (
    keyProfile.folderId &&
    candidateProfile.folderId &&
    keyProfile.folderId === candidateProfile.folderId
  ) {
    score += 5;
  }

  // Slight length-band preference so distractors look comparably plausible
  const lenRatio =
    Math.min(keyCard.back.trim().length, candidate.back.trim().length) /
    Math.max(1, Math.max(keyCard.back.trim().length, candidate.back.trim().length));
  if (score > 0 && lenRatio >= 0.45) {
    score += 3;
  }

  return score;
}

/**
 * Generates a one-line teaching explanation for why a tapped distractor does not match.
 */
export function buildWrongTapTeachingNote(
  pickedOption: Pick<BounceMatchOption, 'front' | 'text'>,
  round: Pick<BounceMatchRound, 'keyTerm' | 'correctAnswer'>,
): string {
  const clean = (raw: string) => raw.trim().replace(/\s+/g, ' ');
  const pickedFront = clean(pickedOption.front);
  const keyTerm = clean(round.keyTerm);
  const fullAnswer = clean(round.correctAnswer);

  if (norm(pickedFront) !== norm(keyTerm)) {
    return `Not "${keyTerm}": that card defines "${pickedFront}". Match the definition for "${keyTerm}": ${fullAnswer}`;
  }
  return `Not a match for "${keyTerm}": the right definition is "${fullAnswer}".`;
}

/**
 * Generates a Bounce Match round from the selected deck's cards.
 * - Supports 4, 6 (default caller), or 8 options cleanly.
 * - Prioritizes same-topic / same-chapter near-miss distractors first, falling back to
 *   the wider deck only when fewer than needed same-topic candidates exist.
 * - Excludes previously asked key cards/terms when supplied so a session never repeats terms.
 */
export function generateBounceMatchRound(
  cards: SRSCard[],
  roundNumber = 1,
  previousKeyCardIdOrOptions?: string | GenerateBounceRoundOptions,
): BounceMatchRound | null {
  const opts: GenerateBounceRoundOptions =
    typeof previousKeyCardIdOrOptions === 'string'
      ? { previousKeyCardId: previousKeyCardIdOrOptions }
      : previousKeyCardIdOrOptions ?? {};

  const optionCount = normalizeBounceMatchOptionCount(opts.optionCount ?? 4);
  const distractorCountNeeded = optionCount - 1;
  const eligible = getEligibleCards(cards);
  if (eligible.length < optionCount) return null;
  if (getDistinctEligibleBacksCount(eligible) < optionCount) return null;

  const excludedCardIds = new Set(opts.excludedKeyCardIds ?? []);
  const excludedTerms = new Set(Array.from(opts.excludedKeyTerms ?? [], norm));

  const cardDeckMap = new Map<string, { deckId: string; folderId?: string }>();
  if (opts.decks) {
    for (const d of opts.decks) {
      for (const c of d.cards) {
        cardDeckMap.set(c.id, { deckId: d.id, folderId: d.folderId });
      }
    }
  }

  const profiles = new Map<string, CardTopicProfile>();
  for (const c of eligible) {
    profiles.set(c.id, buildTopicProfile(c, cardDeckMap.get(c.id)));
  }

  const unusedPool = shuffle(
    eligible.filter((c) => !excludedCardIds.has(c.id) && !excludedTerms.has(norm(c.front))),
  );
  const fallbackNoPrev = shuffle(
    eligible.filter((c) => c.id !== opts.previousKeyCardId && !unusedPool.includes(c)),
  );
  const fallbackPrev = eligible.filter((c) => c.id === opts.previousKeyCardId);

  // If session exclusion was supplied and all unused cards are exhausted, only pick from unusedPool
  const strictSessionDeDup =
    opts.excludedKeyCardIds !== undefined || opts.excludedKeyTerms !== undefined;
  const candidates = strictSessionDeDup
    ? unusedPool
    : [...unusedPool, ...fallbackNoPrev, ...fallbackPrev];

  for (const keyCard of candidates) {
    const keyFrontNorm = norm(keyCard.front);
    const correctBackTrimmed = keyCard.back.trim();
    const correctBackNorm = norm(correctBackTrimmed);
    const keyProfile = profiles.get(keyCard.id)!;

    // Rank all other eligible cards by topical proximity with slight jitter within similar scores
    const scoredCandidates = shuffle(eligible)
      .filter((other) => other.id !== keyCard.id && norm(other.back) !== correctBackNorm)
      .map((other) => {
        const relevance = scoreDistractorSimilarity(
          keyProfile,
          profiles.get(other.id)!,
          keyCard,
          other,
        );
        return {
          card: other,
          relevance,
          sortKey: relevance + Math.random() * 0.8,
        };
      })
      .sort((a, b) => b.sortKey - a.sortKey);

    const usedTexts = new Set<string>([correctBackNorm]);
    const distractors: Array<{ card: SRSCard; relevance: number }> = [];

    // Pass 1: avoid echoing key term verbatim, picking top same-topic candidates first
    for (const entry of scoredCandidates) {
      const otherBackNorm = norm(entry.card.back);
      if (usedTexts.has(otherBackNorm)) continue;
      if (otherBackNorm === keyFrontNorm) continue;

      usedTexts.add(otherBackNorm);
      distractors.push({ card: entry.card, relevance: entry.relevance });
      if (distractors.length === distractorCountNeeded) break;
    }

    // Pass 2: fallback allowing echo backs only if still short
    if (distractors.length < distractorCountNeeded) {
      for (const entry of scoredCandidates) {
        const otherBackNorm = norm(entry.card.back);
        if (usedTexts.has(otherBackNorm)) continue;
        usedTexts.add(otherBackNorm);
        distractors.push({ card: entry.card, relevance: entry.relevance });
        if (distractors.length === distractorCountNeeded) break;
      }
    }

    if (distractors.length === distractorCountNeeded) {
      const correctOptionId = `opt-${roundNumber}-${keyCard.id}`;
      const options: BounceMatchOption[] = shuffle([
        {
          id: correctOptionId,
          cardId: keyCard.id,
          front: keyCard.front.trim(),
          text: correctBackTrimmed,
          isCorrect: true,
        },
        ...distractors.map(({ card, relevance }, idx) => ({
          id: `opt-${roundNumber}-${card.id}-${idx}`,
          cardId: card.id,
          front: card.front.trim(),
          text: card.back.trim(),
          isCorrect: false,
          relevanceScore: relevance,
        })),
      ]);

      return {
        id: `bouncematch-round-${roundNumber}-${options.length}-${keyCard.id}`,
        roundNumber,
        keyCardId: keyCard.id,
        keyTerm: keyCard.front.trim(),
        correctOptionId,
        correctAnswer: correctBackTrimmed,
        options,
      };
    }
  }

  return null;
}

/**
 * Computes responsive option card dimensions inside the play area for 4, 6, or 8 options.
 * Enlarges cards at 4 and 6 options to fill desktop arenas well while sizing 8 options down
 * (~200px wide on desktop) with plenty of room for 4-5 wrapped lines and >=44px mobile touch targets.
 */
export function computeOptionDimensions(
  arenaWidth: number,
  arenaHeight: number,
  optionCount: BounceMatchOptionCount = 4,
): { width: number; height: number } {
  const safeW = Math.max(200, arenaWidth);
  const safeH = Math.max(200, arenaHeight);

  const isMobileWidth = safeW < 520;
  const cols =
    optionCount === 4
      ? 2
      : optionCount === 6
        ? isMobileWidth
          ? 2
          : 3
        : safeW < 640
          ? 2
          : safeW < 840
            ? 3
            : 4;
  const rows = Math.ceil(optionCount / cols);

  const padMarginX = cols * 14 + 16;
  const padMarginY = rows * 12 + 16;
  const maxFittingWidth = Math.max(44, Math.floor((safeW - padMarginX) / cols));
  const maxFittingHeight = Math.max(44, Math.floor((safeH - padMarginY) / rows));

  let targetWidth: number;
  let targetHeight: number;

  if (optionCount === 4) {
    targetWidth = isMobileWidth
      ? Math.max(126, Math.min(228, Math.floor((safeW - 52) * 0.43)))
      : Math.max(132, Math.min(340, Math.floor((safeW - 44) * 0.44)));
    targetHeight = isMobileWidth
      ? Math.max(84, Math.min(168, Math.floor((safeH - 40) * 0.34)))
      : Math.max(92, Math.min(184, Math.floor((safeH - 36) * 0.36)));
  } else if (optionCount === 6) {
    targetWidth = isMobileWidth
      ? Math.max(122, Math.min(220, Math.floor((safeW - 52) * 0.43)))
      : Math.max(176, Math.min(312, Math.floor((safeW - 56) * 0.3)));
    targetHeight = isMobileWidth
      ? Math.max(72, Math.min(138, Math.floor((safeH - 44) * 0.28)))
      : Math.max(106, Math.min(192, Math.floor((safeH - 40) * 0.38)));
  } else {
    // 8 options: ~200px wide on desktop with room for full wrapped definitions
    targetWidth = isMobileWidth
      ? Math.max(118, Math.min(196, Math.floor((safeW - 52) * 0.43)))
      : Math.max(172, Math.min(216, Math.floor((safeW - 64) / cols)));
    targetHeight = isMobileWidth
      ? Math.max(60, Math.min(112, Math.floor((safeH - 48) * 0.22)))
      : rows >= 4
        ? Math.max(62, Math.min(132, Math.floor((safeH - 40) * 0.23)))
        : Math.max(114, Math.min(176, Math.floor((safeH - 44) * 0.38)));
  }

  return {
    width: Math.max(44, Math.min(targetWidth, maxFittingWidth)),
    height: Math.max(44, Math.min(targetHeight, maxFittingHeight)),
  };
}

/**
 * Adds a small randomized angular deflection after a wall or card bounce while
 * preserving travel speed, post-bounce direction signs, and avoiding flat axis loops.
 */
function scatterBounceVelocity(vx: number, vy: number, speed: number): { vx: number; vy: number } {
  const sx = vx === 0 ? 1 : Math.sign(vx);
  const sy = vy === 0 ? 1 : Math.sign(vy);
  const baseTheta = Math.atan2(Math.abs(vy), Math.abs(vx));
  const delta = (Math.random() - 0.5) * 0.44;
  const minTheta = 0.3;
  const maxTheta = Math.PI / 2 - 0.3;
  const theta = Math.max(minTheta, Math.min(maxTheta, baseTheta + delta));
  return {
    vx: sx * Math.cos(theta) * speed,
    vy: sy * Math.sin(theta) * speed,
  };
}

function getOptionAnchors(
  arenaWidth: number,
  optionCount: BounceMatchOptionCount,
): Array<[number, number]> {
  const isMobileWidth = arenaWidth < 520;
  if (optionCount === 4) {
    return [
      [0.14, 0.14],
      [0.86, 0.16],
      [0.16, 0.84],
      [0.84, 0.86],
    ];
  }
  if (optionCount === 6) {
    return isMobileWidth
      ? [
          [0.08, 0.08],
          [0.92, 0.1],
          [0.1, 0.5],
          [0.9, 0.52],
          [0.08, 0.92],
          [0.92, 0.9],
        ]
      : [
          [0.08, 0.14],
          [0.5, 0.12],
          [0.92, 0.16],
          [0.1, 0.86],
          [0.52, 0.88],
          [0.9, 0.84],
        ];
  }
  return isMobileWidth
    ? [
        [0.06, 0.04],
        [0.94, 0.06],
        [0.08, 0.35],
        [0.92, 0.37],
        [0.06, 0.66],
        [0.94, 0.68],
        [0.08, 0.96],
        [0.92, 0.94],
      ]
    : [
        [0.04, 0.14],
        [0.35, 0.12],
        [0.66, 0.16],
        [0.96, 0.14],
        [0.06, 0.86],
        [0.36, 0.88],
        [0.65, 0.84],
        [0.94, 0.86],
      ];
}

function pushApart1D(
  posA: number,
  posB: number,
  maxA: number,
  maxB: number,
  minBound: number,
  sign: number,
  amount: number,
): [number, number] {
  const half = amount / 2;
  let nextA = Math.max(minBound, Math.min(maxA, posA - half * sign));
  let nextB = Math.max(minBound, Math.min(maxB, posB + half * sign));
  const moved = (nextB - posB) * sign + (posA - nextA) * sign;
  const remaining = amount - moved;
  if (remaining > 0.01) {
    nextB = Math.max(minBound, Math.min(maxB, nextB + remaining * sign));
    const movedAfterB = (nextB - posB) * sign + (posA - nextA) * sign;
    const leftover = amount - movedAfterB;
    if (leftover > 0.01) {
      nextA = Math.max(minBound, Math.min(maxA, nextA - leftover * sign));
    }
  }
  return [nextA, nextB];
}

/**
 * Places 4, 6, or 8 option bodies across non-overlapping anchors inside the play area
 * with distinct speeds and angles so they never move in lockstep.
 */
export function createInitialBodies(
  options: BounceMatchOption[],
  arenaWidth: number,
  arenaHeight: number,
  padding = 0,
): BounceBody[] {
  const optionCount: BounceMatchOptionCount =
    options.length >= 7 ? 8 : options.length >= 5 ? 6 : 4;
  const { width, height } = computeOptionDimensions(arenaWidth, arenaHeight, optionCount);
  const maxX = Math.max(padding, arenaWidth - width - padding);
  const maxY = Math.max(padding, arenaHeight - height - padding);
  const anchors = getOptionAnchors(arenaWidth, optionCount);

  // Brisk distinct speeds (px/s) and randomized per-quadrant launch angles
  const speeds = [68, 76, 84, 92, 72, 80, 88, 96];
  const baseAnglesDeg = [31, 143, 217, 323, 62, 118, 244, 296];
  const speedOffset = Math.floor(Math.random() * speeds.length);

  const bodies: BounceBody[] = options.map((opt, idx) => {
    const [fx, fy] = anchors[idx % anchors.length];
    const x = Math.max(padding, Math.min(maxX, padding + (maxX - padding) * fx));
    const y = Math.max(padding, Math.min(maxY, padding + (maxY - padding) * fy));
    const speed = speeds[(idx + speedOffset) % speeds.length];
    const angleJitterDeg = (Math.random() - 0.5) * 24;
    const angleRad = ((baseAnglesDeg[idx % baseAnglesDeg.length] + angleJitterDeg) * Math.PI) / 180;

    return {
      id: opt.id,
      x,
      y,
      vx: Math.cos(angleRad) * speed,
      vy: Math.sin(angleRad) * speed,
      speed,
      width,
      height,
    };
  });

  return stepBouncePhysics(bodies, arenaWidth, arenaHeight, 0, 0, padding);
}

/**
 * Recomputes body sizes on arena resize while clamping positions inside new bounds,
 * respreading options when expanding from a narrow mobile box to desktop width.
 */
export function resizeBodies(
  bodies: BounceBody[],
  arenaWidth: number,
  arenaHeight: number,
  padding = 0,
): BounceBody[] {
  const optionCount: BounceMatchOptionCount =
    bodies.length >= 7 ? 8 : bodies.length >= 5 ? 6 : 4;
  const { width, height } = computeOptionDimensions(arenaWidth, arenaHeight, optionCount);
  const maxX = Math.max(padding, arenaWidth - width - padding);
  const maxY = Math.max(padding, arenaHeight - height - padding);
  const maxRight = bodies.reduce((acc, b) => Math.max(acc, b.x + b.width), 0);
  const needsDesktopRespread = arenaWidth >= 520 && bodies.length > 0 && maxRight < arenaWidth * 0.65;
  const anchors = needsDesktopRespread ? getOptionAnchors(arenaWidth, optionCount) : null;

  const resized = bodies.map((b, idx) => {
    if (anchors) {
      const [fx, fy] = anchors[idx % anchors.length];
      return {
        ...b,
        width,
        height,
        x: Math.max(padding, Math.min(maxX, padding + (maxX - padding) * fx)),
        y: Math.max(padding, Math.min(maxY, padding + (maxY - padding) * fy)),
      };
    }
    return {
      ...b,
      width,
      height,
      x: Math.max(padding, Math.min(maxX, b.x)),
      y: Math.max(padding, Math.min(maxY, b.y)),
    };
  });
  return stepBouncePhysics(resized, arenaWidth, arenaHeight, 0, 0, padding);
}

/**
 * Advances all bodies by dtSec, rebounds off walls upon exact contact, and separates any
 * overlapping pairs when cards touch so all options remain readable and inside the play area.
 */
export function stepBouncePhysics(
  bodies: BounceBody[],
  arenaWidth: number,
  arenaHeight: number,
  dtSec: number,
  gap = 0,
  padding = 0,
): BounceBody[] {
  const dt = Math.max(0, Math.min(dtSec, 0.05));
  const next: BounceBody[] = bodies.map((b) => {
    let x = b.x + b.vx * dt;
    let y = b.y + b.vy * dt;
    let vx = b.vx;
    let vy = b.vy;
    let hitWall = false;

    const maxX = Math.max(padding, arenaWidth - b.width - padding);
    const maxY = Math.max(padding, arenaHeight - b.height - padding);

    if (x <= padding) {
      if (dt > 0 && vx < 0) hitWall = true;
      x = padding;
      vx = Math.abs(vx);
    } else if (x >= maxX) {
      if (dt > 0 && vx > 0) hitWall = true;
      x = maxX;
      vx = -Math.abs(vx);
    }

    if (y <= padding) {
      if (dt > 0 && vy < 0) hitWall = true;
      y = padding;
      vy = Math.abs(vy);
    } else if (y >= maxY) {
      if (dt > 0 && vy > 0) hitWall = true;
      y = maxY;
      vy = -Math.abs(vy);
    }

    if (hitWall) {
      const scattered = scatterBounceVelocity(vx, vy, b.speed);
      vx = scattered.vx;
      vy = scattered.vy;
    }

    return { ...b, x, y, vx, vy };
  });

  // Iterative pairwise AABB separation with wall-aware redistribution & mid-loop jam escape
  const iterations = 24;
  for (let pass = 0; pass < iterations; pass++) {
    let anyAdjusted = false;

    for (let i = 0; i < next.length; i++) {
      for (let j = i + 1; j < next.length; j++) {
        const a = next[i];
        const b = next[j];

        const axCenter = a.x + a.width / 2;
        const ayCenter = a.y + a.height / 2;
        const bxCenter = b.x + b.width / 2;
        const byCenter = b.y + b.height / 2;

        const dx = bxCenter - axCenter;
        const dy = byCenter - ayCenter;

        const minSepX = (a.width + b.width) / 2 + gap;
        const minSepY = (a.height + b.height) / 2 + gap;

        const overlapX = minSepX - Math.abs(dx);
        const overlapY = minSepY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          anyAdjusted = true;
          const signX = dx === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dx);
          const signY = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
          const maxXa = Math.max(padding, arenaWidth - a.width - padding);
          const maxXb = Math.max(padding, arenaWidth - b.width - padding);
          const maxYa = Math.max(padding, arenaHeight - a.height - padding);
          const maxYb = Math.max(padding, arenaHeight - b.height - padding);

          // Use least penetration first; only flip axis mid-loop (passes 6..11) so late passes converge cleanly
          const separateOnX =
            pass >= 6 && pass < 12 && pass % 2 === 1 ? !(overlapX < overlapY) : overlapX < overlapY;
          if (separateOnX) {
            [a.x, b.x] = pushApart1D(a.x, b.x, maxXa, maxXb, padding, signX, overlapX + 0.05);
            const resolvedSepX = Math.abs((b.x + b.width / 2) - (a.x + a.width / 2));
            if (resolvedSepX < minSepX - 0.1) {
              [a.y, b.y] = pushApart1D(a.y, b.y, maxYa, maxYb, padding, signY, overlapY + 0.05);
            }

            // Bounce horizontally upon collision and scatter angle organically
            if (dt > 0 && (a.vx - b.vx) * signX > 0) {
              const newAx = -Math.abs(a.vx) * signX;
              const newBx = Math.abs(b.vx) * signX;
              const normA = scatterBounceVelocity(newAx, a.vy, a.speed);
              const normB = scatterBounceVelocity(newBx, b.vy, b.speed);
              a.vx = normA.vx;
              a.vy = normA.vy;
              b.vx = normB.vx;
              b.vy = normB.vy;
            }
          } else {
            [a.y, b.y] = pushApart1D(a.y, b.y, maxYa, maxYb, padding, signY, overlapY + 0.05);
            const resolvedSepY = Math.abs((b.y + b.height / 2) - (a.y + a.height / 2));
            if (resolvedSepY < minSepY - 0.1) {
              [a.x, b.x] = pushApart1D(a.x, b.x, maxXa, maxXb, padding, signX, overlapX + 0.05);
            }

            // Bounce vertically upon collision and scatter angle organically
            if (dt > 0 && (a.vy - b.vy) * signY > 0) {
              const newAy = -Math.abs(a.vy) * signY;
              const newBy = Math.abs(b.vy) * signY;
              const normA = scatterBounceVelocity(a.vx, newAy, a.speed);
              const normB = scatterBounceVelocity(b.vx, newBy, b.speed);
              a.vx = normA.vx;
              a.vy = normA.vy;
              b.vx = normB.vx;
              b.vy = normB.vy;
            }
          }
        }
      }
    }

    // Clamp every body strictly within arena wall bounds after separation
    for (const body of next) {
      const maxX = Math.max(padding, arenaWidth - body.width - padding);
      const maxY = Math.max(padding, arenaHeight - body.height - padding);
      if (body.x < padding) {
        body.x = padding;
        body.vx = Math.abs(body.vx);
      } else if (body.x > maxX) {
        body.x = maxX;
        body.vx = -Math.abs(body.vx);
      }
      if (body.y < padding) {
        body.y = padding;
        body.vy = Math.abs(body.vy);
      } else if (body.y > maxY) {
        body.y = maxY;
        body.vy = -Math.abs(body.vy);
      }
    }

    if (!anyAdjusted) break;
  }

  return next;
}
