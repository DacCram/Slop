// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Deck } from '../../types';
import { writeSetting } from '../repo';
import { saveRoadsterHighScore } from '../roadsterGame';
import { saveSilverSurferHighScore } from '../../games/silver-surfer/meta';
import { saveBounceMatchHighScore } from './bounceMatch';
import { BEST_SCORE_KEY, saveBestTypeRushScore } from './typeRush';
import {
  getDailyMiniQuest,
  loadAllGamePersonalBests,
  type GamesHubGameId,
} from './gamesHubMeta';

const ALL_GAME_IDS: GamesHubGameId[] = [
  'blocks',
  'roadster',
  'falling',
  'match',
  'typerush',
  'bouncematch',
  'silversurfer',
];

function makeMockDeck(overrides: Partial<Deck> = {}): Deck {
  return {
    id: 'deck-1',
    name: 'Accounting 101',
    folderId: 'folder-1',
    createdAt: 1000,
    updatedAt: 1000,
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: { date: '2026-11-20', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    cards: [],
    ...overrides,
  };
}

describe('gamesHubMeta', () => {
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      // Ignore storage clear errors
    }
    writeSetting('recall_blocks_high_score_global', null);
    writeSetting('recall_blocks_high_score_all', null);
    writeSetting('recall_blocks_high_score_deck-1', null);
    writeSetting('recall.roadster.highScore', null);
    writeSetting('recall.falling.highScore', null);
    writeSetting('recall.match.scores.all', null);
    writeSetting('recall.match.scores.deck-1', null);
    writeSetting(BEST_SCORE_KEY, null);
    writeSetting('recall.bounceMatch.highScore', null);
    writeSetting('recall.silversurfer.highScore', null);
    writeSetting('recall.silversurfer.highScore.all', null);
    writeSetting('recall.silversurfer.highScore.deck-1', null);
  });

  it('returns null formatted records when no personal bests are saved', () => {
    const deck = makeMockDeck();
    const bests = loadAllGamePersonalBests([deck], 'all');

    for (const gameId of ALL_GAME_IDS) {
      expect(bests[gameId]).toEqual({
        gameId,
        raw: 0,
        formatted: null,
      });
    }
  });

  it('aggregates and formats personal bests across all 7 games', () => {
    writeSetting('recall_blocks_high_score_deck-1', '240');
    saveRoadsterHighScore(19);
    writeSetting('recall.falling.highScore', '155');
    writeSetting(
      'recall.match.scores.deck-1',
      JSON.stringify([{ ms: 38200 }, { ms: 24500 }]),
    );
    saveBestTypeRushScore(185);
    saveBounceMatchHighScore(640);
    saveSilverSurferHighScore(420, 'deck-1');

    const deck = makeMockDeck({
      matchScores: [{ ms: 29100, at: 1000, pairs: 6 }],
    });

    const bests = loadAllGamePersonalBests([deck], 'deck:deck-1');

    expect(bests.blocks).toEqual({
      gameId: 'blocks',
      raw: 240,
      formatted: '240 pts',
    });
    expect(bests.roadster).toEqual({
      gameId: 'roadster',
      raw: 19,
      formatted: '19 hops',
    });
    expect(bests.falling).toEqual({
      gameId: 'falling',
      raw: 155,
      formatted: '155 pts',
    });
    expect(bests.match).toEqual({
      gameId: 'match',
      raw: 24500,
      formatted: '24.5s',
    });
    expect(bests.typerush).toEqual({
      gameId: 'typerush',
      raw: 185,
      formatted: '185 pts',
    });
    expect(bests.bouncematch).toEqual({
      gameId: 'bouncematch',
      raw: 640,
      formatted: '640 pts',
    });
    expect(bests.silversurfer).toEqual({
      gameId: 'silversurfer',
      raw: 420,
      formatted: '420 pts',
    });
  });

  it('deterministically generates daily mini-quest and tracks progress and completion', () => {
    const deck = makeMockDeck();
    const q1 = getDailyMiniQuest([deck], 'all', '2026-11-20');
    const q2 = getDailyMiniQuest([deck], 'all', '2026-11-20');
    expect(q1).toEqual(q2);
    expect(q1.completed).toBe(false);
    expect(q1.progressRatio).toBe(0);

    // Populate high scores exceeding every template threshold so any selected quest completes
    writeSetting('recall_blocks_high_score_global', '500');
    saveRoadsterHighScore(40);
    writeSetting('recall.falling.highScore', '500');
    writeSetting('recall.match.scores.all', JSON.stringify([{ ms: 18000 }]));
    saveBestTypeRushScore(400);
    saveBounceMatchHighScore(900);
    saveSilverSurferHighScore(800, 'all');

    const completedQuest = getDailyMiniQuest([deck], 'all', '2026-11-20');
    expect(completedQuest.completed).toBe(true);
    expect(completedQuest.progressRatio).toBe(1);
  });
});
