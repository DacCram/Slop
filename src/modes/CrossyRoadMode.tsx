import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  ListChecks,
  MoreHorizontal,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { useOptionalStore } from '../store/StoreContext';
import {
  buildMultipleChoiceOptions,
  checkWrittenAnswer,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { FormattedCardText } from '../components/FormattedCardText';
import {
  StudyModeSwitcher,
  type StudySwitcherMode,
} from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import { Confetti } from '../components/Confetti';
import { shuffle } from '../lib/util';
import { haptic } from '../lib/haptics';
import {
  CAMERA_LOOKAHEAD_ROWS,
  CHECKPOINT_INTERVAL,
  DEFAULT_HOP_ELEVATION,
  GRID_COLS,
  HOP_DURATION_SEC,
  HORIZON_DEATH_DISTANCE,
  HORIZON_WARNING_DISTANCE,
  MAX_BUFFERED_HOPS,
  OBSTACLE_FORGIVENESS_MARGIN,
  ROADSTER_FLEET,
  ROADSTER_FLASHCARDS_KEY,
  ROADSTER_HIGH_SCORE_KEY,
  ROADSTER_INCENTIVE_KEY,
  WORLD_WRAP_MAX,
  WORLD_WRAP_MIN,
  WORLD_WRAP_SPAN,
  advanceLaneObstacles,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  computeCrossyScale,
  computeResponsiveTileSize,
  computeTargetCameraOffset,
  createInitialEngineState,
  detectCloseCall,
  easeCrossyHopProgress,
  enqueueSmartRoadsterHop,
  generateLane,
  getClearPositionsFromGrass,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterFlashcardsEnabled,
  isRoadsterIncentiveEnabled,
  isRoadsterMuted,
  lerpCameraOffset,
  lerpShortestAngle,
  loadRoadsterHighScore,
  loadRoadsterVehicle,
  playRoadsterSound,
  projectGridTile,
  projectIso,
  renderRoadsterScene,
  saveRoadsterHighScore,
  saveRoadsterVehicle,
  setRoadsterFlashcardsEnabled,
  setRoadsterIncentiveEnabled,
  setRoadsterMuted,
  type LaneData,
  type LaneObstacle,
  type LaneType,
  type Particle,
  type RoadsterEngineState,
  type RoadsterVehicleId,
} from '../lib/roadsterGame';

export {
  CAMERA_LOOKAHEAD_ROWS,
  CHECKPOINT_INTERVAL,
  GRID_COLS,
  HOP_DURATION_SEC,
  HORIZON_DEATH_DISTANCE,
  HORIZON_WARNING_DISTANCE,
  MAX_BUFFERED_HOPS,
  OBSTACLE_FORGIVENESS_MARGIN,
  ROADSTER_FLEET,
  ROADSTER_FLASHCARDS_KEY,
  ROADSTER_HIGH_SCORE_KEY,
  ROADSTER_INCENTIVE_KEY,
  WORLD_WRAP_MAX,
  WORLD_WRAP_MIN,
  WORLD_WRAP_SPAN,
  advanceLaneObstacles,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  computeCrossyScale,
  easeCrossyHopProgress,
  generateLane,
  getClearPositionsFromGrass,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterFlashcardsEnabled,
  isRoadsterIncentiveEnabled,
  loadRoadsterHighScore,
  loadRoadsterVehicle,
  projectGridTile,
  projectIso,
  saveRoadsterHighScore,
  saveRoadsterVehicle,
  setRoadsterFlashcardsEnabled,
  setRoadsterIncentiveEnabled,
  type LaneData,
  type LaneObstacle,
  type LaneType,
  type Particle,
  type RoadsterVehicleId,
};

export interface CrossyRoadModeProps {
  deck: Deck;
  onExit?: () => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onSelectSource?: (sourceId: string) => void;
  /** When true, runs in 1-crash Study Incentive Break mode (no revive prompt, instant Back to Studying CTA) */
  isBreakMode?: boolean;
  onFinishBreak?: (finalScore: number) => void;
  /** When false, runs in Pure Arcade mode without flashcard checkpoints or crash revive quiz */
  enableFlashcards?: boolean;
}

export function CrossyRoadMode({
  deck,
  onExit,
  onSyncSrs: _onSyncSrs,
  onSwitchMode,
  onSelectSource,
  isBreakMode = false,
  onFinishBreak,
  enableFlashcards: initialEnableFlashcards,
}: CrossyRoadModeProps) {
  const optionalStore = useOptionalStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);

  const [score, setScore] = useState(0);
  const [maxRow, setMaxRow] = useState(0);
  const [multiplier, setMultiplier] = useState(1.0);
  const [highScore, setHighScore] = useState(() => loadRoadsterHighScore());
  const highScoreRef = useRef(highScore);
  highScoreRef.current = highScore;
  const [newRecord, setNewRecord] = useState(false);
  const [vehicleId, setVehicleId] = useState<RoadsterVehicleId>(() =>
    loadRoadsterVehicle(),
  );
  const vehicleIdRef = useRef(vehicleId);
  vehicleIdRef.current = vehicleId;
  const [muted, setMuted] = useState(() => isRoadsterMuted());
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const optionsMenuOpenRef = useRef(optionsMenuOpen);
  optionsMenuOpenRef.current = optionsMenuOpen;
  const [flashcardsEnabled, setFlashcardsEnabled] = useState(() =>
    initialEnableFlashcards !== undefined
      ? initialEnableFlashcards
      : isRoadsterFlashcardsEnabled(),
  );
  const flashcardsEnabledRef = useRef(flashcardsEnabled);
  flashcardsEnabledRef.current = flashcardsEnabled;

  useEffect(() => {
    if (initialEnableFlashcards !== undefined) {
      setFlashcardsEnabled(initialEnableFlashcards);
    }
  }, [initialEnableFlashcards]);

  const handleToggleFlashcards = useCallback(() => {
    setFlashcardsEnabled((prev) => {
      const next = !prev;
      setRoadsterFlashcardsEnabled(next);
      return next;
    });
  }, []);
  const [status, setStatus] = useState<
    'playing' | 'crashing' | 'revive-quiz' | 'gameover'
  >('playing');
  const statusRef = useRef(status);
  statusRef.current = status;
  const [isPaused, setIsPaused] = useState(false);
  const [modalReason, setModalReason] = useState<'crash' | 'checkpoint'>(
    'crash',
  );
  const [crashReason, setCrashReason] = useState<string>('');
  const [reviveUsed, setReviveUsed] = useState(false);
  const reviveUsedRef = useRef(reviveUsed);
  reviveUsedRef.current = reviveUsed;
  const [cardIndex, setCardIndex] = useState(0);
  const [questionSeed, setQuestionSeed] = useState(() =>
    Math.floor(Math.random() * 1_000_000) + 1,
  );
  const [quizInputMode, setQuizInputMode] = useState<'mcq' | 'written'>('mcq');
  const [writtenDraft, setWrittenDraft] = useState('');
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number }>({
    width: 480,
    height: 640,
  });
  const canvasDimsRef = useRef(canvasDims);
  canvasDimsRef.current = canvasDims;
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const isBreakPausedRef = useRef(false);
  isBreakPausedRef.current = isBreakPaused;
  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused || isBreakPaused;
  const [horizonWarning, setHorizonWarning] = useState(false);
  const horizonWarningRef = useRef(false);
  const heldForwardRef = useRef(false);
  const holdStartTimeRef = useRef(0);
  const lastAutoHopTimeRef = useRef(0);
  const lastBellTimeRef = useRef(0);
  const pendingCrashRef = useRef<{
    reason: string;
    crashType: 'impact' | 'water' | 'horizon';
  } | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ paused: boolean }>;
      if (custom.detail) {
        setIsBreakPaused(Boolean(custom.detail.paused));
      }
    };
    window.addEventListener('slopcards:game-break-paused', handler);
    return () => window.removeEventListener('slopcards:game-break-paused', handler);
  }, []);

  const activeCards = useMemo(
    () => deck.cards.filter((c) => !c.hidden && c.front.trim() && c.back.trim()),
    [deck.cards],
  );
  const activeCardsLenRef = useRef(activeCards.length);
  activeCardsLenRef.current = activeCards.length;

  const engineRef = useRef<RoadsterEngineState>(
    createInitialEngineState(isBreakMode, undefined, vehicleId),
  );

  const initEngine = useCallback(() => {
    const dims = canvasDimsRef.current;
    const nextState = createInitialEngineState(
      isBreakMode,
      undefined,
      vehicleIdRef.current,
    );
    const { tileWidth, tileHeight } = computeResponsiveTileSize(
      dims.width,
      dims.height,
    );
    const isPortrait = dims.height > dims.width * 1.2;
    const verticalRatio = isPortrait ? 0.62 : 0.66;
    nextState.cameraOffset = computeTargetCameraOffset(
      0,
      4,
      dims.width,
      dims.height,
      tileWidth,
      tileHeight,
      verticalRatio,
    );
    engineRef.current = nextState;
    if (typeof window !== 'undefined') {
      (window as unknown as { __roadsterEngine?: RoadsterEngineState }).__roadsterEngine =
        nextState;
    }
  }, [isBreakMode]);

  useEffect(() => {
    initEngine();
  }, [initEngine]);

  // Responsive canvas observer for 390x664 phone & desktop containers
  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(380, Math.floor(entry.contentRect.height));
        setCanvasDims((prev) =>
          Math.abs(prev.width - w) > 2 || Math.abs(prev.height - h) > 2
            ? { width: w, height: h }
            : prev,
        );
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const addFloatingText = useCallback(
    (row: number, col: number, text: string, color = '#38bdf8') => {
      const eng = engineRef.current;
      eng.floatingTexts.push({
        id: Date.now() + Math.random(),
        row,
        col,
        z: 24,
        text,
        color,
        life: 0,
        maxLife: 0.85,
      });
    },
    [],
  );

  const spawnThrusterBurst = useCallback(
    (col: number, row: number, count = 16) => {
      const eng = engineRef.current;
      eng.thrustBurstTimer = 0.18;
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * 0.9;
        const speed = 1.6 + Math.random() * 2.6;
        eng.particles.push({
          x: col + (Math.random() - 0.5) * 0.32,
          y: row - 0.25,
          z: 6 + Math.random() * 6,
          vx: spread * 0.8,
          vy: -speed,
          vz: (Math.random() - 0.3) * 14,
          life: 0,
          maxLife: 0.24 + Math.random() * 0.22,
          color:
            i % 3 === 0
              ? '#38bdf8'
              : i % 3 === 1
                ? '#fb923c'
                : '#ffffff',
          size: 2.2 + Math.random() * 2.8,
          kind: 'burst',
        });
      }
    },
    [],
  );

  const handleSelectVehicle = useCallback(
    (nextVehicle: RoadsterVehicleId) => {
      setVehicleId(nextVehicle);
      vehicleIdRef.current = nextVehicle;
      saveRoadsterVehicle(nextVehicle);
      engineRef.current.vehicleId = nextVehicle;
      spawnThrusterBurst(
        engineRef.current.renderCol,
        engineRef.current.renderRow,
        14,
      );
      const spec = ROADSTER_FLEET.find((v) => v.id === nextVehicle);
      if (spec) {
        addFloatingText(
          engineRef.current.renderRow,
          engineRef.current.renderCol,
          spec.shortLabel.toUpperCase(),
          spec.accentColor,
        );
      }
    },
    [addFloatingText, spawnThrusterBurst],
  );

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      setRoadsterMuted(next);
      return next;
    });
  }, []);

  const handleTogglePause = useCallback(() => {
    if (statusRef.current !== 'playing' || isBreakPausedRef.current) return;
    setIsPaused((prev) => {
      const next = !prev;
      heldForwardRef.current = false;
      engineRef.current.isPreparingHop = false;
      pointerStartRef.current = null;
      return next;
    });
  }, []);

  const awardCloseCall = useCallback(
    (eng: RoadsterEngineState, lane: LaneData, col: number, now: number) => {
      if (
        eng.lastCloseCallRow === lane.index &&
        now - (eng.lastCloseCallAt ?? 0) < 650
      ) {
        return;
      }
      if (!detectCloseCall(lane, col)) return;
      eng.lastCloseCallRow = lane.index;
      eng.lastCloseCallAt = now;
      eng.bonusScore += 3;
      const nextScore = eng.score + 3;
      eng.score = nextScore;
      setScore(nextScore);
      if (nextScore > highScoreRef.current) {
        const updated = saveRoadsterHighScore(nextScore);
        highScoreRef.current = updated;
        setHighScore(updated);
        setNewRecord(true);
      }
      playRoadsterSound('whoosh', mutedRef.current);
      haptic('light');
      addFloatingText(lane.index, col, '+3 CLOSE CALL', '#38bdf8');
      for (let i = 0; i < 8; i++) {
        eng.particles.push({
          x: col + (Math.random() - 0.5) * 0.35,
          y: lane.index + (Math.random() - 0.5) * 0.25,
          z: 8 + Math.random() * 8,
          vx: (Math.random() - 0.5) * 2.4,
          vy: (Math.random() - 0.5) * 2.4,
          vz: 8 + Math.random() * 12,
          life: 0,
          maxLife: 0.24 + Math.random() * 0.16,
          color: i % 2 === 0 ? '#38bdf8' : '#e0f2fe',
          size: 2.0 + Math.random() * 1.6,
          kind: 'spark',
        });
      }
    },
    [addFloatingText],
  );

  const collectChipFromLane = useCallback(
    (eng: RoadsterEngineState, lane: LaneData, col: number) => {
      const collected = checkItemCollection(lane, col);
      if (collected !== 'chip') return;
      const chipPoints = Math.round(5 * eng.multiplier);
      eng.bonusScore += chipPoints;
      const nextMult = Number(
        Math.min(5.0, eng.multiplier + 0.2).toFixed(1),
      );
      eng.multiplier = nextMult;
      setMultiplier(nextMult);
      const nextScore = eng.score + chipPoints;
      eng.score = nextScore;
      setScore(nextScore);
      if (nextScore > highScoreRef.current) {
        const updated = saveRoadsterHighScore(nextScore);
        highScoreRef.current = updated;
        setHighScore(updated);
        setNewRecord(true);
      }
      playRoadsterSound('chip', mutedRef.current);
      haptic('light');
      addFloatingText(
        eng.playerRow,
        col,
        `+${chipPoints} FSD CHIP`,
        '#2dd4bf',
      );
    },
    [addFloatingText],
  );

  const finalizeHopLanding = useCallback(
    (eng: RoadsterEngineState, now = performance.now()): boolean => {
      eng.playerRow = eng.hopToRow;
      eng.playerCol = eng.hopToCol;
      eng.renderRow = eng.playerRow;
      eng.renderCol = eng.playerCol;
      eng.hopProgress = 1;
      eng.hopZ = 0;
      eng.landingBounceTimer = 0.14;

      const landedLane = eng.lanes.get(eng.playerRow);
      if (landedLane) {
        if (landedLane.type === 'canal') {
          eng.bargeBounceTimer = 0.22;
        }
        collectChipFromLane(eng, landedLane, eng.playerCol);
        if (
          (landedLane.type === 'highway' || landedLane.type === 'hyperloop') &&
          !checkLaneCollision(landedLane, eng.playerCol).crashed
        ) {
          awardCloseCall(eng, landedLane, eng.playerCol, now);
        }
      }

      // Check 15-tile Supercharger Checkpoint interval
      if (
        eng.maxRowReached > 0 &&
        eng.maxRowReached % CHECKPOINT_INTERVAL === 0 &&
        eng.lastCheckpointRow !== eng.maxRowReached
      ) {
        eng.lastCheckpointRow = eng.maxRowReached;
        if (!isBreakMode && flashcardsEnabledRef.current && activeCardsLenRef.current > 0) {
          playRoadsterSound('chip', mutedRef.current);
          setModalReason('checkpoint');
          setCrashReason(
            `Supercharger Checkpoint ${eng.maxRowReached} reached! Answer 1 card for +15 Score & Multiplier Boost.`,
          );
          setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
          statusRef.current = 'revive-quiz';
          setStatus('revive-quiz');
          return true;
        } else if (!flashcardsEnabledRef.current) {
          // Pure Arcade Checkpoint: Award on-the-fly boost without pausing
          const nextMult = Number(
            Math.min(5.0, eng.multiplier + 0.5).toFixed(1),
          );
          eng.multiplier = nextMult;
          setMultiplier(nextMult);
          eng.bonusScore += 15;
          const nextScore = eng.score + 15;
          eng.score = nextScore;
          setScore(nextScore);
          if (nextScore > highScoreRef.current) {
            const updated = saveRoadsterHighScore(nextScore);
            highScoreRef.current = updated;
            setHighScore(updated);
            setNewRecord(true);
          }
          playRoadsterSound('chip', mutedRef.current);
          addFloatingText(
            eng.playerRow,
            eng.playerCol,
            'SUPERCHARGED +15',
            '#2dd4bf',
          );
          return false;
        }
      }

      playRoadsterSound('land', mutedRef.current);
      return false;
    },
    [addFloatingText, awardCloseCall, collectChipFromLane, isBreakMode],
  );

  const queueHop = useCallback(
    (dRow: number, dCol: number) => {
      if (statusRef.current !== 'playing' || isPausedRef.current) return;
      const eng = engineRef.current;
      eng.isPreparingHop = false;
      // Smooth rapid chaining: allow fast snap-chain only at >= 0.72 (descending toward touchdown)
      if (eng.hopProgress < 1 && eng.hopProgress >= 0.72 && eng.inputQueue.length === 0) {
        const prevZ = calculateHopZ(eng.hopProgress, DEFAULT_HOP_ELEVATION);
        const pausedForCheckpoint = finalizeHopLanding(eng);
        if (pausedForCheckpoint) {
          eng.inputQueue.length = 0;
          eng.snapZCarry = 0;
          return;
        }
        eng.snapZCarry = Math.max(eng.snapZCarry ?? 0, prevZ * 0.5);
      }
      // Smart 2-slot combo buffer: caps same-direction queued hops at 1 while preserving distinct directional dodges in FIFO order
      enqueueSmartRoadsterHop(eng.inputQueue, dRow, dCol, 2);
    },
    [finalizeHopLanding],
  );

  const processInputQueue = useCallback((now = performance.now()) => {
    const eng = engineRef.current;
    while (eng.hopProgress >= 1 && eng.inputQueue.length > 0) {
      const [dRow, dCol] = eng.inputQueue.shift()!;
      const currentLane = eng.lanes.get(eng.playerRow);

      // Always turn vehicle toward attempted direction
      if (dCol > 0) eng.facingAngle = Math.PI / 2;
      else if (dCol < 0) eng.facingAngle = -Math.PI / 2;
      else if (dRow < 0) eng.facingAngle = Math.PI;
      else eng.facingAngle = 0;

      const triggerBlockedBump = (
        bumpRow: number,
        bumpCol: number,
        showBlockedText: boolean,
      ) => {
        eng.cameraShake = Math.max(eng.cameraShake, 0.16);
        eng.landingBounceTimer = 0.14;
        eng.bumpTimer = 0.12;
        eng.bumpDirRow = dRow;
        eng.bumpDirCol = dCol;
        playRoadsterSound('blocked', mutedRef.current);
        haptic('warning');
        if (showBlockedText) {
          addFloatingText(bumpRow, bumpCol, 'BLOCKED', '#fb923c');
        }
      };

      // Bottom edge boundary check (row 0) - no 190ms hop lockout
      if (dRow < 0 && eng.playerRow <= 0) {
        triggerBlockedBump(0, Math.round(eng.playerCol), false);
        continue;
      }

      const targetRow = Math.max(0, eng.playerRow + dRow);

      if (!eng.lanes.has(targetRow)) {
        eng.lanes.set(
          targetRow,
          generateLane(targetRow, eng.seedBase, eng.lanes.get(targetRow - 1)),
        );
      }
      const targetLane = eng.lanes.get(targetRow)!;

      let targetCol: number;
      if (
        dCol === 0 &&
        targetLane.type === 'canal' &&
        targetLane.waterMode !== 'lilypad'
      ) {
        targetCol = Math.max(0, Math.min(GRID_COLS - 1, eng.playerCol));
      } else {
        let baseCol = Math.round(eng.playerCol);
        if (
          dCol === 0 &&
          currentLane?.type === 'canal' &&
          currentLane.speed !== 0
        ) {
          if (currentLane.speed < 0) {
            baseCol = Math.floor(eng.playerCol + 0.35);
          } else {
            baseCol = Math.ceil(eng.playerCol - 0.35);
          }
        }
        const rawTargetCol = baseCol + dCol;
        // Left/Right corridor boundary check (col 0 and col 8) - no 190ms hop lockout
        if (
          (dCol < 0 && rawTargetCol < 0) ||
          (dCol > 0 && rawTargetCol >= GRID_COLS)
        ) {
          triggerBlockedBump(targetRow, Math.max(0, Math.min(GRID_COLS - 1, baseCol)), false);
          continue;
        }
        targetCol = Math.max(0, Math.min(GRID_COLS - 1, rawTargetCol));

        // If hopping off a moving log onto a grass/plaza row and the rounded column has a tree,
        // check if the adjacent column under the player's hull is clear so the player isn't trapped.
        if (
          dCol === 0 &&
          (targetLane.type === 'plaza' || targetLane.type === 'hazard') &&
          targetLane.trees.includes(targetCol)
        ) {
          const altFloor = Math.max(0, Math.floor(eng.playerCol));
          const altCeil = Math.min(GRID_COLS - 1, Math.ceil(eng.playerCol));
          if (!targetLane.trees.includes(altFloor)) {
            targetCol = altFloor;
          } else if (!targetLane.trees.includes(altCeil)) {
            targetCol = altCeil;
          }
        }
      }

      // Blocked by 3D isometric barrier / tree / boulder on plaza lane - no 190ms hop lockout
      if (
        (targetLane.type === 'plaza' || targetLane.type === 'hazard') &&
        targetLane.trees.includes(Math.round(targetCol))
      ) {
        triggerBlockedBump(targetRow, Math.round(targetCol), true);
        continue;
      }

      // Check close-call near-miss on leaving a highway or hyperloop lane
      if (
        currentLane &&
        (currentLane.type === 'highway' || currentLane.type === 'hyperloop')
      ) {
        awardCloseCall(eng, currentLane, eng.playerCol, now);
      }

      eng.hopFromRow = eng.playerRow;
      eng.hopFromCol = eng.playerCol;
      eng.hopToRow = targetRow;
      eng.hopToCol = targetCol;
      eng.hopProgress = 0;
      eng.hopZ = 0;

      playRoadsterSound('hop', mutedRef.current);
      haptic('selection');
      spawnThrusterBurst(eng.playerCol, eng.playerRow, 14);

      if (targetRow > eng.maxRowReached) {
        const rowDelta = targetRow - eng.maxRowReached;
        eng.maxRowReached = targetRow;
        setMaxRow(targetRow);

        const nextMult = Number(
          Math.min(
            5.0,
            Math.max(
              eng.multiplier,
              1.0 + Math.floor(targetRow / CHECKPOINT_INTERVAL) * 0.5,
            ),
          ).toFixed(1),
        );
        eng.multiplier = nextMult;
        setMultiplier(nextMult);

        const nextScore = Math.round(
          targetRow + eng.bonusScore + (rowDelta > 0 ? (nextMult - 1) * 2 : 0),
        );
        const committedScore = Math.max(targetRow, nextScore);
        eng.score = committedScore;
        setScore(committedScore);

        if (committedScore > highScoreRef.current) {
          const updated = saveRoadsterHighScore(committedScore);
          highScoreRef.current = updated;
          setHighScore(updated);
          setNewRecord(true);
        }
      }
    }
  }, [addFloatingText, awardCloseCall, spawnThrusterBurst]);

  const lastButtonHopRef = useRef(0);
  const handleButtonHop = useCallback(
    (dRow: number, dCol: number) =>
      (e: React.SyntheticEvent) => {
        e.preventDefault();
        if (isPausedRef.current || statusRef.current !== 'playing') return;
        const now = performance.now();
        if (e.type === 'pointerdown') {
          lastButtonHopRef.current = now;
          if (dRow === 1 && dCol === 0) {
            heldForwardRef.current = true;
            holdStartTimeRef.current = now;
            lastAutoHopTimeRef.current = now;
          }
          queueHop(dRow, dCol);
          return;
        }
        // Ignore synthetic click fired on pointer release after pointerdown (whether quick tap or multi-second hold)
        if (
          e.type === 'click' &&
          lastButtonHopRef.current > 0 &&
          now - lastButtonHopRef.current < 30000
        ) {
          lastButtonHopRef.current = 0;
          return;
        }
        queueHop(dRow, dCol);
      },
    [queueHop],
  );

  // Keyboard controls (Space / Up / W to hop forward, Left / Right / A / D to steer, Down / S to hop back, P / Esc to pause)
  useEffect(() => {
    if (status !== 'playing' || isBreakPaused) {
      heldForwardRef.current = false;
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (!e.repeat) {
          e.preventDefault();
          if (e.key === 'Escape' && optionsMenuOpenRef.current) {
            setOptionsMenuOpen(false);
            return;
          }
          handleTogglePause();
        }
        return;
      }
      if (isPausedRef.current) return;
      if (
        e.key === 'ArrowUp' ||
        e.key === 'w' ||
        e.key === 'W' ||
        e.key === ' '
      ) {
        e.preventDefault();
        if (!e.repeat) {
          const now = performance.now();
          heldForwardRef.current = true;
          holdStartTimeRef.current = now;
          lastAutoHopTimeRef.current = now;
          queueHop(1, 0);
        }
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (!e.repeat) queueHop(-1, 0);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        if (!e.repeat) queueHop(0, -1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        if (!e.repeat) queueHop(0, 1);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowUp' ||
        e.key === 'w' ||
        e.key === 'W' ||
        e.key === ' '
      ) {
        heldForwardRef.current = false;
        engineRef.current.isPreparingHop = false;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleTogglePause, isBreakPaused, queueHop, status]);

  // Tab-blur / visibilitychange safety reset + auto-pause while playing
  useEffect(() => {
    const resetGestureState = () => {
      pointerStartRef.current = null;
      engineRef.current.isPreparingHop = false;
      heldForwardRef.current = false;
    };
    const handleBlur = () => {
      resetGestureState();
      if (statusRef.current === 'playing' && !isBreakPausedRef.current) {
        setIsPaused(true);
      }
    };
    const handleVisibility = () => {
      if (document.hidden) {
        resetGestureState();
        if (statusRef.current === 'playing' && !isBreakPausedRef.current) {
          setIsPaused(true);
        }
      }
    };
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Authentic Crossy Road touch controls: hold-to-crouch ("posie"), >= 18px cardinal swipe, tap-to-hop forward
  const pointerStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    swiped: boolean;
  } | null>(null);

  const handleCanvasPointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    if (statusRef.current !== 'playing' || isPausedRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    engineRef.current.isPreparingHop = true;
    pointerStartRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      swiped: false,
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active OS pointer
    }
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    const ptr = pointerStartRef.current;
    if (
      statusRef.current !== 'playing' ||
      isPausedRef.current ||
      !ptr ||
      ptr.pointerId !== e.pointerId ||
      ptr.swiped
    ) {
      return;
    }
    const dx = e.clientX - ptr.x;
    const dy = e.clientY - ptr.y;
    if (Math.hypot(dx, dy) >= 18) {
      ptr.swiped = true;
      engineRef.current.isPreparingHop = false;
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ptr = pointerStartRef.current;
    if (!ptr || ptr.pointerId !== e.pointerId) return;
    pointerStartRef.current = null;
    engineRef.current.isPreparingHop = false;
    if (statusRef.current !== 'playing' || isPausedRef.current) return;
    if (ptr.swiped) return;

    const dx = e.clientX - ptr.x;
    const dy = e.clientY - ptr.y;
    if (Math.hypot(dx, dy) >= 18) {
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    } else {
      queueHop(1, 0);
    }
  };

  // Main 60fps Isometric Physics & Canvas Loop (kept alive across pause, resize, mute, and vehicle swaps)
  const isLoopActive = status === 'playing' || status === 'crashing';
  useEffect(() => {
    if (!isLoopActive) return;
    let rafId = 0;
    let lastTime = performance.now();

    const renderSceneNow = (eng: RoadsterEngineState, now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const cw = canvasDimsRef.current.width;
      const ch = canvasDimsRef.current.height;
      const dpr =
        typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, 2.5)
          : 1;
      if (dpr !== 1) {
        ctx.save();
        ctx.scale(dpr, dpr);
        renderRoadsterScene(ctx, eng, cw, ch, now);
        ctx.restore();
      } else {
        renderRoadsterScene(ctx, eng, cw, ch, now);
      }
    };

    const tick = (now: number) => {
      const eng = engineRef.current;
      if (isPausedRef.current) {
        lastTime = now;
        renderSceneNow(eng, now);
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Crashing sub-state (~400ms beat): camera shake, particles, squash/sink before Revive or Game Over
      if (statusRef.current === 'crashing') {
        eng.crashTimer = (eng.crashTimer ?? 0) + dt;
        if (eng.cameraShake > 0) {
          eng.cameraShake = Math.max(0, eng.cameraShake - dt * 2.1);
        }
        eng.lanes.forEach((lane) => {
          advanceLaneObstacles(lane, dt);
        });
        eng.particles = eng.particles.filter((p) => {
          p.life += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.z !== undefined && p.vz !== undefined) {
            p.z = Math.max(0, p.z + p.vz * dt);
          }
          return p.life < p.maxLife;
        });
        eng.floatingTexts = eng.floatingTexts.filter((ft) => {
          ft.life += dt;
          return ft.life < ft.maxLife;
        });
        renderSceneNow(eng, now);

        if (eng.crashTimer >= 0.4) {
          const reason =
            pendingCrashRef.current?.reason || 'Roadster impact detected!';
          if (
            !isBreakMode &&
            flashcardsEnabledRef.current &&
            !reviveUsedRef.current &&
            activeCardsLenRef.current > 0
          ) {
            setModalReason('crash');
            setCrashReason(reason);
            setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
            statusRef.current = 'revive-quiz';
            setStatus('revive-quiz');
          } else {
            setCrashReason(reason);
            statusRef.current = 'gameover';
            setStatus('gameover');
          }
          return;
        }

        rafId = requestAnimationFrame(tick);
        return;
      }

      if (eng.invulnerableTimer > 0) {
        eng.invulnerableTimer = Math.max(0, eng.invulnerableTimer - dt);
      }
      if (eng.thrustBurstTimer > 0) {
        eng.thrustBurstTimer = Math.max(0, eng.thrustBurstTimer - dt);
      }
      if (eng.cameraShake > 0) {
        eng.cameraShake = Math.max(0, eng.cameraShake - dt * 2.4);
      }
      if (eng.landingBounceTimer > 0) {
        eng.landingBounceTimer = Math.max(0, eng.landingBounceTimer - dt);
      }
      if (eng.bargeBounceTimer > 0) {
        eng.bargeBounceTimer = Math.max(0, eng.bargeBounceTimer - dt);
      }
      if ((eng.bumpTimer ?? 0) > 0) {
        eng.bumpTimer = Math.max(0, (eng.bumpTimer ?? 0) - dt);
      }
      if ((eng.snapZCarry ?? 0) > 0) {
        eng.snapZCarry = Math.max(
          0,
          (eng.snapZCarry ?? 0) * Math.exp(-22 * dt) - dt * 45,
        );
      }

      // Smooth shortest-angle yaw interpolation
      eng.renderFacingAngle = lerpShortestAngle(
        eng.renderFacingAngle ?? eng.facingAngle,
        eng.facingAngle,
        dt,
        26,
      );

      // Deliberate keyboard / HOP-button hold-to-auto-hop (240ms initial delay, 210ms repeat)
      if (
        heldForwardRef.current &&
        eng.hopProgress >= 1 &&
        eng.inputQueue.length === 0
      ) {
        const holdElapsed = now - holdStartTimeRef.current;
        if (
          holdElapsed >= 240 &&
          now - lastAutoHopTimeRef.current >= 210
        ) {
          lastAutoHopTimeRef.current = now;
          eng.isPreparingHop = false;
          queueHop(1, 0);
        }
      }

      // 1. Execute queued input BEFORE advancing hopProgress, carrying remaining sub-frame dt into chained hops
      if (eng.hopProgress >= 1 && eng.inputQueue.length > 0) {
        processInputQueue(now);
      }

      let hopDt = dt;
      let hopIterations = 0;
      while (eng.hopProgress < 1 && hopDt > 0 && hopIterations < 3) {
        hopIterations++;
        const timeToFinish = (1 - eng.hopProgress) * HOP_DURATION_SEC;
        if (hopDt >= timeToFinish) {
          hopDt -= timeToFinish;
          eng.hopProgress = 1;
          eng.renderRow = eng.hopToRow;
          eng.renderCol = eng.hopToCol;
          eng.hopZ = 0;
          if (finalizeHopLanding(eng, now)) {
            return;
          }
          if (eng.inputQueue.length > 0) {
            processInputQueue(now);
          } else {
            break;
          }
        } else {
          eng.hopProgress = Math.min(1, eng.hopProgress + hopDt / HOP_DURATION_SEC);
          hopDt = 0;
          const t = eng.hopProgress;
          const eased = easeCrossyHopProgress(t);
          eng.renderRow = eng.hopFromRow + (eng.hopToRow - eng.hopFromRow) * eased;
          eng.renderCol = eng.hopFromCol + (eng.hopToCol - eng.hopFromCol) * eased;
          eng.hopZ = calculateHopZ(t, DEFAULT_HOP_ELEVATION);

          if (t >= 0.5) {
            const destLane = eng.lanes.get(eng.hopToRow);
            if (destLane) {
              collectChipFromLane(eng, destLane, eng.hopToCol);
            }
          }
          break;
        }
      }

      // 2. Continuous SpaceX cold-gas thruster spark emitter underneath hovering vehicle
      if (Math.random() < 0.78) {
        eng.particles.push({
          x: eng.renderCol + (Math.random() - 0.5) * 0.24,
          y: eng.renderRow - 0.22,
          z: 5 + eng.hopZ * 0.6,
          vx: (Math.random() - 0.5) * 0.45,
          vy: -(1.2 + Math.random() * 1.6),
          vz: -4 + Math.random() * 6,
          life: 0,
          maxLife: 0.18 + Math.random() * 0.16,
          color: Math.random() < 0.55 ? '#38bdf8' : '#fb923c',
          size: 1.8 + Math.random() * 2.0,
          kind: 'thruster',
        });
      }

      // 3. Generate upcoming procedural lanes ahead of camera (CrossyGame.ts newRow with previousRow coordination)
      const maxNeededRow = Math.ceil(eng.cameraRow) + 22;
      for (let r = Math.floor(eng.cameraRow) - 6; r <= maxNeededRow; r++) {
        if (r >= -5 && !eng.lanes.has(r)) {
          eng.lanes.set(
            r,
            generateLane(r, eng.seedBase, eng.lanes.get(r - 1)),
          );
        }
      }

      // 4. Advance Tesla traffic, ASDS logs/barges, Starship trains + nearby crossing bell warning
      let nearbyTrackWarning = false;
      eng.lanes.forEach((lane) => {
        const { starshipJustLaunched } = advanceLaneObstacles(lane, dt);
        const rowDist = Math.abs(lane.index - eng.renderRow);
        if (starshipJustLaunched && rowDist <= 4) {
          eng.cameraShake = Math.max(eng.cameraShake, 0.5);
          playRoadsterSound('train', mutedRef.current);
        }
        if (
          lane.type === 'hyperloop' &&
          rowDist <= 6 &&
          lane.warningTimer >= 2.1 &&
          !lane.trainActive
        ) {
          nearbyTrackWarning = true;
        }
      });
      if (nearbyTrackWarning && now - lastBellTimeRef.current >= 900) {
        lastBellTimeRef.current = now;
        playRoadsterSound('bell', mutedRef.current);
      }

      // 5. Advance particles & floating texts
      eng.particles = eng.particles.filter((p) => {
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.z !== undefined && p.vz !== undefined) {
          p.z = Math.max(0, p.z + p.vz * dt);
        }
        return p.life < p.maxLife;
      });

      eng.floatingTexts = eng.floatingTexts.filter((ft) => {
        ft.life += dt;
        return ft.life < ft.maxLife;
      });

      // 6. Unified single-lerp Crossy camera tracking (1 - Math.exp(-10 * dt))
      const creepSpeed = 0.10 + Math.min(0.12, eng.maxRowReached * 0.002);
      eng.cameraRow += creepSpeed * dt;
      const desiredCameraRow =
        eng.maxRowReached > 0
          ? eng.renderRow + CAMERA_LOOKAHEAD_ROWS
          : eng.renderRow;
      if (desiredCameraRow > eng.cameraRow) {
        eng.cameraRow = desiredCameraRow;
      }
      eng.cameraCol = Math.max(2.0, Math.min(6.0, eng.renderCol));

      const horizonLag = eng.cameraRow - eng.renderRow;
      const isHorizonWarningNow = horizonLag >= HORIZON_WARNING_DISTANCE;
      if (isHorizonWarningNow !== horizonWarningRef.current) {
        horizonWarningRef.current = isHorizonWarningNow;
        setHorizonWarning(isHorizonWarningNow);
        if (isHorizonWarningNow) {
          haptic('warning');
        }
      }

      if (typeof window !== 'undefined') {
        (window as unknown as { __roadsterEngine?: RoadsterEngineState }).__roadsterEngine = eng;
      }

      const cw = canvasDimsRef.current.width;
      const ch = canvasDimsRef.current.height;
      const { tileWidth, tileHeight } = computeResponsiveTileSize(cw, ch);
      const isPortrait = ch > cw * 1.2;
      const verticalRatio = isPortrait ? 0.62 : 0.66;
      const targetOffset = computeTargetCameraOffset(
        eng.cameraRow,
        eng.cameraCol,
        cw,
        ch,
        tileWidth,
        tileHeight,
        verticalRatio,
      );
      // Guarantee player stays completely visible above mobile D-pad clearance
      const playerScreen = projectGridTile(
        eng.renderRow,
        eng.renderCol,
        tileWidth,
        tileHeight,
        targetOffset,
      );
      const maxScreenY = ch - Math.max(120, tileHeight * 2.2);
      if (playerScreen.isoY > maxScreenY) {
        targetOffset.y -= playerScreen.isoY - maxScreenY;
      }
      eng.cameraOffset = lerpCameraOffset(
        eng.cameraOffset,
        targetOffset,
        dt,
        10,
      );

      // 7. Fair mid-hop lane handoff, uninterrupted barge carrying & collision
      const isChangingRow = eng.hopToRow !== eng.hopFromRow;
      let activeLaneRow: number | null;
      if (eng.hopProgress < 1) {
        if (eng.hopProgress < 0.38) {
          activeLaneRow = eng.hopFromRow;
        } else if (eng.hopProgress < 0.68) {
          // Brief mid-air apex grace over the lane seam while still collecting destination items
          activeLaneRow = isChangingRow ? null : eng.hopToRow;
          const destLane = eng.lanes.get(eng.hopToRow);
          if (destLane) {
            collectChipFromLane(eng, destLane, eng.renderCol);
          }
        } else {
          activeLaneRow = eng.hopToRow;
        }
      } else {
        activeLaneRow = eng.playerRow;
      }

      const currentLane =
        activeLaneRow !== null ? eng.lanes.get(activeLaneRow) : undefined;
      let effectiveCrash = false;
      let crashMsg = 'Roadster impact detected!';
      let isWaterCrash = false;

      if (currentLane) {
        const checkCol =
          eng.hopProgress < 1 ? eng.renderCol : eng.playerCol;
        const check = checkLaneCollision(currentLane, checkCol);

        // Always carry vehicle across Canal / center on LilyPad / collect chips even when invulnerableTimer > 0
        if (
          eng.hopProgress >= 1 &&
          currentLane.type === 'canal' &&
          !check.crashed
        ) {
          if (check.landedPadX !== undefined) {
            eng.playerCol += (check.landedPadX - eng.playerCol) * Math.min(1, dt * 12);
            eng.renderCol = eng.playerCol;
          } else if (check.bargeCarrySpeed) {
            eng.playerCol += check.bargeCarrySpeed * dt;
            eng.renderCol = eng.playerCol;
            if (eng.playerCol < -0.55 || eng.playerCol > GRID_COLS - 0.45) {
              if (eng.invulnerableTimer > 0) {
                eng.playerCol = Math.max(0, Math.min(GRID_COLS - 1, eng.playerCol));
                eng.renderCol = eng.playerCol;
              } else {
                check.crashed = true;
                check.reason = 'Carried off the edge of the Plasma Canal!';
              }
            } else {
              collectChipFromLane(eng, currentLane, eng.playerCol);
            }
          }
        }

        // Only drown in water when landed (hopProgress >= 1)
        const laneCrash =
          currentLane.type === 'canal' && eng.hopProgress < 1
            ? false
            : check.crashed;
        if (laneCrash) {
          effectiveCrash = true;
          crashMsg = check.reason || crashMsg;
          isWaterCrash = currentLane.type === 'canal';
        }
      }

      const fellBehindCamera =
        eng.renderRow < eng.cameraRow - HORIZON_DEATH_DISTANCE;

      if (eng.invulnerableTimer <= 0 && (effectiveCrash || fellBehindCamera)) {
        const reason = fellBehindCamera
          ? 'Outrun by the advancing Starbase Horizon!'
          : crashMsg;
        const crashType: 'impact' | 'water' | 'horizon' = fellBehindCamera
          ? 'horizon'
          : isWaterCrash
            ? 'water'
            : 'impact';

        eng.cameraShake = 1.0;
        eng.hp = 0;
        eng.crashType = crashType;
        eng.crashTimer = 0;
        eng.inputQueue = [];
        eng.isPreparingHop = false;
        heldForwardRef.current = false;
        pendingCrashRef.current = { reason, crashType };

        playRoadsterSound(
          crashType === 'water' ? 'splash' : 'crash',
          mutedRef.current,
        );
        haptic('heavy');

        const isWaterSplash = crashType === 'water';
        for (let i = 0; i < 20; i++) {
          eng.particles.push({
            x: eng.renderCol + (Math.random() - 0.5) * 0.45,
            y: eng.renderRow + (Math.random() - 0.5) * 0.45,
            z: 4 + Math.random() * 10,
            vx: (Math.random() - 0.5) * 3.6,
            vy: (Math.random() - 0.5) * 3.6,
            vz: 12 + Math.random() * 20,
            life: 0,
            maxLife: 0.36 + Math.random() * 0.24,
            color: isWaterSplash
              ? i % 2 === 0
                ? '#71d7ff'
                : '#ffffff'
              : i % 2 === 0
                ? '#fb7185'
                : '#fbbf24',
            size: 2.6 + Math.random() * 2.2,
            kind: isWaterSplash ? 'splash' : 'burst',
          });
        }

        statusRef.current = 'crashing';
        setStatus('crashing');
        renderSceneNow(eng, now);
        rafId = requestAnimationFrame(tick);
        return;
      }

      // 8. Render Bird's-Eye Top-Down Crossy Road Scene with Retina DPR Scaling
      renderSceneNow(eng, now);

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    collectChipFromLane,
    finalizeHopLanding,
    isBreakMode,
    isLoopActive,
    processInputQueue,
    queueHop,
  ]);

  const [isShuffled, setIsShuffled] = useState(false);

  const orderedCards = useMemo(() => {
    if (!isShuffled) return activeCards;
    return shuffle(activeCards);
  }, [activeCards, isShuffled]);

  // Flashcard question for Checkpoint / Revive
  const currentCard: SRSCard | null = useMemo(() => {
    if (orderedCards.length === 0) return null;
    return orderedCards[cardIndex % orderedCards.length];
  }, [orderedCards, cardIndex]);

  const resolvedPrompt = useMemo(() => {
    if (!currentCard) return null;
    return resolvePromptAndAnswer(currentCard, 'smart', true);
  }, [currentCard]);

  const mcOptions = useMemo(() => {
    if (!currentCard || !resolvedPrompt) return null;
    return buildMultipleChoiceOptions(
      currentCard,
      activeCards,
      resolvedPrompt.answerSide,
      questionSeed,
    );
  }, [activeCards, currentCard, questionSeed, resolvedPrompt]);

  const handleReviveAnswer = useCallback(
    (isCorrect: boolean) => {
      if (currentCard) {
        if (!isCorrect) {
          optionalStore?.recordCardMiss(currentCard.id, 'game');
        }
      }
      setCardIndex((i) => i + 1);
      setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
      setWrittenDraft('');

      const eng = engineRef.current;

      if (modalReason === 'checkpoint') {
        if (isCorrect) {
          const nextMult = Number(
            Math.min(5.0, eng.multiplier + 0.5).toFixed(1),
          );
          eng.multiplier = nextMult;
          setMultiplier(nextMult);
          eng.bonusScore += 15;
          const nextScore = eng.score + 15;
          eng.score = nextScore;
          setScore(nextScore);
          if (nextScore > highScoreRef.current) {
            const updated = saveRoadsterHighScore(nextScore);
            highScoreRef.current = updated;
            setHighScore(updated);
            setNewRecord(true);
          }
          playRoadsterSound('chip', mutedRef.current);
          addFloatingText(
            eng.playerRow,
            eng.playerCol,
            'SUPERCHARGED +15',
            '#2dd4bf',
          );
        }
        eng.invulnerableTimer = 1.5;
        eng.inputQueue = [];
        eng.isPreparingHop = false;
        heldForwardRef.current = false;
        horizonWarningRef.current = false;
        setHorizonWarning(false);
        statusRef.current = 'playing';
        setStatus('playing');
        return;
      }

      // Crash revive flow (1-life rule: one flashcard chance per run)
      setReviveUsed(true);
      reviveUsedRef.current = true;
      if (isCorrect) {
        eng.invulnerableTimer = 2.2;
        eng.playerCol = 4;
        eng.hopProgress = 1;
        eng.hopZ = 0;
        eng.snapZCarry = 0;
        eng.renderRow = eng.playerRow;
        eng.renderCol = eng.playerCol;
        eng.hopFromRow = eng.playerRow;
        eng.hopToRow = eng.playerRow;
        eng.hopFromCol = eng.playerCol;
        eng.hopToCol = eng.playerCol;
        eng.facingAngle = 0;
        eng.renderFacingAngle = 0;
        eng.inputQueue = [];
        eng.crashType = undefined;
        eng.crashTimer = undefined;
        eng.isPreparingHop = false;
        heldForwardRef.current = false;
        eng.cameraRow = Math.max(0, eng.playerRow - 1.5);
        horizonWarningRef.current = false;
        setHorizonWarning(false);
        eng.lanes.set(eng.playerRow, {
          index: eng.playerRow,
          type: 'plaza',
          speed: 0,
          obstacles: [],
          trees: [],
          barriers: [],
          items: [],
          warningTimer: 0,
          trainActive: false,
        });
        eng.hp = 1;
        playRoadsterSound('chip', mutedRef.current);
        addFloatingText(eng.playerRow, 4, 'THRUSTERS ONLINE!', '#38bdf8');
        statusRef.current = 'playing';
        setStatus('playing');
      } else {
        statusRef.current = 'gameover';
        setStatus('gameover');
      }
    },
    [
      addFloatingText,
      currentCard,
      modalReason,
      optionalStore,
    ],
  );

  const handleWrittenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedPrompt || !writtenDraft.trim()) return;
    const result = checkWrittenAnswer(
      writtenDraft,
      resolvedPrompt.answerText,
    );
    handleReviveAnswer(result.correct);
  };

  const handleRestart = useCallback(() => {
    initEngine();
    heldForwardRef.current = false;
    pointerStartRef.current = null;
    pendingCrashRef.current = null;
    horizonWarningRef.current = false;
    setIsPaused(false);
    setHorizonWarning(false);
    setScore(0);
    setMaxRow(0);
    setMultiplier(1.0);
    setNewRecord(false);
    setReviveUsed(false);
    reviveUsedRef.current = false;
    setCrashReason('');
    setWrittenDraft('');
    setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
    statusRef.current = 'playing';
    setStatus('playing');
  }, [initEngine]);

  // Keyboard shortcuts for Revive Quiz (1-4) and Game Over (Enter/Space)
  useEffect(() => {
    if (status === 'playing') return;
    const onModalKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (status === 'revive-quiz' && quizInputMode === 'mcq' && mcOptions) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < mcOptions.options.length) {
          e.preventDefault();
          handleReviveAnswer(idx === mcOptions.correctIndex);
        }
      } else if (status === 'gameover') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (isBreakMode && onFinishBreak) {
            onFinishBreak(score);
          } else {
            handleRestart();
          }
        }
      }
    };
    window.addEventListener('keydown', onModalKey);
    return () => window.removeEventListener('keydown', onModalKey);
  }, [
    handleRestart,
    handleReviveAnswer,
    isBreakMode,
    mcOptions,
    onFinishBreak,
    quizInputMode,
    score,
    status,
  ]);

  const stageInfo = useMemo(() => getStageInfo(maxRow), [maxRow]);
  const hopsToCheckpoint = useMemo(
    () => getHopsUntilCheckpoint(maxRow),
    [maxRow],
  );
  const checkpointProgressPct = useMemo(
    () =>
      Math.round(
        ((CHECKPOINT_INTERVAL - hopsToCheckpoint) / CHECKPOINT_INTERVAL) * 100,
      ),
    [hopsToCheckpoint],
  );

  const activeVehicleSpec = useMemo(
    () =>
      ROADSTER_FLEET.find((v) => v.id === vehicleId) || ROADSTER_FLEET[0],
    [vehicleId],
  );

  return (
    <div
      data-testid="crossy-road-mode"
      style={{ touchAction: 'none' }}
      className="relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-2.5 pb-2.5 sm:px-5 sm:pb-4 bg-[var(--bg-base)] text-[var(--text-primary)]"
    >
      {/* Top Liquid Glass Mission Telemetry Header (Consolidated Non-Overlapping Rows) */}
      <header
        className="relative shrink-0 w-full max-w-5xl mx-auto z-50"
        style={{
          paddingTop:
            'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.35rem)',
        }}
      >
        <div className="relative !overflow-visible flex flex-col gap-1.5 sm:gap-2 rounded-full sm:rounded-2xl p-1.5 sm:px-4 sm:py-2.5 bg-[#090d16]/90 border border-white/10 text-white backdrop-blur-xl shadow-2xl">
          {!isBreakMode && onSwitchMode && (
            <div className="hidden md:flex items-center justify-between pb-1.5 border-b border-white/10">
              <StudyModeSwitcher
                currentMode="roadster"
                onSelectMode={onSwitchMode}
                compact
                includeAllGames
              />
              {onSelectSource && (
                <StudySourceSelector
                  currentDeckId={deck.id}
                  currentDeckName={deck.name}
                  onSelectSource={onSelectSource}
                  compact
                  align="right"
                />
              )}
            </div>
          )}

          {/* Row 1: Stage + Score + High Score (Left) | Multiplier + Audio + Shuffle + Restart (Right) */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 sm:flex-1">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full sm:rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
                  aria-label="Exit Roadster Game"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <div className="hidden sm:flex flex-col min-w-0 flex-1 overflow-hidden">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Rocket className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span
                    data-testid="roadster-stage-label"
                    className="text-[10px] sm:text-[11px] font-mono font-bold tracking-wider uppercase text-slate-300 truncate max-w-full sm:max-w-none"
                  >
                    {stageInfo.fullLabel}
                  </span>
                </div>
                {/* On desktop/tablet, display Score & Top in header; on mobile, keep in DOM for test assertions while the giant arcade HUD displays it on canvas */}
                <div className="hidden sm:flex items-center gap-2.5 text-xs tabular-nums">
                  <span className="font-mono font-extrabold text-white tracking-tight">
                    SCORE: <span data-testid="roadster-score">{score}</span>
                  </span>
                  <span className="text-[11px] font-mono text-amber-400 inline-flex items-center gap-1 font-semibold">
                    <Trophy className="h-3 w-3" />
                    TOP <span data-testid="roadster-high-score">{highScore}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* In DOM on mobile (<sm) so tests running in narrow/mobile viewport find roadster-score & roadster-high-score */}
            <div className="sm:hidden sr-only" aria-hidden="true">
              SCORE: <span data-testid="roadster-score-mobile">{score}</span>
              TOP <span data-testid="roadster-high-score-mobile">{highScore}</span>
            </div>

            <div className="flex items-center gap-1 sm:gap-2 text-xs tabular-nums shrink-0 ml-auto sm:ml-0">
              {!isBreakMode && <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />}
              <span
                data-testid="roadster-multiplier"
                title="Multiplier grows by +0.2x per FSD Chip and +0.5x per 15-hop Checkpoint (max 5.0x)"
                className="inline-flex h-9 sm:h-auto items-center justify-center gap-1 rounded-full sm:rounded-xl bg-sky-950/70 border border-sky-400/30 px-2.5 sm:py-1 font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-sky-300"
              >
                <span className="hidden sm:inline">MULTIPLIER </span>x{multiplier.toFixed(1)}
              </span>

              <button
                type="button"
                data-testid="roadster-pause-toggle"
                onClick={handleTogglePause}
                disabled={status !== 'playing'}
                className={`inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full sm:rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer ${
                  isPaused ? 'border-sky-400/60 bg-sky-500/20 text-sky-300' : ''
                }`}
                aria-label={isPaused ? 'Resume Game' : 'Pause Game'}
                title={isPaused ? 'Resume (P / Esc)' : 'Pause (P / Esc)'}
              >
                {isPaused ? (
                  <Play className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </button>

              {!isBreakMode && (
                <>
                  <button
                    type="button"
                    data-testid="roadster-flashcards-toggle"
                    onClick={handleToggleFlashcards}
                    className={`inline-flex h-9 px-3 sm:min-w-0 sm:h-8 sm:px-2.5 items-center justify-center gap-1.5 rounded-full sm:rounded-xl border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
                      flashcardsEnabled
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                        : 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                    }`}
                    aria-label={
                      flashcardsEnabled
                        ? 'Disable Flashcards (Pure Arcade Mode)'
                        : 'Enable Flashcards'
                    }
                    title={
                      flashcardsEnabled
                        ? 'Flashcards active. Click for Pure Arcade (no flashcards)'
                        : 'Pure Arcade active (no flashcards). Click to enable flashcards'
                    }
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {flashcardsEnabled ? 'Cards: On' : 'Cards: Off'}
                    </span>
                    <span className="sm:hidden">
                      {flashcardsEnabled ? 'Cards' : 'Arcade'}
                    </span>
                  </button>

                  {/* Compact Overflow Menu: Fleet, Mute, Shuffle */}
                  <div className="relative">
                    <button
                      type="button"
                      data-testid="roadster-options-menu"
                      onClick={() => setOptionsMenuOpen((v) => !v)}
                      className="inline-flex h-9 w-9 sm:w-auto sm:h-8 px-0 sm:px-2.5 items-center justify-center gap-1.5 rounded-full sm:rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer text-xs font-semibold"
                      aria-label="Roadster Fleet & Controls"
                      title="Vehicle Fleet, Audio & Controls"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Fleet &amp; Audio</span>
                    </button>

                    {optionsMenuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-40"
                          onClick={() => setOptionsMenuOpen(false)}
                        />
                        <div className="absolute right-0 top-full mt-2 z-50 w-64 rounded-3xl sm:rounded-2xl border border-white/15 bg-[#090d16]/95 backdrop-blur-2xl p-3 shadow-2xl space-y-3 text-left">
                        <div>
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                            Vehicle Fleet
                          </span>
                          <p className="text-[10px] text-slate-400 mb-1.5">
                            Vehicle skins are cosmetic only and do not alter speed, handling, or hitboxes.
                          </p>
                          <div
                            data-testid="roadster-fleet-selector"
                            className="grid grid-cols-2 gap-1 rounded-2xl sm:rounded-xl p-1 bg-black/50 border border-white/10"
                            role="group"
                            aria-label="SpaceX and Tesla Vehicle Fleet"
                          >
                            {ROADSTER_FLEET.map((v) => {
                              const active = v.id === vehicleId;
                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  data-testid={`roadster-vehicle-${v.id}`}
                                  onClick={() => handleSelectVehicle(v.id)}
                                  className={`min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-full sm:rounded-lg text-xs font-mono font-semibold text-center truncate transition-all duration-150 cursor-pointer ${
                                    active
                                      ? 'bg-white text-[#0a0c10] font-semibold shadow-xs'
                                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                                  }`}
                                  title={v.subtitle}
                                >
                                  {v.shortLabel}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            data-testid="roadster-mute-toggle"
                            onClick={handleToggleMute}
                            className="flex-1 inline-flex h-10 sm:h-8 items-center justify-center gap-1.5 rounded-full sm:rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all text-xs font-semibold cursor-pointer"
                            aria-label={muted ? 'Unmute Roadster Audio' : 'Mute Roadster Audio'}
                          >
                            {muted ? (
                              <>
                                <VolumeX className="h-3.5 w-3.5" />
                                <span>Unmute</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3.5 w-3.5" />
                                <span>Mute</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            data-testid="roadster-shuffle-toggle"
                            onClick={() => setIsShuffled((v) => !v)}
                            disabled={!flashcardsEnabled}
                            className={`flex-1 inline-flex h-10 sm:h-8 items-center justify-center gap-1.5 rounded-full sm:rounded-xl border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
                              !flashcardsEnabled
                                ? 'opacity-40 border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                                : isShuffled
                                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-300'
                                  : 'border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10'
                            }`}
                            aria-label="Toggle Shuffle Flashcards"
                          >
                            <Shuffle className="h-3.5 w-3.5" />
                            <span>Shuffle</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOptionsMenuOpen(false);
                              handleRestart();
                            }}
                            className="sm:hidden w-full inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all text-xs font-semibold cursor-pointer"
                            aria-label="Restart Roadster Run Mobile"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Restart Run</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                  </div>

                  <button
                    type="button"
                    onClick={handleRestart}
                    className="hidden sm:inline-flex sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                    aria-label="Restart Roadster Run"
                    title="Restart Run"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Compact Next-Flashcard Checkpoint Progress */}
          {!isBreakMode && (
            <div
              data-testid="roadster-next-checkpoint"
              className="hidden sm:inline-flex flex-wrap items-center justify-between w-full gap-1.5 text-[10px] font-mono font-semibold tabular-nums text-slate-300 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 mt-1"
            >
              <span className="inline-flex items-center gap-1">
                <Zap className="h-3 w-3 text-teal-400 shrink-0" />
                {flashcardsEnabled
                  ? `Next Flashcard in ${hopsToCheckpoint} hops`
                  : `Next Supercharger in ${hopsToCheckpoint} hops (Pure Arcade: no flashcard popups)`}
              </span>
              <span
                data-testid="roadster-multiplier-rules"
                className="text-[10px] text-slate-400 hidden sm:inline"
              >
                Multiplier: +0.2x/chip · +0.5x/checkpoint (max 5x) · Stages advance every 10 rows
              </span>
              <span className="text-teal-400 font-bold">
                {checkpointProgressPct}%
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Main Bird's-Eye Orthographic Crossy-Road Viewport */}
      <div
        ref={stageWrapperRef}
        className="relative z-10 flex-1 min-h-0 w-full max-w-5xl mx-auto my-1.5 sm:my-2 flex flex-col items-center justify-center"
      >
        <div className="relative w-full h-full rounded-3xl border border-[var(--border-subtle)] bg-[#050811] overflow-hidden shadow-[var(--shadow-elevated)] flex items-center justify-center">
          {/* Specular Top Edge Liquid Glass Highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/35 to-transparent z-10" />

          <canvas
            ref={canvasRef}
            width={Math.round(canvasDims.width * (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1))}
            height={Math.round(canvasDims.height * (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1))}
            data-testid="roadster-canvas"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={(e) => {
              if (
                pointerStartRef.current &&
                pointerStartRef.current.pointerId !== e.pointerId
              ) {
                return;
              }
              engineRef.current.isPreparingHop = false;
              heldForwardRef.current = false;
              pointerStartRef.current = null;
            }}
            style={{ width: '100%', height: '100%', touchAction: 'none' }}
            className="w-full h-full block cursor-pointer touch-none select-none"
          />

          {/* Classic Crossy Road bold arcade score in top-left, matching reference image */}
          {(status === 'playing' || status === 'crashing') && (
            <div className="pointer-events-none absolute top-3.5 left-4 z-20 flex flex-col items-start gap-1">
              <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight leading-none drop-shadow-[0_4px_6px_rgba(0,0,0,0.9)] select-none">
                {score}
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/60 backdrop-blur-md px-2.5 py-0.5 text-[10px] sm:text-[11px] font-mono text-amber-300 font-bold shadow-lg">
                <Trophy className="h-3 w-3 text-amber-400" />
                TOP {highScore}
              </div>
            </div>
          )}

          {/* Active Vehicle pill top-right */}
          {(status === 'playing' || status === 'crashing') && (
            <div className="pointer-events-none absolute top-3.5 right-4 z-20">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/65 backdrop-blur-md px-3 py-1 text-[10px] sm:text-[11px] font-mono text-slate-200 shadow-lg">
                <span
                  className="h-2 w-2 rounded-full animate-pulse shadow-sm"
                  style={{ backgroundColor: activeVehicleSpec.accentColor }}
                />
                <span className="uppercase tracking-wider font-bold">
                  {activeVehicleSpec.shortLabel}
                </span>
              </div>
            </div>
          )}

          {/* Starbase Horizon Advancing Warning Vignette & Alert Pill */}
          {status === 'playing' && horizonWarning && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 z-10 bg-gradient-to-t from-rose-600/45 via-rose-500/15 to-transparent animate-pulse"
              />
              <div
                data-testid="roadster-horizon-warning"
                role="status"
                className="pointer-events-none absolute top-14 sm:top-4 inset-x-0 z-20 flex justify-center px-3"
              >
                <div className="inline-flex items-center gap-2 rounded-full border border-rose-400/60 bg-rose-950/90 backdrop-blur-md px-3.5 py-1 text-[10px] sm:text-xs font-mono font-bold uppercase tracking-wider text-rose-200 shadow-[0_0_20px_rgba(244,63,94,0.45)] animate-pulse">
                  <span className="h-2 w-2 rounded-full bg-rose-400" />
                  <span>Starbase Horizon Advancing · Hop Forward!</span>
                </div>
              </div>
            </>
          )}

          {/* Pause Overlay */}
          {status === 'playing' && isPaused && (
            <div
              data-testid="roadster-pause-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            >
              <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-[#0c101d]/95 p-6 text-center text-[#f8fafc] shadow-2xl space-y-4">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sky-300">
                  <Pause className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-serif font-bold tracking-tight">
                    Run Paused
                  </h2>
                  <p className="text-xs font-mono text-slate-300">
                    Press P or Esc to resume
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="roadster-resume-button"
                    onClick={handleTogglePause}
                    className="w-full min-h-[44px] rounded-full sm:rounded-xl bg-white text-[#0a0c10] font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors duration-150 hover:bg-slate-200 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Resume Run
                  </button>
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="w-full min-h-[44px] rounded-full sm:rounded-xl border border-white/15 bg-white/5 text-slate-200 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors duration-150 hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restart Run
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bottom Ergonomic Touch D-Pad & Telemetry Banner */}
          {status === 'playing' && (
            <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
              <div className="flex items-center gap-2 pointer-events-auto sm:hidden">
                <button
                  type="button"
                  onPointerDown={handleButtonHop(0, -1)}
                  onClick={handleButtonHop(0, -1)}
                  className="h-11 w-11 min-w-[44px] rounded-full border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Steer Left"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(1, 0)}
                  onPointerUp={() => {
                    heldForwardRef.current = false;
                    engineRef.current.isPreparingHop = false;
                  }}
                  onPointerLeave={() => {
                    heldForwardRef.current = false;
                    engineRef.current.isPreparingHop = false;
                  }}
                  onPointerCancel={() => {
                    heldForwardRef.current = false;
                    engineRef.current.isPreparingHop = false;
                  }}
                  onClick={handleButtonHop(1, 0)}
                  className="h-11 min-w-[92px] px-5 rounded-full bg-sky-400 bg-gradient-to-r from-sky-400 to-teal-400 text-[#0a0c10] font-semibold text-xs flex items-center justify-center gap-1 shadow-[0_0_15px_rgba(56,189,248,0.35)] active:scale-95 transition-all cursor-pointer"
                  aria-label="Hop Forward"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                  <span>HOP</span>
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(-1, 0)}
                  onClick={handleButtonHop(-1, 0)}
                  className="h-11 w-11 min-w-[44px] rounded-full border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Hop Back"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(0, 1)}
                  onClick={handleButtonHop(0, 1)}
                  className="h-11 w-11 min-w-[44px] rounded-full border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Steer Right"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div
                data-testid="roadster-controls-banner"
                className="hidden sm:block rounded-full border border-white/15 bg-black/65 backdrop-blur-md px-4 py-1.5 text-[11px] font-mono font-semibold tracking-wide text-slate-200 shadow-lg text-center"
              >
                TAP / SPACE to Hop • SWIPE or ARROWS to Steer • Multiplier: +0.2x/chip, +0.5x/checkpoint
              </div>

              <div className="hidden sm:block text-center text-[9px] sm:text-[10px] font-mono text-slate-400 select-none whitespace-nowrap sm:whitespace-normal truncate max-w-full">
                Games do not change SRS intervals; misses are listed in Weak Spots
              </div>
            </div>
          )}

          {/* Supercharger Checkpoint / Emergency Revive Flashcard Modal */}
          {status === 'revive-quiz' &&
            currentCard &&
            resolvedPrompt &&
            mcOptions && (
              <div
                data-testid="roadster-revive-modal"
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-2.5 sm:p-4 md:p-6 backdrop-blur-md overflow-y-auto"
              >
                <div
                  className="w-full max-w-lg md:max-w-2xl lg:max-w-3xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[88vh] overflow-y-auto sm:overflow-hidden rounded-3xl p-4 sm:p-6 text-[#f8fafc] bg-[#0c101d]/95 border border-white/15 backdrop-blur-2xl shadow-2xl flex flex-col my-auto scrollbar-thin"
                  style={
                    {
                      '--text-primary': '#f8fafc',
                      '--text-secondary': '#cbd5e1',
                      '--text-tertiary': '#94a3b8',
                      '--surface-card': 'rgba(15, 23, 42, 0.88)',
                      '--surface-elevated': 'rgba(30, 41, 59, 0.94)',
                      '--surface-subtle': 'rgba(30, 41, 59, 0.72)',
                      '--border-subtle': 'rgba(255, 255, 255, 0.14)',
                    } as React.CSSProperties
                  }
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shrink-0 pb-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/90 border border-white/15 px-3 py-1 text-xs font-mono font-bold text-[#f8fafc]">
                      <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      {modalReason === 'checkpoint'
                        ? 'Supercharger Checkpoint (+15 Score)'
                        : 'Answer 1 Card to Revive'}
                    </span>

                    {/* MCQ vs Written Mode Switcher */}
                    <div className="inline-flex items-center rounded-xl bg-[#090d16]/90 border border-white/10 p-0.5 text-[11px] shrink-0">
                      <button
                        type="button"
                        onClick={() => setQuizInputMode('mcq')}
                        className={`inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-lg px-3 py-2 sm:px-2 sm:py-1 font-semibold transition-colors cursor-pointer ${
                          quizInputMode === 'mcq'
                            ? 'bg-white text-[#0a0c10] font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <ListChecks className="h-3 w-3" />
                        MCQ
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizInputMode('written')}
                        className={`inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-lg px-3 py-2 sm:px-2 sm:py-1 font-semibold transition-colors cursor-pointer ${
                          quizInputMode === 'written'
                            ? 'bg-white text-[#0a0c10] font-semibold'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Keyboard className="h-3 w-3" />
                        Written
                      </button>
                    </div>
                  </div>

                  {crashReason && (
                    <p className="text-xs font-mono text-slate-300 shrink-0 mb-2">
                      {crashReason}
                    </p>
                  )}

                  <div className="rounded-2xl bg-slate-900/85 border border-white/15 p-3.5 sm:p-4 text-xs sm:text-sm font-serif font-medium text-[#f8fafc] leading-relaxed sm:max-h-52 sm:overflow-y-auto scrollbar-thin shrink-0 mb-3">
                    <FormattedCardText text={resolvedPrompt.promptText} className="!text-[#f8fafc]" />
                  </div>

                  <div className="sm:flex-1 sm:min-h-0 sm:overflow-y-auto pr-1 space-y-2 sm:space-y-2.5 scrollbar-thin">
                    {quizInputMode === 'mcq' ? (
                      mcOptions.options.map((opt, idx) => (
                        <button
                          key={`revive-opt-${idx}`}
                          type="button"
                          data-testid={`roadster-revive-option-${idx}`}
                          onClick={() =>
                            handleReviveAnswer(idx === mcOptions.correctIndex)
                          }
                          className="flex w-full min-h-[44px] items-start gap-2.5 rounded-full sm:rounded-xl border border-white/15 bg-slate-900/75 px-4 py-2.5 sm:p-3 text-left text-xs sm:text-sm text-[#f8fafc] hover:border-sky-400/50 hover:bg-slate-800/90 transition-colors duration-150 cursor-pointer break-words whitespace-normal"
                        >
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full sm:rounded-md bg-slate-800 border border-white/15 font-mono text-[10px] font-bold tabular-nums text-slate-200 mt-0.5">
                            {idx + 1}
                          </span>
                          <span className="leading-snug break-words whitespace-normal">{opt}</span>
                        </button>
                      ))
                    ) : (
                      <form onSubmit={handleWrittenSubmit} className="space-y-2.5 pt-1">
                        <input
                          type="text"
                          value={writtenDraft}
                          onChange={(e) => setWrittenDraft(e.target.value)}
                          placeholder="Type answer to engage thrusters..."
                          className="input w-full min-h-[44px] rounded-full sm:rounded-xl px-4 sm:px-3 !bg-slate-900/90 !border-white/15 !text-[#f8fafc] placeholder:!text-slate-400"
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="w-full min-h-[44px] rounded-full sm:rounded-xl bg-white text-[#0a0c10] font-semibold py-2.5 text-xs cursor-pointer shadow-md"
                        >
                          Submit &amp; Revive
                        </button>
                      </form>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-white/15 shrink-0 mt-3">
                    <span className="text-[11px] font-mono text-slate-300">
                      Next Flashcard in {hopsToCheckpoint} hops
                    </span>
                    <button
                      type="button"
                      onClick={() => handleReviveAnswer(false)}
                      className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 px-2.5 sm:px-0 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      Skip Revive
                    </button>
                  </div>
                </div>
              </div>
            )}

          {/* Liquid Glass Mission Debrief / Game Over Overlay */}
          {status === 'gameover' && (
            <div
              data-testid="roadster-gameover-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-3 sm:p-4 md:p-6 backdrop-blur-md overflow-y-auto"
            >
              {newRecord && <Confetti />}
              <div
                className="w-full max-w-md md:max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 text-center space-y-3.5 text-[#f8fafc] bg-[#0c101d]/95 border border-white/15 backdrop-blur-2xl shadow-2xl my-auto scrollbar-thin"
                style={
                  {
                    '--text-primary': '#f8fafc',
                    '--text-secondary': '#cbd5e1',
                    '--text-tertiary': '#94a3b8',
                    '--surface-card': 'rgba(15, 23, 42, 0.88)',
                    '--surface-elevated': 'rgba(30, 41, 59, 0.94)',
                    '--border-subtle': 'rgba(255, 255, 255, 0.14)',
                  } as React.CSSProperties
                }
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl glass-inset text-rose-500 dark:text-rose-400">
                  <Trophy className="h-6 w-6" />
                </div>
                {newRecord && (
                  <span className="inline-flex items-center gap-1 rounded-full glass-inset px-3 py-0.5 text-xs font-mono font-bold text-amber-600 dark:text-amber-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    New Roadster Distance Record!
                  </span>
                )}
                <div>
                  <h2 className="text-xl font-serif font-bold tracking-tight text-[var(--text-primary)]">
                    {isBreakMode
                      ? 'Break Run Complete!'
                      : 'Roadster Run Complete'}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {crashReason ||
                      'Telemetry logged across the Starbase corridor.'}
                  </p>
                </div>

                {/* Telemetry Readout Grid */}
                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div className="rounded-2xl glass-inset p-3">
                    <div className="text-xl font-mono font-extrabold text-[var(--text-primary)]">
                      {score}
                    </div>
                    <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      Score
                    </div>
                  </div>
                  <div className="rounded-2xl glass-inset p-3">
                    <div className="text-xl font-mono font-extrabold text-[var(--text-primary)]">
                      x{multiplier.toFixed(1)}
                    </div>
                    <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      Multiplier
                    </div>
                  </div>
                  <div className="rounded-2xl glass-inset p-3">
                    <div className="text-xl font-mono font-extrabold text-amber-600 dark:text-amber-400">
                      {highScore}
                    </div>
                    <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      High Score
                    </div>
                  </div>
                </div>

                {/* Vehicle Fleet Quick-Select for Next Launch */}
                {!isBreakMode && (
                  <div className="pt-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] mb-0.5">
                      Select Fleet Vehicle for Next Launch
                    </div>
                    <p className="text-[10px] text-[var(--text-tertiary)] mb-1.5">
                      Vehicle skins are cosmetic only and do not alter speed, handling, or hitboxes.
                    </p>
                    <div className="grid grid-cols-4 gap-1.5 p-1 rounded-full sm:rounded-xl bg-[#090d16]/90 border border-white/10">
                      {ROADSTER_FLEET.map((v) => {
                        const active = v.id === vehicleId;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => handleSelectVehicle(v.id)}
                            className={`min-h-[44px] sm:min-h-0 py-1.5 px-2 rounded-full sm:rounded-lg text-[11px] font-mono font-semibold transition-all cursor-pointer ${
                              active
                                ? 'bg-white text-[#0a0c10] font-semibold shadow-xs'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {v.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                    <p data-testid="roadster-srs-notice" className="text-[10px] text-[var(--text-tertiary)] mt-2">
                      Arcade reflex game · Roadster runs do not alter your spaced-repetition (SRS) schedule.
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-center gap-3 pt-2">
                  {isBreakMode && onFinishBreak ? (
                    <button
                      type="button"
                      data-testid="roadster-back-to-study"
                      onClick={() => onFinishBreak(score)}
                      className="min-h-[44px] sm:min-h-0 rounded-full sm:rounded-xl bg-white text-[#0a0c10] font-semibold inline-flex items-center gap-2 px-5 py-2.5 text-xs cursor-pointer shadow-md"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Back to Studying -&gt;
                    </button>
                  ) : (
                    <>
                      {onExit && (
                        <button
                          type="button"
                          onClick={onExit}
                          className="btn-secondary min-h-[44px] sm:min-h-0 rounded-full sm:rounded-xl px-5 sm:px-4 py-2.5 text-xs cursor-pointer"
                        >
                          Exit
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="roadster-play-again"
                        onClick={handleRestart}
                        className="min-h-[44px] sm:min-h-0 rounded-full sm:rounded-xl bg-white text-[#0a0c10] font-semibold inline-flex items-center gap-2 px-5 py-2.5 text-xs cursor-pointer shadow-md"
                      >
                        <RotateCcw className="h-4 w-4" />
                        Launch Again
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
