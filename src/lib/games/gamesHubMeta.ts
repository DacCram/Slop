/**
 * src/lib/games/gamesHubMeta.ts
 * Personal-best aggregation across all 7 arcade games and deterministic
 * daily mini-quest generation for GamesHubModal.
 */

import type { Deck } from '../../types';
import { srsToday } from '../date';
import { readSetting } from '../repo';
import { loadRoadsterHighScore } from '../roadsterGame';
import { loadSilverSurferHighScore } from '../../games/silver-surfer/meta';
import { loadBounceMatchHighScore } from './bounceMatch';
import { getBestTypeRushScore } from './typeRush';

export type GamesHubGameId =
  | 'blocks'
  | 'roadster'
  | 'falling'
  | 'match'
  | 'typerush'
  | 'bouncematch'
  | 'silversurfer';

export interface GamePersonalBest {
  gameId: GamesHubGameId;
  raw: number;
  formatted: string | null;
}

export interface DailyMiniQuest {
  id: string;
  dateStr: string;
  gameId: GamesHubGameId;
  gameName: string;
  title: string;
  description: string;
  targetLabel: string;
  currentLabel: string;
  progressRatio: number;
  completed: boolean;
}

const FALLING_HIGH_SCORE_KEY = 'recall.falling.highScore';
const BLOCKS_GLOBAL_HIGH_SCORE_KEY = 'recall_blocks_high_score_global';

interface QuestTemplate {
  id: string;
  gameId: GamesHubGameId;
  gameName: string;
  title: string;
  description: string;
  targetValue: number;
  targetLabel: string;
  mode: 'min-score' | 'max-time-ms';
  unitLabel?: string;
}

const DAILY_QUEST_TEMPLATES: readonly QuestTemplate[] = [
  {
    id: 'quest-roadster',
    gameId: 'roadster',
    gameName: 'Roadster',
    title: 'Roadster: Reach 15+ hops',
    description: 'Cross 15 or more cyber-highway lanes in a single Roadster run.',
    targetValue: 15,
    targetLabel: '15 hops',
    mode: 'min-score',
    unitLabel: 'hops',
  },
  {
    id: 'quest-match',
    gameId: 'match',
    gameName: 'Match',
    title: 'Match: Clear in under 45.0s',
    description: 'Pair all terms and definitions on the scatter grid in 45.0s or faster.',
    targetValue: 45_000,
    targetLabel: '45.0s',
    mode: 'max-time-ms',
  },
  {
    id: 'quest-blocks',
    gameId: 'blocks',
    gameName: 'Blocks',
    title: 'Blocks: Score 120+ pts',
    description: 'Place polyomino shapes and clear lines on the 8x8 grid to hit 120 pts.',
    targetValue: 120,
    targetLabel: '120 pts',
    mode: 'min-score',
    unitLabel: 'pts',
  },
  {
    id: 'quest-falling',
    gameId: 'falling',
    gameName: 'Falling Terms',
    title: 'Falling Terms: Score 100+ pts',
    description: 'Intercept descending vocabulary capsules to reach 100+ pts.',
    targetValue: 100,
    targetLabel: '100 pts',
    mode: 'min-score',
    unitLabel: 'pts',
  },
  {
    id: 'quest-typerush',
    gameId: 'typerush',
    gameName: 'Type Rush',
    title: 'Type Rush: Score 120+ pts',
    description: 'Type matching terms rapidly before definitions land to score 120+ pts.',
    targetValue: 120,
    targetLabel: '120 pts',
    mode: 'min-score',
    unitLabel: 'pts',
  },
  {
    id: 'quest-bouncematch',
    gameId: 'bouncematch',
    gameName: 'Bounce Match',
    title: 'Bounce Match: Score 500+ pts',
    description: 'Chain first-try answers on bouncing cards to score 500+ pts.',
    targetValue: 500,
    targetLabel: '500 pts',
    mode: 'min-score',
    unitLabel: 'pts',
  },
  {
    id: 'quest-silversurfer',
    gameId: 'silversurfer',
    gameName: 'Silver Surfer',
    title: 'Silver Surfer: Score 300+ pts',
    description: 'Thread freeway traffic and catch big air to reach 300+ pts.',
    targetValue: 300,
    targetLabel: '300 pts',
    mode: 'min-score',
    unitLabel: 'pts',
  },
];

function parsePositiveInt(raw: string | null | undefined): number {
  if (!raw) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function readMaxPositiveInt(key: string): number {
  return parsePositiveInt(readSetting(key));
}

function extractMatchTimesMs(rawJson: string | null | undefined): number[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const times: number[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as { ms?: unknown; timeMs?: unknown };
      const candidate =
        typeof obj.ms === 'number'
          ? obj.ms
          : typeof obj.timeMs === 'number'
            ? obj.timeMs
            : NaN;
      if (Number.isFinite(candidate) && candidate > 0) {
        times.push(candidate);
      }
    }
    return times;
  } catch {
    return [];
  }
}

function getScopedPoolIds(decks: Deck[], sourceKey: string): string[] {
  const poolIds = new Set<string>(['all']);
  if (sourceKey.startsWith('deck:')) {
    const deckId = sourceKey.slice(5).trim();
    if (deckId) poolIds.add(deckId);
  } else if (sourceKey.startsWith('folder:')) {
    const folderId = sourceKey.trim();
    if (folderId) poolIds.add(folderId);
  }
  for (const deck of decks) {
    if (deck.id) poolIds.add(deck.id);
  }
  return Array.from(poolIds);
}

function loadBlocksBest(decks: Deck[], sourceKey: string): GamePersonalBest {
  const keys = new Set<string>([BLOCKS_GLOBAL_HIGH_SCORE_KEY]);
  for (const poolId of getScopedPoolIds(decks, sourceKey)) {
    keys.add(`recall_blocks_high_score_${poolId}`);
  }
  let best = 0;
  for (const key of keys) {
    best = Math.max(best, readMaxPositiveInt(key));
  }
  return {
    gameId: 'blocks',
    raw: best,
    formatted: best > 0 ? `${best.toLocaleString()} pts` : null,
  };
}

function loadRoadsterBest(): GamePersonalBest {
  const best = Math.max(0, Math.floor(loadRoadsterHighScore()));
  return {
    gameId: 'roadster',
    raw: best,
    formatted: best > 0 ? `${best} hops` : null,
  };
}

function loadFallingBest(): GamePersonalBest {
  const best = readMaxPositiveInt(FALLING_HIGH_SCORE_KEY);
  return {
    gameId: 'falling',
    raw: best,
    formatted: best > 0 ? `${best.toLocaleString()} pts` : null,
  };
}

function loadMatchBest(decks: Deck[], sourceKey: string): GamePersonalBest {
  const times: number[] = [];

  for (const poolId of getScopedPoolIds(decks, sourceKey)) {
    const key = `recall.match.scores.${poolId}`;
    const fromRepo = readSetting(key);
    times.push(...extractMatchTimesMs(fromRepo));
  }

  for (const entry of decks.flatMap((d) => d.matchScores ?? [])) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as { ms?: unknown; timeMs?: unknown };
    const candidate =
      typeof obj.ms === 'number'
        ? obj.ms
        : typeof obj.timeMs === 'number'
          ? obj.timeMs
          : NaN;
    if (Number.isFinite(candidate) && candidate > 0) {
      times.push(candidate);
    }
  }

  if (times.length === 0) {
    return { gameId: 'match', raw: 0, formatted: null };
  }

  const bestMs = Math.min(...times);
  return {
    gameId: 'match',
    raw: bestMs,
    formatted: `${(bestMs / 1000).toFixed(1)}s`,
  };
}

function loadTypeRushBest(): GamePersonalBest {
  const best = Math.max(0, Math.floor(getBestTypeRushScore()));
  return {
    gameId: 'typerush',
    raw: best,
    formatted: best > 0 ? `${best.toLocaleString()} pts` : null,
  };
}

function loadBounceMatchBest(): GamePersonalBest {
  const best = Math.max(0, Math.floor(loadBounceMatchHighScore()));
  return {
    gameId: 'bouncematch',
    raw: best,
    formatted: best > 0 ? `${best.toLocaleString()} pts` : null,
  };
}

function loadSilverSurferBest(decks: Deck[], sourceKey: string): GamePersonalBest {
  let best = readMaxPositiveInt('recall.silversurfer.highScore');
  for (const poolId of getScopedPoolIds(decks, sourceKey)) {
    best = Math.max(best, loadSilverSurferHighScore(poolId));
    best = Math.max(best, parsePositiveInt(readSetting(`recall.silversurfer.highScore.${poolId}`)));
  }
  return {
    gameId: 'silversurfer',
    raw: best,
    formatted: best > 0 ? `${best.toLocaleString()} pts` : null,
  };
}

/**
 * Loads personal-best records across all 7 Games Hub modes.
 */
export function loadAllGamePersonalBests(
  decks: Deck[],
  sourceKey: string,
): Record<GamesHubGameId, GamePersonalBest> {
  return {
    blocks: loadBlocksBest(decks, sourceKey),
    roadster: loadRoadsterBest(),
    falling: loadFallingBest(),
    match: loadMatchBest(decks, sourceKey),
    typerush: loadTypeRushBest(),
    bouncematch: loadBounceMatchBest(),
    silversurfer: loadSilverSurferBest(decks, sourceKey),
  };
}

function hashDateStr(dateStr: string): number {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Deterministically picks the daily arcade mini-quest for `dateStr` (defaulting to today)
 * and evaluates live progress against current personal bests.
 */
export function getDailyMiniQuest(
  decks: Deck[],
  sourceKey: string,
  dateStr?: string,
): DailyMiniQuest {
  const resolvedDate = dateStr && dateStr.trim() ? dateStr.trim() : srsToday();
  const idx = hashDateStr(resolvedDate) % DAILY_QUEST_TEMPLATES.length;
  const template = DAILY_QUEST_TEMPLATES[idx];
  const bests = loadAllGamePersonalBests(decks, sourceKey);
  const best = bests[template.gameId];

  if (template.mode === 'max-time-ms') {
    const completed = best.raw > 0 && best.raw <= template.targetValue;
    const progressRatio =
      best.raw <= 0 ? 0 : Math.max(0, Math.min(1, template.targetValue / best.raw));
    return {
      id: `${template.id}-${resolvedDate}`,
      dateStr: resolvedDate,
      gameId: template.gameId,
      gameName: template.gameName,
      title: template.title,
      description: template.description,
      targetLabel: template.targetLabel,
      currentLabel: best.formatted ?? 'No record',
      progressRatio,
      completed,
    };
  }

  const completed = best.raw >= template.targetValue;
  const progressRatio = Math.max(0, Math.min(1, best.raw / template.targetValue));
  const currentLabel = best.formatted ?? `0 ${template.unitLabel ?? 'pts'}`;

  return {
    id: `${template.id}-${resolvedDate}`,
    dateStr: resolvedDate,
    gameId: template.gameId,
    gameName: template.gameName,
    title: template.title,
    description: template.description,
    targetLabel: template.targetLabel,
    currentLabel,
    progressRatio,
    completed,
  };
}
