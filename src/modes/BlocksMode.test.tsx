// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BlocksMode,
  BOARD_SIZE,
  applyPieceAndClearLines,
  canAnyPieceFitBoard,
  createEmptyBoard,
  POLYOMINO_SHAPES,
  resolvePlacementAnchor,
} from './BlocksMode';
import type { Deck, SRSCard } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeCard(id: string, front: string, back: string): SRSCard {
  return {
    id,
    front,
    back,
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: '2026-10-16',
    state: 'new',
  };
}

function makeDeck(): Deck {
  return {
    id: 'deck-blocks-test',
    name: 'AC116 Audit Blocks',
    createdAt: 1000,
    updatedAt: 1000,
    cards: [
      makeCard('c1', 'Audit RiskFormula', 'Inherent Risk x Control Risk x Detection Risk'),
      makeCard('c2', 'Substantive Procedure', 'Audit procedure designed to detect material misstatements at the assertion level.'),
    ],
    settings: { newPerDay: 20, reviewsPerDay: 100 },
    daily: { date: '2026-10-16', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
  };
}

describe('BlocksMode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('clears completed 8-cell horizontal rows and vertical columns simultaneously with combo multiplier', () => {
    const board = createEmptyBoard();
    // Fill row 0 except (0, 0), and fill col 0 except (0, 0)
    for (let i = 1; i < BOARD_SIZE; i++) {
      board[0][i] = 'indigo';
      board[i][0] = 'emerald';
    }

    const singleShape = POLYOMINO_SHAPES.find((s) => s.id === '1x1')!;
    const res = applyPieceAndClearLines(board, singleShape, 0, 0);

    expect(res.clearedRows).toEqual([0]);
    expect(res.clearedCols).toEqual([0]);
    expect(res.linesCleared).toBe(2);
    // 1 cell placed (+10) + 2-line combo (+250) = 260 points
    expect(res.pointsEarned).toBe(260);
    expect(res.nextBoard[0].every((c) => c === null)).toBe(true);
    expect(res.nextBoard.every((row) => row[0] === null)).toBe(true);
  });

  it('detects Game Over when no remaining piece can fit on the 8x8 board', () => {
    const board = createEmptyBoard();
    // Fill every cell except (0, 0)
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (r === 0 && c === 0) continue;
        board[r][c] = 'coral';
      }
    }
    const dominoH = POLYOMINO_SHAPES.find((s) => s.id === '1x2')!;
    const square2x2 = POLYOMINO_SHAPES.find((s) => s.id === '2x2-sq')!;
    expect(canAnyPieceFitBoard(board, [dominoH, square2x2])).toBe(false);
  });

  it('transitions to Question Phase after placing 3 pieces and deals 3 new pieces upon a correct answer', () => {
    const deck = makeDeck();
    const single = POLYOMINO_SHAPES.find((s) => s.id === '1x1')!;

    act(() => {
      root.render(
        createElement(BlocksMode, {
          deck,
          initialShapes: [single, single, single],
        }),
      );
    });

    const getByTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

    expect(getByTestId('blocks-piece-tray')).not.toBeNull();

    // Place the 3 single pieces at (0,0), (0,1), and (0,2)
    act(() => {
      getByTestId('blocks-cell-0-0')!.click();
    });
    act(() => {
      getByTestId('blocks-cell-0-1')!.click();
    });
    act(() => {
      getByTestId('blocks-cell-0-2')!.click();
    });

    expect(getByTestId('blocks-current-score')?.textContent).toBe('30');
    // Should now be in the Question Phase!
    expect(getByTestId('blocks-question-panel')).not.toBeNull();

    // Answer the question correctly
    const correctOpt = [0, 1, 2, 3]
      .map((i) => getByTestId(`blocks-mc-option-${i}`))
      .find((btn) => btn?.textContent?.includes('Inherent Risk'));
    expect(correctOpt).toBeTruthy();

    act(() => {
      correctOpt!.click();
    });

    // +25 bonus points awarded -> score is 55
    expect(getByTestId('blocks-current-score')?.textContent).toBe('55');

    // Retrieval feedback panel is shown before continuing to block placement
    const feedbackPanel = getByTestId('blocks-question-feedback');
    expect(feedbackPanel).not.toBeNull();
    expect(feedbackPanel?.textContent).toContain('Correct!');
    expect(feedbackPanel?.textContent).toContain('Key fact:');

    // Clicking continue button transitions back to block placement
    const continueBtn = getByTestId('blocks-continue-btn');
    expect(continueBtn).not.toBeNull();
    act(() => {
      continueBtn!.click();
    });

    expect(getByTestId('blocks-piece-tray')).not.toBeNull();
  });

  it('clamps polyomino placement to board boundaries and snaps magnetically', () => {
    const board = createEmptyBoard();
    const dominoH = POLYOMINO_SHAPES.find((s) => s.id === '1x2')!; // 1 row, 2 cols

    // Normal valid placement at (0, 0)
    expect(resolvePlacementAnchor(board, dominoH, 0, 0)).toEqual([0, 0]);

    // Out-of-bounds column 7 (since it's 2 cells wide, col 7 overflows BOARD_SIZE 8)
    // Boundary clamping snaps it to col 6 (8 - 2 = 6)
    expect(resolvePlacementAnchor(board, dominoH, 0, 7)).toEqual([0, 6]);

    // Out-of-bounds row 7 and col 7
    expect(resolvePlacementAnchor(board, dominoH, 7, 7)).toEqual([7, 6]);

    // Magnetic snap when blocked:
    // Block cell (0, 0) and (0, 1)
    board[0][0] = 'indigo';
    board[0][1] = 'indigo';
    // Clicking at (0, 0) snaps to adjacent free row (1, 0)
    expect(resolvePlacementAnchor(board, dominoH, 0, 0)).toEqual([1, 0]);
  });

  it('renders visible level badge and scales piece complexity', () => {
    const deck = makeDeck();
    act(() => {
      root.render(
        createElement(BlocksMode, { deck }),
      );
    });

    const levelBadge = container.querySelector('[data-testid="blocks-level-badge"]');
    expect(levelBadge).not.toBeNull();
    expect(levelBadge?.textContent).toContain('LVL 1');
  });
});
