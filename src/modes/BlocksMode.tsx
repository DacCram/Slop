import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Grid,
  HelpCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { Confetti } from '../components/Confetti';
import { FormattedCardText } from '../components/FormattedCardText';
import {
  buildMultipleChoiceOptions,
  checkWrittenAnswer,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { speak, ttsSupported } from '../lib/tts';
import { readSetting, writeSetting } from '../lib/repo';
import { cx } from '../lib/util';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';

export const BOARD_SIZE = 8;

export type JewelColor = 'magenta' | 'indigo' | 'coral' | 'emerald';

export interface PolyominoShape {
  id: string;
  name: string;
  /** Offsets [rowOffset, colOffset] relative to anchor (0, 0) */
  cells: Array<[number, number]>;
  color: JewelColor;
}

export interface TrayPiece {
  instanceId: string;
  shape: PolyominoShape;
  placed: boolean;
}

export type BoardGrid = Array<Array<JewelColor | null>>;

export const POLYOMINO_SHAPES: PolyominoShape[] = [
  { id: '1x1', name: 'Single', cells: [[0, 0]], color: 'emerald' },
  { id: '1x2', name: 'Domino H', cells: [[0, 0], [0, 1]], color: 'indigo' },
  { id: '2x1', name: 'Domino V', cells: [[0, 0], [1, 0]], color: 'indigo' },
  { id: '1x3', name: 'Tromino H', cells: [[0, 0], [0, 1], [0, 2]], color: 'magenta' },
  { id: '3x1', name: 'Tromino V', cells: [[0, 0], [1, 0], [2, 0]], color: 'magenta' },
  { id: '1x4', name: 'Tetromino H', cells: [[0, 0], [0, 1], [0, 2], [0, 3]], color: 'coral' },
  { id: '4x1', name: 'Tetromino V', cells: [[0, 0], [1, 0], [2, 0], [3, 0]], color: 'coral' },
  {
    id: '2x2-sq',
    name: 'Square 2x2',
    cells: [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ],
    color: 'emerald',
  },
  {
    id: '2x2-L1',
    name: 'Corner L',
    cells: [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
    color: 'coral',
  },
  {
    id: '2x2-L2',
    name: 'Corner J',
    cells: [
      [0, 0],
      [0, 1],
      [1, 0],
    ],
    color: 'indigo',
  },
  {
    id: '3x3-corner',
    name: 'Big Corner',
    cells: [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
      [2, 2],
    ],
    color: 'magenta',
  },
  {
    id: 't-small',
    name: 'T-Block',
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 1],
    ],
    color: 'emerald',
  },
  {
    id: 'z-small',
    name: 'Z-Block',
    cells: [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
    ],
    color: 'coral',
  },
];

const JEWEL_CLASSES: Record<JewelColor, string> = {
  magenta:
    'bg-gradient-to-br from-fuchsia-400 to-pink-600 border-fuchsia-200/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]',
  indigo:
    'bg-gradient-to-br from-indigo-400 to-blue-600 border-indigo-200/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]',
  coral:
    'bg-gradient-to-br from-orange-400 to-rose-600 border-orange-200/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]',
  emerald:
    'bg-gradient-to-br from-emerald-400 to-teal-600 border-emerald-200/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]',
};

export function createEmptyBoard(): BoardGrid {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => null),
  );
}

export function canPlacePiece(
  board: BoardGrid,
  shape: PolyominoShape,
  anchorRow: number,
  anchorCol: number,
): boolean {
  for (const [dr, dc] of shape.cells) {
    const r = anchorRow + dr;
    const c = anchorCol + dc;
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) {
      return false;
    }
    if (board[r][c] !== null) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves the optimal placement anchor with boundary clamping and magnetic snap.
 * 1. Checks direct target anchor.
 * 2. If out of bounds or overlapping edge, clamps within grid boundaries [0, BOARD_SIZE - dim].
 * 3. Tries immediate adjacent magnetic offsets so PC placement feels effortless.
 */
export function resolvePlacementAnchor(
  board: BoardGrid,
  shape: PolyominoShape,
  targetRow: number,
  targetCol: number,
): [number, number] | null {
  // 1. Direct anchor match
  if (canPlacePiece(board, shape, targetRow, targetCol)) {
    return [targetRow, targetCol];
  }

  // 2. Clamped edge boundary snap
  const maxRow = Math.max(...shape.cells.map(([r]) => r)) + 1;
  const maxCol = Math.max(...shape.cells.map(([, c]) => c)) + 1;
  const clampedR = Math.max(0, Math.min(BOARD_SIZE - maxRow, targetRow));
  const clampedC = Math.max(0, Math.min(BOARD_SIZE - maxCol, targetCol));

  if (canPlacePiece(board, shape, clampedR, clampedC)) {
    return [clampedR, clampedC];
  }

  // 3. Magnetic 1-cell snap around hover target
  const offsets: Array<[number, number]> = [
    [-1, 0], [0, -1], [1, 0], [0, 1],
    [-1, -1], [1, 1], [-1, 1], [1, -1],
  ];
  for (const [dr, dc] of offsets) {
    const nr = clampedR + dr;
    const nc = clampedC + dc;
    if (nr >= 0 && nr + maxRow <= BOARD_SIZE && nc >= 0 && nc + maxCol <= BOARD_SIZE) {
      if (canPlacePiece(board, shape, nr, nc)) {
        return [nr, nc];
      }
    }
  }

  return null;
}

export function canPieceFitAnywhere(board: BoardGrid, shape: PolyominoShape): boolean {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (canPlacePiece(board, shape, r, c)) return true;
    }
  }
  return false;
}

export function canAnyPieceFitBoard(board: BoardGrid, unplacedShapes: PolyominoShape[]): boolean {
  if (unplacedShapes.length === 0) return true;
  return unplacedShapes.some((shape) => canPieceFitAnywhere(board, shape));
}

export function computeLineClearBonus(linesCleared: number): number {
  if (linesCleared <= 0) return 0;
  if (linesCleared === 1) return 100;
  if (linesCleared === 2) return 250;
  if (linesCleared === 3) return 450;
  return 700;
}

/**
 * Places a polyomino piece on the 8x8 board, clears any completed 8-cell horizontal rows
 * and vertical columns simultaneously, and returns the updated board and points earned.
 */
export function applyPieceAndClearLines(
  board: BoardGrid,
  shape: PolyominoShape,
  anchorRow: number,
  anchorCol: number,
): {
  nextBoard: BoardGrid;
  placedCells: number;
  clearedRows: number[];
  clearedCols: number[];
  linesCleared: number;
  pointsEarned: number;
} {
  const nextBoard: BoardGrid = board.map((row) => [...row]);
  for (const [dr, dc] of shape.cells) {
    nextBoard[anchorRow + dr][anchorCol + dc] = shape.color;
  }

  const clearedRows: number[] = [];
  const clearedCols: number[] = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    if (nextBoard[r].every((cell) => cell !== null)) {
      clearedRows.push(r);
    }
  }

  for (let c = 0; c < BOARD_SIZE; c++) {
    let full = true;
    for (let r = 0; r < BOARD_SIZE; r++) {
      if (nextBoard[r][c] === null) {
        full = false;
        break;
      }
    }
    if (full) {
      clearedCols.push(c);
    }
  }

  // Clear full rows and columns simultaneously (no gravity)
  for (const r of clearedRows) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      nextBoard[r][c] = null;
    }
  }
  for (const c of clearedCols) {
    for (let r = 0; r < BOARD_SIZE; r++) {
      nextBoard[r][c] = null;
    }
  }

  const placedCells = shape.cells.length;
  const linesCleared = clearedRows.length + clearedCols.length;
  const placementPoints = placedCells * 10;
  const lineBonus = computeLineClearBonus(linesCleared);

  return {
    nextBoard,
    placedCells,
    clearedRows,
    clearedCols,
    linesCleared,
    pointsEarned: placementPoints + lineBonus,
  };
}

function getHighScoreKey(deckId: string): string {
  return `recall_blocks_high_score_${deckId}`;
}

const GLOBAL_HIGH_SCORE_KEY = 'recall_blocks_high_score_global';

function loadHighScore(deckId: string): number {
  try {
    const deckVal = Number(readSetting(getHighScoreKey(deckId)) || 0);
    const globalVal = Number(readSetting(GLOBAL_HIGH_SCORE_KEY) || 0);
    return Math.max(deckVal, globalVal, 0);
  } catch {
    return 0;
  }
}

function saveHighScore(deckId: string, score: number): void {
  try {
    const prevDeck = Number(readSetting(getHighScoreKey(deckId)) || 0);
    if (score > prevDeck) {
      writeSetting(getHighScoreKey(deckId), String(score));
    }
    const prevGlobal = Number(readSetting(GLOBAL_HIGH_SCORE_KEY) || 0);
    if (score > prevGlobal) {
      writeSetting(GLOBAL_HIGH_SCORE_KEY, String(score));
    }
  } catch {
    // Ignore storage errors
  }
}

export interface BlocksModeProps {
  deck: Deck;
  onExit?: () => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onSelectSource?: (sourceId: string) => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
  /** Optional deterministic shape dealer for unit testing */
  initialShapes?: PolyominoShape[];
}

export function BlocksMode({
  deck,
  onExit,
  onSwitchMode,
  onSelectSource,
  onSyncSrs,
  initialShapes,
}: BlocksModeProps) {
  const activeCards = useMemo(
    () => deck.cards.filter((c) => !c.hidden),
    [deck.cards],
  );

  const dealThreePieces = useCallback(
    (seedOffset = 0, overrideShapes?: PolyominoShape[]): TrayPiece[] => {
      if (overrideShapes && overrideShapes.length > 0) {
        return overrideShapes.slice(0, 3).map((shape, i) => ({
          instanceId: `piece-${seedOffset}-${i}`,
          shape,
          placed: false,
        }));
      }
      return [0, 1, 2].map((i) => {
        const randIdx = Math.floor(Math.random() * POLYOMINO_SHAPES.length);
        return {
          instanceId: `piece-${Date.now()}-${seedOffset}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          shape: POLYOMINO_SHAPES[randIdx],
          placed: false,
        };
      });
    },
    [],
  );

  const [board, setBoard] = useState<BoardGrid>(() => createEmptyBoard());
  const [tray, setTray] = useState<TrayPiece[]>(() =>
    dealThreePieces(1, initialShapes),
  );
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(
    () => tray[0]?.instanceId ?? null,
  );
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [phase, setPhase] = useState<'placing' | 'question' | 'gameover'>('placing');

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => loadHighScore(deck.id));
  const [newRecord, setNewRecord] = useState(false);
  const [totalLinesCleared, setTotalLinesCleared] = useState(0);
  const [comboToast, setComboToast] = useState<string | null>(null);

  // Question Phase state
  const [cardIndex, setCardIndex] = useState(0);
  const [questionSeed, setQuestionSeed] = useState(1);
  const [useWrittenPrompt, setUseWrittenPrompt] = useState(false);
  const [writtenInput, setWrittenInput] = useState('');
  const [questionFeedback, setQuestionFeedback] = useState<{
    correct: boolean;
    expectedAnswer: string;
  } | null>(null);
  const [questionsAnswered, setQuestionsAnswered] = useState(0);
  const [questionsCorrect, setQuestionsCorrect] = useState(0);

  // Keep selectedPieceId pointed at an unplaced piece when in placing phase
  useEffect(() => {
    if (phase !== 'placing') return;
    const stillUnplaced = tray.find((p) => p.instanceId === selectedPieceId && !p.placed);
    if (!stillUnplaced) {
      const firstAvailable = tray.find((p) => !p.placed);
      setSelectedPieceId(firstAvailable?.instanceId ?? null);
    }
  }, [phase, selectedPieceId, tray]);

  // Check for Game Over whenever in placing phase and unplaced pieces exist
  useEffect(() => {
    if (phase !== 'placing') return;
    const unplaced = tray.filter((p) => !p.placed).map((p) => p.shape);
    if (unplaced.length > 0 && !canAnyPieceFitBoard(board, unplaced)) {
      setPhase('gameover');
    }
  }, [board, phase, tray]);

  const selectedPiece = useMemo(
    () => tray.find((p) => p.instanceId === selectedPieceId && !p.placed) ?? null,
    [selectedPieceId, tray],
  );

  const updateScore = useCallback(
    (delta: number) => {
      setScore((prev) => {
        const next = prev + delta;
        if (next > highScore) {
          setHighScore(next);
          setNewRecord(true);
          saveHighScore(deck.id, next);
        }
        return next;
      });
    },
    [deck.id, highScore],
  );

  const handlePlacePieceAt = useCallback(
    (row: number, col: number, pieceToPlace?: TrayPiece | null) => {
      if (phase !== 'placing') return;
      const targetPiece = pieceToPlace ?? selectedPiece;
      if (!targetPiece || targetPiece.placed) return;

      const anchor = resolvePlacementAnchor(board, targetPiece.shape, row, col);
      if (!anchor) {
        return;
      }
      const [anchorRow, anchorCol] = anchor;

      const result = applyPieceAndClearLines(board, targetPiece.shape, anchorRow, anchorCol);
      setBoard(result.nextBoard);
      updateScore(result.pointsEarned);

      if (result.linesCleared > 0) {
        setTotalLinesCleared((n) => n + result.linesCleared);
        const bonus = computeLineClearBonus(result.linesCleared);
        setComboToast(
          result.linesCleared > 1
            ? `+${bonus} ${result.linesCleared}x COMBO!`
            : `+${bonus} LINE CLEAR!`,
        );
        setTimeout(() => setComboToast(null), 1600);
      }

      const updatedTray = tray.map((p) =>
        p.instanceId === targetPiece.instanceId ? { ...p, placed: true } : p,
      );
      setTray(updatedTray);
      setHoverCell(null);

      const remaining = updatedTray.filter((p) => !p.placed);
      if (remaining.length === 0) {
        // All 3 pieces placed -> transition to Question Phase!
        setQuestionFeedback(null);
        setWrittenInput('');
        setPhase('question');
      } else {
        setSelectedPieceId(remaining[0].instanceId);
        // Check if remaining pieces can fit on the updated board
        if (!canAnyPieceFitBoard(result.nextBoard, remaining.map((r) => r.shape))) {
          setPhase('gameover');
        }
      }
    },
    [board, phase, selectedPiece, tray, updateScore],
  );

  const currentQuestionCard: SRSCard | null = useMemo(() => {
    if (activeCards.length === 0) return null;
    return activeCards[cardIndex % activeCards.length];
  }, [activeCards, cardIndex]);

  const resolvedQuestion = useMemo(() => {
    if (!currentQuestionCard) return null;
    return resolvePromptAndAnswer(currentQuestionCard, 'smart', true);
  }, [currentQuestionCard]);

  const mcQuestion = useMemo(() => {
    if (!currentQuestionCard || !resolvedQuestion) return null;
    return buildMultipleChoiceOptions(
      currentQuestionCard,
      activeCards,
      resolvedQuestion.answerSide,
      questionSeed,
    );
  }, [activeCards, currentQuestionCard, questionSeed, resolvedQuestion]);

  const handleQuestionAnswer = useCallback(
    (isCorrect: boolean) => {
      if (!currentQuestionCard || !resolvedQuestion || questionFeedback) return;

      setQuestionsAnswered((n) => n + 1);
      if (isCorrect) {
        setQuestionsCorrect((n) => n + 1);
        updateScore(25);
        if (onSyncSrs) {
          onSyncSrs(currentQuestionCard.id, 3);
        }
        setQuestionFeedback({
          correct: true,
          expectedAnswer: resolvedQuestion.answerText,
        });

        // Deal 3 new pieces and return to placement phase
        const nextTray = dealThreePieces(questionSeed + 1);
        setTray(nextTray);
        setSelectedPieceId(nextTray[0]?.instanceId ?? null);
        setCardIndex((i) => i + 1);
        setQuestionSeed((s) => s + 1);
        setQuestionFeedback(null);
        setWrittenInput('');

        if (!canAnyPieceFitBoard(board, nextTray.map((p) => p.shape))) {
          setPhase('gameover');
        } else {
          setPhase('placing');
        }
      } else {
        if (onSyncSrs) {
          onSyncSrs(currentQuestionCard.id, 1);
        }
        setQuestionFeedback({
          correct: false,
          expectedAnswer: resolvedQuestion.answerText,
        });
      }
    },
    [
      board,
      currentQuestionCard,
      dealThreePieces,
      onSyncSrs,
      questionFeedback,
      questionSeed,
      resolvedQuestion,
      updateScore,
    ],
  );

  const handleTryNextQuestionAfterMiss = useCallback(() => {
    setQuestionFeedback(null);
    setWrittenInput('');
    setCardIndex((i) => i + 1);
    setQuestionSeed((s) => s + 1);
  }, []);

  const handlePlayAgain = useCallback(() => {
    const empty = createEmptyBoard();
    const freshTray = dealThreePieces(Date.now(), initialShapes);
    setBoard(empty);
    setTray(freshTray);
    setSelectedPieceId(freshTray[0]?.instanceId ?? null);
    setScore(0);
    setNewRecord(false);
    setTotalLinesCleared(0);
    setQuestionsAnswered(0);
    setQuestionsCorrect(0);
    setQuestionFeedback(null);
    setWrittenInput('');
    setPhase('placing');
  }, [dealThreePieces, initialShapes]);

  // Ghost preview cells when hovering the 8x8 board with a selected piece
  const ghostPreview = useMemo(() => {
    if (phase !== 'placing' || !selectedPiece || !hoverCell) return null;
    const [hr, hc] = hoverCell;
    const anchor = resolvePlacementAnchor(board, selectedPiece.shape, hr, hc);
    const valid = anchor !== null;
    const [useR, useC] = anchor ?? [hr, hc];
    const cellSet = new Set<string>();
    for (const [dr, dc] of selectedPiece.shape.cells) {
      const cr = useR + dr;
      const cc = useC + dc;
      if (cr >= 0 && cr < BOARD_SIZE && cc >= 0 && cc < BOARD_SIZE) {
        cellSet.add(`${cr},${cc}`);
      }
    }
    return { valid, cellSet, color: selectedPiece.shape.color };
  }, [board, hoverCell, phase, selectedPiece]);

  if (activeCards.length === 0) {
    return (
      <div className="relative w-full h-full max-h-dvh overflow-y-auto flex flex-col p-3 sm:p-6 lg:p-8">
        <div className="mx-auto my-auto max-w-2xl py-12 text-center">
          <div className="glass-panel rounded-3xl p-8">
            <p className="text-base font-medium text-[var(--text-primary)]">
              No cards available for Blocks Mode in this set.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full max-h-dvh overflow-y-auto flex flex-col p-3 sm:p-6 lg:p-8">
      <div className="study-stage-aurora mx-auto my-auto flex w-full max-w-5xl flex-col gap-4 pb-8">
      {/* Top Bar */}
      <div className="glass-panel relative z-40 !overflow-visible flex flex-col gap-2.5 rounded-2xl px-4 py-3 sm:px-5">
        {onSwitchMode && (
          <div className="flex items-center justify-center pb-2 border-b border-[var(--border-subtle)]/60">
            <StudyModeSwitcher
              currentMode="blocks"
              onSelectMode={onSwitchMode}
              compact
            />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Exit Blocks Game"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-fuchsia-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-fuchsia-300 uppercase">
            <Grid className="h-3.5 w-3.5" />
            Blocks · 8x8 Retrieval Puzzle
          </span>
          {onSelectSource && (
            <StudySourceSelector
              currentDeckId={deck.id}
              currentDeckName={deck.name}
              onSelectSource={onSelectSource}
            />
          )}
        </div>

        <div className="flex items-center gap-3 text-xs tabular-nums">
          <span className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1 font-medium text-[var(--text-secondary)]">
            Lines: <strong className="text-[var(--text-primary)]">{totalLinesCleared}</strong>
          </span>
          <button
            type="button"
            onClick={handlePlayAgain}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restart
          </button>
        </div>
      </div>
      </div>

      {/* Main Split Stage: Mobile shows 8x8 Board on top + Tray/Question below; Desktop shows Left Tray/Question + Right 8x8 Board */}
      <div className="flex flex-col-reverse gap-5 md:grid md:grid-cols-12 md:items-start">
        {/* Left Column (Desktop) / Bottom Thumb Zone (Mobile): Piece Tray OR Question Prompt */}
        <div className="md:col-span-5">
          {phase === 'placing' ? (
            <div
              data-testid="blocks-piece-tray"
              className="glass-card study-card-surface rounded-3xl p-5"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  Choose a piece to place on the board
                </span>
                <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                  {tray.filter((p) => !p.placed).length} left
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {tray.map((piece, idx) => {
                  const isSelected = piece.instanceId === selectedPiece?.instanceId;
                  const maxRow = Math.max(...piece.shape.cells.map(([r]) => r)) + 1;
                  const maxCol = Math.max(...piece.shape.cells.map(([, c]) => c)) + 1;
                  const cellLookup = new Set(
                    piece.shape.cells.map(([r, c]) => `${r},${c}`),
                  );

                  return (
                    <button
                      key={piece.instanceId}
                      type="button"
                      disabled={piece.placed}
                      data-testid={`blocks-tray-piece-${idx}`}
                      onClick={() => setSelectedPieceId(piece.instanceId)}
                      draggable={!piece.placed}
                      onDragStart={(e) => {
                        setSelectedPieceId(piece.instanceId);
                        e.dataTransfer?.setData('text/plain', piece.instanceId);
                      }}
                      className={cx(
                        'flex min-h-[96px] flex-col items-center justify-center rounded-2xl border p-3 transition-all',
                        piece.placed
                          ? 'border-transparent bg-black/10 opacity-25'
                          : isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 shadow-md ring-2 ring-indigo-400/30'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--accent)]/50',
                      )}
                    >
                      <div
                        className="grid gap-1"
                        style={{
                          gridTemplateColumns: `repeat(${maxCol}, minmax(0, 18px))`,
                          gridTemplateRows: `repeat(${maxRow}, minmax(0, 18px))`,
                        }}
                      >
                        {Array.from({ length: maxRow }).map((_, r) =>
                          Array.from({ length: maxCol }).map((__, c) => {
                            const active = cellLookup.has(`${r},${c}`);
                            return (
                              <div
                                key={`${r}-${c}`}
                                className={cx(
                                  'h-[18px] w-[18px] rounded-[4px] border transition-transform',
                                  active
                                    ? JEWEL_CLASSES[piece.shape.color]
                                    : 'border-transparent bg-transparent',
                                )}
                              />
                            );
                          }),
                        )}
                      </div>
                      <span className="mt-2 text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                        +{piece.shape.cells.length * 10} pts
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">
                Tap or drag a piece, then tap any valid cell on the 8x8 grid to place it.
              </p>
            </div>
          ) : phase === 'question' && currentQuestionCard && resolvedQuestion && mcQuestion ? (
            /* Flashcard Question Prompt to Unlock Next 3 Pieces */
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              data-testid="blocks-question-panel"
              className="glass-card study-card-surface rounded-3xl p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                  <Sparkles className="h-3 w-3" />
                  Answer 1 question to earn 3 pieces (+25 pts)
                </span>
                <button
                  type="button"
                  onClick={() => setUseWrittenPrompt((v) => !v)}
                  className="text-[11px] font-medium text-[var(--text-muted)] underline hover:text-[var(--text-primary)]"
                >
                  {useWrittenPrompt ? 'Use Multiple Choice' : 'Use Type-In'}
                </button>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    {resolvedQuestion.promptLabel}
                  </span>
                  {ttsSupported() && (
                    <button
                      type="button"
                      onClick={() => speak(resolvedQuestion.promptText)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div
                  data-testid="blocks-question-prompt"
                  className="text-sm leading-relaxed font-semibold text-[var(--text-primary)]"
                >
                  <FormattedCardText text={resolvedQuestion.promptText} />
                </div>
              </div>

              {questionFeedback ? (
                <div
                  data-testid="blocks-question-feedback"
                  className="mt-4 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-300">
                    <XCircle className="h-4 w-4" />
                    Study the correct answer, then try the next question:
                  </div>
                  <div className="mt-2 rounded-xl bg-black/25 p-3 text-xs text-[var(--text-primary)]">
                    <FormattedCardText text={questionFeedback.expectedAnswer} />
                  </div>
                  <button
                    type="button"
                    data-testid="blocks-next-question-button"
                    onClick={handleTryNextQuestionAfterMiss}
                    className="mt-3 w-full rounded-xl bg-[var(--accent)] py-2 text-xs font-semibold text-white"
                  >
                    Try Next Question
                  </button>
                </div>
              ) : useWrittenPrompt ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const res = checkWrittenAnswer(
                      writtenInput,
                      resolvedQuestion.answerText,
                    );
                    handleQuestionAnswer(res.correct);
                  }}
                  className="mt-4 space-y-2.5"
                >
                  <input
                    type="text"
                    value={writtenInput}
                    onChange={(e) => setWrittenInput(e.target.value)}
                    placeholder="Type the answer..."
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuestionAnswer(false)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-muted)]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      Don&apos;t know
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Submit Answer
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-4 space-y-2">
                  {mcQuestion.options.map((opt, idx) => (
                    <button
                      key={`blocks-opt-${idx}`}
                      type="button"
                      data-testid={`blocks-mc-option-${idx}`}
                      onClick={() =>
                        handleQuestionAnswer(idx === mcQuestion.correctIndex)
                      }
                      className="flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-left text-xs text-[var(--text-primary)] transition-all hover:border-[var(--accent)]"
                    >
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--bg-inset)] text-[10px] font-bold tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-snug">{opt}</span>
                    </button>
                  ))}
                  <div className="pt-1 text-right">
                    <button
                      type="button"
                      data-testid="blocks-dont-know"
                      onClick={() => handleQuestionAnswer(false)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      Don&apos;t know
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          ) : null}
        </div>

        {/* Right Column (Desktop) / Top (Mobile): 8x8 Grid Board */}
        <div className="md:col-span-7">
          <div className="glass-panel relative rounded-3xl p-4 sm:p-6">
            {/* Score & High Score Header */}
            <div className="mb-4 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  Current Score
                </div>
                <div
                  data-testid="blocks-current-score"
                  className="text-2xl font-extrabold text-[var(--text-primary)] tabular-nums"
                >
                  {score}
                </div>
              </div>

              <AnimatePresence>
                {comboToast && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.85, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="rounded-full bg-emerald-500/20 px-3.5 py-1 text-xs font-extrabold tracking-wide text-emerald-300 shadow-sm"
                  >
                    {comboToast}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="text-right">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider text-amber-400 uppercase">
                  <Trophy className="h-3 w-3" />
                  High Score
                </div>
                <div
                  data-testid="blocks-high-score"
                  className="text-2xl font-extrabold text-amber-300 tabular-nums"
                >
                  {highScore}
                </div>
              </div>
            </div>

            {/* 8x8 Grid Well */}
            <div
              data-testid="blocks-board-grid"
              onMouseLeave={() => setHoverCell(null)}
              className="mx-auto grid aspect-square max-w-[380px] grid-cols-8 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2.5 shadow-inner"
            >
              {board.map((rowCells, r) =>
                rowCells.map((cellColor, c) => {
                  const key = `${r},${c}`;
                  const inGhost = ghostPreview?.cellSet.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      data-testid={`blocks-cell-${r}-${c}`}
                      onMouseEnter={() => setHoverCell([r, c])}
                      onClick={() => handlePlacePieceAt(r, c)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setHoverCell([r, c]);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const droppedId = e.dataTransfer?.getData('text/plain');
                        const pieceObj =
                          tray.find((p) => p.instanceId === droppedId) ?? selectedPiece;
                        handlePlacePieceAt(r, c, pieceObj);
                      }}
                      className={cx(
                        'aspect-square w-full rounded-lg border transition-all',
                        cellColor
                          ? JEWEL_CLASSES[cellColor]
                          : inGhost
                            ? ghostPreview?.valid
                              ? 'border-emerald-400/80 bg-emerald-500/35'
                              : 'border-rose-500/70 bg-rose-500/25'
                            : 'border-white/[0.05] bg-white/[0.03] hover:border-white/15',
                      )}
                      aria-label={`Board cell row ${r + 1} column ${c + 1}`}
                    />
                  );
                }),
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Game Over Modal */}
      {phase === 'gameover' && (
        <div
          data-testid="blocks-game-over-modal"
          className="glass-modal fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md"
        >
          {newRecord && <Confetti />}
          <div className="glass-panel w-full max-w-md rounded-3xl p-6 text-center sm:p-8">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <Trophy className="h-7 w-7" />
            </div>
            {newRecord && (
              <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-0.5 text-xs font-bold text-amber-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                New High Score Record!
              </span>
            )}
            <h2 className="text-2xl font-bold text-[var(--text-primary)]">
              No Valid Moves Left
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              None of the remaining pieces in your tray can fit on the 8x8 board.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 text-center tabular-nums">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                <div className="text-xl font-extrabold text-[var(--text-primary)]">
                  {score}
                </div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                  Final Score
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                <div className="text-xl font-extrabold text-amber-300">{highScore}</div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                  High Score
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                <div className="text-lg font-bold text-emerald-400">
                  {totalLinesCleared}
                </div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                  Lines Cleared
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                <div className="text-lg font-bold text-indigo-300">
                  {questionsAnswered > 0
                    ? `${Math.round((questionsCorrect / questionsAnswered) * 100)}%`
                    : '100%'}
                </div>
                <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                  Quiz Accuracy ({questionsCorrect}/{questionsAnswered})
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-center gap-3">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Exit
                </button>
              )}
              <button
                type="button"
                data-testid="blocks-play-again"
                onClick={handlePlayAgain}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95"
              >
                <RotateCcw className="h-4 w-4" />
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
