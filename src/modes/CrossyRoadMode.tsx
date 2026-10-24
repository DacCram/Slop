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
import {
  CHECKPOINT_INTERVAL,
  DEFAULT_HOP_ELEVATION,
  GRID_COLS,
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
  generateLane,
  getClearPositionsFromGrass,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterFlashcardsEnabled,
  isRoadsterIncentiveEnabled,
  isRoadsterMuted,
  lerpCameraOffset,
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
  CHECKPOINT_INTERVAL,
  GRID_COLS,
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
  onSyncSrs,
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
  const [newRecord, setNewRecord] = useState(false);
  const [vehicleId, setVehicleId] = useState<RoadsterVehicleId>(() =>
    loadRoadsterVehicle(),
  );
  const [muted, setMuted] = useState(() => isRoadsterMuted());
  const [flashcardsEnabled, setFlashcardsEnabled] = useState(() =>
    initialEnableFlashcards !== undefined
      ? initialEnableFlashcards
      : isRoadsterFlashcardsEnabled(),
  );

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
  const [status, setStatus] = useState<'playing' | 'revive-quiz' | 'gameover'>(
    'playing',
  );
  const [modalReason, setModalReason] = useState<'crash' | 'checkpoint'>(
    'crash',
  );
  const [crashReason, setCrashReason] = useState<string>('');
  const [reviveUsed, setReviveUsed] = useState(false);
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

  const activeCards = useMemo(
    () => deck.cards.filter((c) => c.front.trim() && c.back.trim()),
    [deck.cards],
  );

  const engineRef = useRef<RoadsterEngineState>(
    createInitialEngineState(isBreakMode, undefined, vehicleId),
  );

  const initEngine = useCallback(() => {
    const nextState = createInitialEngineState(
      isBreakMode,
      undefined,
      vehicleId,
    );
    const { tileWidth, tileHeight } = computeResponsiveTileSize(
      canvasDims.width,
      canvasDims.height,
    );
    const isPortrait = canvasDims.height > canvasDims.width * 1.2;
    const verticalRatio = isPortrait ? 0.60 : 0.68;
    nextState.cameraOffset = computeTargetCameraOffset(
      0,
      4,
      canvasDims.width,
      canvasDims.height,
      tileWidth,
      tileHeight,
      verticalRatio,
    );
    engineRef.current = nextState;
  }, [canvasDims.height, canvasDims.width, isBreakMode, vehicleId]);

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
      setRoadsterMuted(next);
      return next;
    });
  }, []);

  const queueHop = useCallback(
    (dRow: number, dCol: number) => {
      if (status !== 'playing') return;
      const eng = engineRef.current;
      eng.isPreparingHop = false;
      // Expo-Crossy-Road CrossyPlayer.skipPendingMovement: snap & chain immediately on rapid taps
      if (eng.hopProgress < 1 && eng.hopProgress >= 0.35 && eng.inputQueue.length === 0) {
        eng.playerRow = eng.hopToRow;
        eng.playerCol = eng.hopToCol;
        eng.renderRow = eng.playerRow;
        eng.renderCol = eng.playerCol;
        eng.hopProgress = 1;
        eng.hopZ = 0;
      }
      if (eng.inputQueue.length < 3) {
        eng.inputQueue.push([dRow, dCol]);
      }
    },
    [status],
  );

  const processInputQueue = useCallback(() => {
    const eng = engineRef.current;
    if (eng.hopProgress < 1 || eng.inputQueue.length === 0) return;

    const [dRow, dCol] = eng.inputQueue.shift()!;
    const currentLane = eng.lanes.get(eng.playerRow);
    const targetRow = Math.max(0, eng.playerRow + dRow);

    if (!eng.lanes.has(targetRow)) {
      eng.lanes.set(
        targetRow,
        generateLane(targetRow, eng.seedBase, eng.lanes.get(targetRow - 1)),
      );
    }
    const targetLane = eng.lanes.get(targetRow)!;

    // Expo-Crossy-Road GameEngine.ts moveWithDirection:
    // If jumping vertically onto a dynamic log canal, preserve exact x position so log-to-log hops land squarely.
    // Otherwise snap to integer grid column with directional rounding when hopping off a moving log.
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
      targetCol = Math.max(0, Math.min(GRID_COLS - 1, baseCol + dCol));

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

    // Blocked by 3D isometric barrier / tree / boulder on plaza lane (GameEngine.ts treeCollision)
    if (
      (targetLane.type === 'plaza' || targetLane.type === 'hazard') &&
      targetLane.trees.includes(Math.round(targetCol))
    ) {
      eng.cameraShake = 0.22;
      eng.landingBounceTimer = 0.14;
      playRoadsterSound('blocked', muted);
      addFloatingText(targetRow, Math.round(targetCol), 'BLOCKED', '#fb923c');
      return;
    }

    eng.hopFromRow = eng.playerRow;
    eng.hopFromCol = eng.playerCol;
    eng.hopToRow = targetRow;
    eng.hopToCol = targetCol;
    eng.hopProgress = 0;
    eng.hopZ = 0;

    if (dCol > 0) eng.facingAngle = 0.38;
    else if (dCol < 0) eng.facingAngle = -0.38;
    else if (dRow < 0) eng.facingAngle = Math.PI;
    else eng.facingAngle = 0;

    playRoadsterSound('hop', muted);
    spawnThrusterBurst(eng.playerCol, eng.playerRow, 14);

    if (targetRow > eng.maxRowReached) {
      const rowDelta = targetRow - eng.maxRowReached;
      eng.maxRowReached = targetRow;
      setMaxRow(targetRow);

      const nextMult = Number(
        Math.min(
          5.0,
          1.0 + Math.floor(targetRow / 5) * 0.2 + eng.bonusScore * 0.004,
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

      if (committedScore > highScore) {
        const updated = saveRoadsterHighScore(committedScore);
        setHighScore(updated);
        setNewRecord(true);
      }
    }
  }, [addFloatingText, highScore, muted, spawnThrusterBurst]);

  const lastButtonHopRef = useRef(0);
  const handleButtonHop = useCallback(
    (dRow: number, dCol: number) =>
      (e: React.SyntheticEvent) => {
        e.preventDefault();
        const now = performance.now();
        if (now - lastButtonHopRef.current < 65) return;
        lastButtonHopRef.current = now;
        queueHop(dRow, dCol);
      },
    [queueHop],
  );

  // Keyboard controls (Space / Up / W to hop forward, Left / Right / A / D to steer, Down / S to hop back)
  useEffect(() => {
    if (status !== 'playing') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (
        e.key === 'ArrowUp' ||
        e.key === 'w' ||
        e.key === 'W' ||
        e.key === ' '
      ) {
        e.preventDefault();
        queueHop(1, 0);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        queueHop(-1, 0);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        queueHop(0, -1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        queueHop(0, 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [queueHop, status]);

  // Multi-touch / Pointer swipe & tap gesture handling with Crossy Road Posie pre-squash
  const pointerStartRef = useRef<{ x: number; y: number; swiped: boolean } | null>(
    null,
  );

  const handleCanvasPointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    if (status !== 'playing') return;
    engineRef.current.isPreparingHop = true;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, swiped: false };
  };

  const handleCanvasPointerMove = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    if (
      status !== 'playing' ||
      !pointerStartRef.current ||
      pointerStartRef.current.swiped
    ) {
      return;
    }
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    if (Math.hypot(dx, dy) > 26) {
      pointerStartRef.current.swiped = true;
      engineRef.current.isPreparingHop = false;
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    engineRef.current.isPreparingHop = false;
    if (status !== 'playing' || !pointerStartRef.current) return;
    const { x, y, swiped } = pointerStartRef.current;
    pointerStartRef.current = null;
    if (swiped) return;

    const dx = e.clientX - x;
    const dy = e.clientY - y;
    if (Math.hypot(dx, dy) > 20) {
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    } else {
      queueHop(1, 0);
    }
  };

  // Main 60fps Isometric Physics & Canvas Loop
  useEffect(() => {
    if (status !== 'playing') return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const eng = engineRef.current;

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

      // 1. Advance 3D hop arc or process queued hop
      if (eng.hopProgress < 1) {
        eng.hopProgress = Math.min(1, eng.hopProgress + dt / 0.105);
        const t = eng.hopProgress;
        eng.renderRow = eng.hopFromRow + (eng.hopToRow - eng.hopFromRow) * t;
        eng.renderCol = eng.hopFromCol + (eng.hopToCol - eng.hopFromCol) * t;
        eng.hopZ = calculateHopZ(t, DEFAULT_HOP_ELEVATION);

        if (eng.hopProgress >= 1) {
          eng.playerRow = eng.hopToRow;
          eng.playerCol = eng.hopToCol;
          eng.renderRow = eng.playerRow;
          eng.renderCol = eng.playerCol;
          eng.hopZ = 0;
          eng.landingBounceTimer = 0.14;

          const landedLane = eng.lanes.get(eng.playerRow);
          if (landedLane) {
            if (landedLane.type === 'canal') {
              eng.bargeBounceTimer = 0.22;
            }
            const collected = checkItemCollection(landedLane, eng.playerCol);
            if (collected === 'chip') {
              eng.bonusScore += 5;
              const nextMult = Number(
                Math.min(5.0, eng.multiplier + 0.2).toFixed(1),
              );
              eng.multiplier = nextMult;
              setMultiplier(nextMult);
              const nextScore = eng.score + 5;
              eng.score = nextScore;
              setScore(nextScore);
              if (nextScore > highScore) {
                setHighScore(saveRoadsterHighScore(nextScore));
                setNewRecord(true);
              }
              playRoadsterSound('chip', muted);
              addFloatingText(
                eng.playerRow,
                eng.playerCol,
                '+5 FSD CHIP',
                '#2dd4bf',
              );
            }
          }

          // Check 15-tile Supercharger Checkpoint interval
          if (
            eng.maxRowReached > 0 &&
            eng.maxRowReached % CHECKPOINT_INTERVAL === 0 &&
            eng.lastCheckpointRow !== eng.maxRowReached
          ) {
            eng.lastCheckpointRow = eng.maxRowReached;
            if (!isBreakMode && flashcardsEnabled && activeCards.length > 0) {
              playRoadsterSound('chip', muted);
              setModalReason('checkpoint');
              setCrashReason(
                `Supercharger Checkpoint ${eng.maxRowReached} reached! Answer 1 card for +15 Score & Multiplier Boost.`,
              );
              setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
              setStatus('revive-quiz');
              return;
            } else if (!flashcardsEnabled) {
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
              if (nextScore > highScore) {
                setHighScore(saveRoadsterHighScore(nextScore));
                setNewRecord(true);
              }
              playRoadsterSound('chip', muted);
              addFloatingText(
                eng.playerRow,
                eng.playerCol,
                'SUPERCHARGED +15',
                '#2dd4bf',
              );
            }
          }
        }
      } else {
        processInputQueue();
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

      // 4. Advance Tesla traffic (Road.ts), ASDS logs/barges (Water.ts), and SpaceX Starship trains (RailRoad.ts)
      eng.lanes.forEach((lane) => {
        const { starshipJustLaunched } = advanceLaneObstacles(lane, dt);
        if (
          starshipJustLaunched &&
          Math.abs(lane.index - eng.renderRow) <= 4
        ) {
          eng.cameraShake = Math.max(eng.cameraShake, 0.5);
          playRoadsterSound('train', muted);
        }
      });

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

      // 6. Smooth Bird's-Eye Camera Tracking & Horizontal Clamp (Expo-Crossy-Road GameEngine.ts forwardScene)
      const creepSpeed =
        eng.maxRowReached > 0
          ? 0.22 + Math.min(0.35, eng.maxRowReached * 0.006)
          : 0;
      eng.cameraRow += creepSpeed * dt;
      if (eng.renderRow > eng.cameraRow) {
        eng.cameraRow +=
          (eng.renderRow - eng.cameraRow) * Math.min(1, dt * 8.5);
      }
      // Horizontal camera clamp (GameEngine.ts targetCameraX = Math.max(-3, Math.min(2, ...)))
      const clampedTargetCol = Math.max(2.0, Math.min(6.0, eng.renderCol));
      eng.cameraCol +=
        (clampedTargetCol - eng.cameraCol) * Math.min(1, dt * 6.5);

      const canvas = canvasRef.current;
      const cw = canvasDims.width;
      const ch = canvasDims.height;
      const { tileWidth, tileHeight } = computeResponsiveTileSize(cw, ch);
      const isPortrait = ch > cw * 1.2;
      const verticalRatio = isPortrait ? 0.60 : 0.68;
      const targetOffset = computeTargetCameraOffset(
        eng.cameraRow,
        eng.cameraCol,
        cw,
        ch,
        tileWidth,
        tileHeight,
        verticalRatio,
      );
      eng.cameraOffset = lerpCameraOffset(
        eng.cameraOffset,
        targetOffset,
        dt,
        9.0,
      );

      // 7. Single-Life Crossy Road Collision & ASDS Barge / Log Riding Physics
      const activeLaneRow =
        eng.hopProgress < 1 ? Math.round(eng.renderRow) : eng.playerRow;
      const currentLane = eng.lanes.get(activeLaneRow);
      if (currentLane && eng.invulnerableTimer <= 0) {
        const checkCol =
          eng.hopProgress < 1 ? eng.renderCol : eng.playerCol;
        const check = checkLaneCollision(currentLane, checkCol);

        // Carry vehicle across Canal when landed on a moving log / SpaceX ASDS barge (CrossyPlayer.moveOnEntity)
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
              check.crashed = true;
              check.reason = 'Carried off the edge of the Plasma Canal!';
            }
          }
        }

        // Water.ts line 200: only check water hazard drowning when !player.moving (hopProgress >= 1)
        const effectiveCrash =
          currentLane.type === 'canal' && eng.hopProgress < 1
            ? false
            : check.crashed;

        const fellBehindCamera = eng.renderRow < eng.cameraRow - 3.6;

        if (effectiveCrash || fellBehindCamera) {
          const reason = fellBehindCamera
            ? 'Outrun by the advancing Starbase Horizon!'
            : check.reason || 'Roadster impact detected!';

          eng.cameraShake = 1.0;
          playRoadsterSound(
            currentLane.type === 'canal' && !fellBehindCamera ? 'splash' : 'crash',
            muted,
          );

          // Spawn Water.ts splash cubes or Feathers.ts impact debris cubes
          const isWaterSplash = currentLane.type === 'canal' && !fellBehindCamera;
          for (let i = 0; i < 15; i++) {
            eng.particles.push({
              x: eng.renderCol + (Math.random() - 0.5) * 0.45,
              y: eng.renderRow + (Math.random() - 0.5) * 0.45,
              z: 4 + Math.random() * 10,
              vx: (Math.random() - 0.5) * 3.2,
              vy: (Math.random() - 0.5) * 3.2,
              vz: 12 + Math.random() * 18,
              life: 0,
              maxLife: 0.35 + Math.random() * 0.25,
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

          eng.hp = 0;
          if (!isBreakMode && flashcardsEnabled && !reviveUsed && activeCards.length > 0) {
            setModalReason('crash');
            setCrashReason(reason);
            setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
            setStatus('revive-quiz');
            return;
          } else {
            setCrashReason(reason);
            setStatus('gameover');
            return;
          }
        }
      }

      // 8. Render Bird's-Eye Top-Down Crossy Road Scene with Retina DPR Scaling
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
          if (dpr !== 1) {
            ctx.save();
            ctx.scale(dpr, dpr);
            renderRoadsterScene(ctx, eng, canvasDims.width, canvasDims.height, now);
            ctx.restore();
          } else {
            renderRoadsterScene(ctx, eng, canvasDims.width, canvasDims.height, now);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    activeCards.length,
    addFloatingText,
    canvasDims.height,
    canvasDims.width,
    flashcardsEnabled,
    highScore,
    isBreakMode,
    muted,
    processInputQueue,
    reviveUsed,
    spawnThrusterBurst,
    status,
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
        optionalStore?.recordCardsCovered(1);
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
          if (nextScore > highScore) {
            setHighScore(saveRoadsterHighScore(nextScore));
            setNewRecord(true);
          }
          playRoadsterSound('chip', muted);
          addFloatingText(
            eng.playerRow,
            eng.playerCol,
            'SUPERCHARGED +15',
            '#2dd4bf',
          );
        }
        eng.invulnerableTimer = 1.5;
        setStatus('playing');
        return;
      }

      // Crash revive flow (1-life rule: one flashcard chance per run)
      setReviveUsed(true);
      if (isCorrect) {
        eng.invulnerableTimer = 2.2;
        eng.playerCol = 4;
        eng.renderCol = 4;
        eng.cameraRow = Math.max(0, eng.playerRow - 1.5);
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
        playRoadsterSound('chip', muted);
        addFloatingText(eng.playerRow, 4, 'THRUSTERS ONLINE!', '#38bdf8');
        setStatus('playing');
      } else {
        setStatus('gameover');
      }
    },
    [
      addFloatingText,
      currentCard,
      highScore,
      modalReason,
      muted,
      onSyncSrs,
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
    setScore(0);
    setMaxRow(0);
    setMultiplier(1.0);
    setNewRecord(false);
    setReviveUsed(false);
    setCrashReason('');
    setWrittenDraft('');
    setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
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
        <div className="relative !overflow-visible flex flex-col gap-1.5 sm:gap-2 rounded-2xl p-2 sm:px-4 sm:py-2.5 bg-[#090d16]/90 border border-white/10 text-white backdrop-blur-xl shadow-2xl">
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
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/15 active:scale-95 transition-all cursor-pointer"
                  aria-label="Exit Roadster Game"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Rocket className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span
                    data-testid="roadster-stage-label"
                    className="text-[10px] sm:text-[11px] font-mono font-bold tracking-wider uppercase text-slate-300 truncate max-w-[130px] sm:max-w-none"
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

            <div className="flex items-center gap-1 sm:gap-2 text-xs tabular-nums shrink-0">
              {!isBreakMode && <GameBreakTimerBar onBackToStudy={onExit} />}
              <span
                data-testid="roadster-multiplier"
                className="inline-flex items-center gap-1 rounded-xl bg-sky-950/70 border border-sky-400/30 px-1.5 sm:px-2.5 py-1 font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-sky-300"
              >
                <span className="hidden sm:inline">MULTIPLIER </span>x{multiplier.toFixed(1)}
              </span>

              <button
                type="button"
                data-testid="roadster-mute-toggle"
                onClick={handleToggleMute}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                aria-label={muted ? 'Unmute Roadster Audio' : 'Mute Roadster Audio'}
                title={muted ? 'Unmute Arcade Audio' : 'Mute Arcade Audio'}
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </button>

              {!isBreakMode && (
                <>
                  <button
                    type="button"
                    data-testid="roadster-flashcards-toggle"
                    onClick={handleToggleFlashcards}
                    className={`inline-flex h-8 px-2 sm:px-2.5 items-center gap-1.5 rounded-xl border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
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
                  <button
                    type="button"
                    data-testid="roadster-shuffle-toggle"
                    onClick={() => setIsShuffled((v) => !v)}
                    disabled={!flashcardsEnabled}
                    className={`inline-flex h-8 px-2 sm:px-2.5 items-center gap-1.5 rounded-xl border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
                      !flashcardsEnabled
                        ? 'opacity-40 border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                        : isShuffled
                          ? 'border-sky-400/50 bg-sky-500/20 text-sky-300'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                    aria-label="Toggle Shuffle Flashcards"
                    title={
                      flashcardsEnabled
                        ? 'Toggle Shuffle Flashcards'
                        : 'Flashcards disabled (Pure Arcade Mode)'
                    }
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Shuffle</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                    aria-label="Restart Roadster Run"
                    title="Restart Run"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Row 2: Dedicated Non-Overlapping Fleet Selector Bar & Next-Flashcard Checkpoint Progress */}
          {!isBreakMode && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-2 pt-1.5 border-t border-white/10">
              <div
                data-testid="roadster-fleet-selector"
                className="grid grid-cols-4 sm:inline-flex items-center gap-1 w-full sm:w-auto rounded-xl p-1 bg-black/40 border border-white/10"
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
                      className={`px-1.5 sm:px-2.5 py-1 rounded-lg text-[9px] xs:text-[10px] sm:text-[11px] font-mono font-semibold text-center truncate transition-all duration-150 cursor-pointer ${
                        active
                          ? 'bg-white text-[#0a0c10] font-semibold shadow-xs'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                      }`}
                      title={v.subtitle}
                    >
                      {v.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div
                data-testid="roadster-next-checkpoint"
                className="inline-flex items-center justify-between sm:justify-start w-full sm:w-auto gap-1.5 text-[10px] font-mono font-semibold tabular-nums text-slate-300 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1"
              >
                <span className="inline-flex items-center gap-1">
                  <Zap className="h-3 w-3 text-teal-400 shrink-0" />
                  {flashcardsEnabled
                    ? `Next Flashcard in ${hopsToCheckpoint} hops`
                    : `Next Supercharger in ${hopsToCheckpoint} hops`}
                </span>
                <span className="text-teal-400 font-bold">
                  {checkpointProgressPct}%
                </span>
              </div>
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
            onPointerCancel={() => {
              engineRef.current.isPreparingHop = false;
              pointerStartRef.current = null;
            }}
            style={{ width: '100%', height: '100%', touchAction: 'none' }}
            className="w-full h-full block cursor-pointer touch-none select-none"
          />

          {/* Classic Crossy Road bold arcade score in top-left, matching reference image */}
          {status === 'playing' && (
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
          {status === 'playing' && (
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

          {/* Bottom Ergonomic Touch D-Pad & Telemetry Banner */}
          {status === 'playing' && (
            <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
              <div className="flex items-center gap-2 pointer-events-auto sm:hidden">
                <button
                  type="button"
                  onPointerDown={handleButtonHop(0, -1)}
                  onClick={handleButtonHop(0, -1)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Steer Left"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(1, 0)}
                  onClick={handleButtonHop(1, 0)}
                  className="h-11 min-w-[84px] px-4 rounded-xl bg-gradient-to-r from-sky-400 to-teal-400 text-[#0a0c10] font-semibold text-xs flex items-center justify-center gap-1 shadow-[0_0_15px_rgba(56,189,248,0.35)] active:scale-95 transition-all cursor-pointer"
                  aria-label="Hop Forward"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                  <span>HOP</span>
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(-1, 0)}
                  onClick={handleButtonHop(-1, 0)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Hop Back"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onPointerDown={handleButtonHop(0, 1)}
                  onClick={handleButtonHop(0, 1)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/80 backdrop-blur-md flex items-center justify-center text-white active:scale-95 active:bg-white/20 transition-all shadow-lg cursor-pointer font-semibold"
                  aria-label="Steer Right"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div
                data-testid="roadster-controls-banner"
                className="rounded-full border border-white/15 bg-black/65 backdrop-blur-md px-4 py-1.5 text-[11px] font-mono font-semibold tracking-wide text-slate-200 shadow-lg text-center"
              >
                TAP / SPACE to Hop • SWIPE or ARROWS to Steer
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
                <div className="w-full max-w-lg md:max-w-2xl lg:max-w-3xl max-h-[92dvh] sm:max-h-[88vh] rounded-3xl p-4 sm:p-6 text-white bg-[#0c101d]/95 border border-white/15 backdrop-blur-2xl shadow-2xl flex flex-col my-auto">
                  <div className="flex items-center justify-between gap-2 shrink-0 pb-1">
                    <span className="inline-flex items-center gap-1.5 rounded-full glass-inset px-3 py-1 text-xs font-mono font-bold text-[var(--text-primary)]">
                      <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                      {modalReason === 'checkpoint'
                        ? 'Supercharger Checkpoint (+15 Score)'
                        : 'Answer 1 Card to Revive'}
                    </span>

                    {/* MCQ vs Written Mode Switcher */}
                    <div className="inline-flex items-center rounded-xl bg-[#090d16]/90 border border-white/10 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setQuizInputMode('mcq')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors cursor-pointer ${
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
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors cursor-pointer ${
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
                    <p className="text-xs font-mono text-[var(--text-secondary)] shrink-0 mb-2">
                      {crashReason}
                    </p>
                  )}

                  <div className="rounded-2xl glass-inset p-3.5 sm:p-4 text-xs sm:text-sm font-serif font-medium text-[var(--text-primary)] leading-relaxed max-h-36 sm:max-h-52 overflow-y-auto scrollbar-thin shrink-0 mb-3">
                    <FormattedCardText text={resolvedPrompt.promptText} />
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2 sm:space-y-2.5 scrollbar-thin">
                    {quizInputMode === 'mcq' ? (
                      mcOptions.options.map((opt, idx) => (
                        <button
                          key={`revive-opt-${idx}`}
                          type="button"
                          data-testid={`roadster-revive-option-${idx}`}
                          onClick={() =>
                            handleReviveAnswer(idx === mcOptions.correctIndex)
                          }
                          className="flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 sm:p-3 text-left text-xs sm:text-sm text-[var(--text-primary)] hover:border-[var(--accent)] hover:bg-[var(--surface-elevated)] transition-colors duration-150 cursor-pointer break-words whitespace-normal"
                        >
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md glass-inset font-mono text-[10px] font-bold tabular-nums text-[var(--text-secondary)] mt-0.5">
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
                          className="input w-full"
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="w-full rounded-xl bg-white text-[#0a0c10] font-semibold py-2.5 text-xs cursor-pointer shadow-md"
                        >
                          Submit &amp; Revive
                        </button>
                      </form>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-[var(--border-subtle)] shrink-0 mt-3">
                    <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                      Next Flashcard in {CHECKPOINT_INTERVAL} hops
                    </span>
                    <button
                      type="button"
                      onClick={() => handleReviveAnswer(false)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
              <div className="w-full max-w-md md:max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 text-center space-y-3.5 text-white bg-[#0c101d]/95 border border-white/15 backdrop-blur-2xl shadow-2xl my-auto scrollbar-thin">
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
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] mb-1.5">
                      Select Fleet Vehicle for Next Launch
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#090d16]/90 border border-white/10">
                      {ROADSTER_FLEET.map((v) => {
                        const active = v.id === vehicleId;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => handleSelectVehicle(v.id)}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-mono font-semibold transition-all cursor-pointer ${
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
                  </div>
                )}

                <div className="flex items-center justify-center gap-3 pt-2">
                  {isBreakMode && onFinishBreak ? (
                    <button
                      type="button"
                      data-testid="roadster-back-to-study"
                      onClick={() => onFinishBreak(score)}
                      className="rounded-xl bg-white text-[#0a0c10] font-semibold inline-flex items-center gap-2 px-5 py-2.5 text-xs cursor-pointer shadow-md"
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
                          className="btn-secondary px-4 py-2.5 text-xs cursor-pointer"
                        >
                          Exit
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="roadster-play-again"
                        onClick={handleRestart}
                        className="rounded-xl bg-white text-[#0a0c10] font-semibold inline-flex items-center gap-2 px-5 py-2.5 text-xs cursor-pointer shadow-md"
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
