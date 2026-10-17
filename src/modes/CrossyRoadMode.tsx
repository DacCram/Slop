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
  RotateCcw,
  Shield,
  Sparkles,
  Trophy,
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
import { Confetti } from '../components/Confetti';
import {
  CHECKPOINT_INTERVAL,
  DEFAULT_HOP_ELEVATION,
  GRID_COLS,
  MAX_SHIELDS,
  ROADSTER_HIGH_SCORE_KEY,
  ROADSTER_INCENTIVE_KEY,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  computeResponsiveTileSize,
  computeTargetCameraOffset,
  createInitialEngineState,
  generateLane,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterIncentiveEnabled,
  lerpCameraOffset,
  loadRoadsterHighScore,
  projectGridTile,
  projectIso,
  renderRoadsterScene,
  saveRoadsterHighScore,
  setRoadsterIncentiveEnabled,
  type LaneData,
  type LaneObstacle,
  type LaneType,
  type Particle,
  type RoadsterEngineState,
} from '../lib/roadsterGame';

export {
  CHECKPOINT_INTERVAL,
  GRID_COLS,
  ROADSTER_HIGH_SCORE_KEY,
  ROADSTER_INCENTIVE_KEY,
  calculateHopZ,
  checkItemCollection,
  checkLaneCollision,
  generateLane,
  getHopsUntilCheckpoint,
  getStageInfo,
  isRoadsterIncentiveEnabled,
  loadRoadsterHighScore,
  projectGridTile,
  projectIso,
  saveRoadsterHighScore,
  setRoadsterIncentiveEnabled,
  type LaneData,
  type LaneObstacle,
  type LaneType,
  type Particle,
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
}

export function CrossyRoadMode({
  deck,
  onExit,
  onSyncSrs,
  onSwitchMode,
  onSelectSource,
  isBreakMode = false,
  onFinishBreak,
}: CrossyRoadModeProps) {
  const optionalStore = useOptionalStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);

  const [score, setScore] = useState(0);
  const [maxRow, setMaxRow] = useState(0);
  const [multiplier, setMultiplier] = useState(1.0);
  const [highScore, setHighScore] = useState(() => loadRoadsterHighScore());
  const [newRecord, setNewRecord] = useState(false);
  const [shields, setShields] = useState(isBreakMode ? 1 : MAX_SHIELDS);
  const [status, setStatus] = useState<'playing' | 'revive-quiz' | 'gameover'>(
    'playing',
  );
  const [modalReason, setModalReason] = useState<'crash' | 'checkpoint'>(
    'crash',
  );
  const [crashReason, setCrashReason] = useState<string>('');
  const [reviveUsed, setReviveUsed] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [questionSeed, setQuestionSeed] = useState(1);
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
    createInitialEngineState(isBreakMode),
  );

  const initEngine = useCallback(() => {
    const nextState = createInitialEngineState(isBreakMode);
    const { tileWidth, tileHeight } = computeResponsiveTileSize(
      canvasDims.width,
      canvasDims.height,
    );
    nextState.cameraOffset = computeTargetCameraOffset(
      0,
      4,
      canvasDims.width,
      canvasDims.height,
      tileWidth,
      tileHeight,
    );
    engineRef.current = nextState;
  }, [canvasDims.height, canvasDims.width, isBreakMode]);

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
          vy: -speed, // Moves down-back along the isometric lane axis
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

  const queueHop = useCallback(
    (dRow: number, dCol: number) => {
      if (status !== 'playing') return;
      const eng = engineRef.current;
      if (eng.inputQueue.length < 2) {
        eng.inputQueue.push([dRow, dCol]);
      }
    },
    [status],
  );

  const processInputQueue = useCallback(() => {
    const eng = engineRef.current;
    if (eng.hopProgress < 1 || eng.inputQueue.length === 0) return;

    const [dRow, dCol] = eng.inputQueue.shift()!;
    const targetRow = Math.max(0, eng.playerRow + dRow);
    const targetCol = Math.max(
      0,
      Math.min(GRID_COLS - 1, Math.round(eng.playerCol) + dCol),
    );

    if (!eng.lanes.has(targetRow)) {
      eng.lanes.set(targetRow, generateLane(targetRow, eng.seedBase));
    }
    const targetLane = eng.lanes.get(targetRow)!;

    // Blocked by 3D isometric barrier / cyber-tree / energy gate on plaza lane
    if (
      (targetLane.type === 'plaza' || targetLane.type === 'hazard') &&
      targetLane.trees.includes(targetCol)
    ) {
      eng.cameraShake = 0.25;
      addFloatingText(targetRow, targetCol, 'BLOCKED', '#fb923c');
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

    spawnThrusterBurst(eng.playerCol, eng.playerRow, 14);

    if (targetRow > eng.maxRowReached) {
      const rowDelta = targetRow - eng.maxRowReached;
      eng.maxRowReached = targetRow;
      setMaxRow(targetRow);

      // Update multiplier gradually with distance + chips
      const nextMult = Number(
        Math.min(5.0, 1.0 + Math.floor(targetRow / 5) * 0.2 + eng.bonusScore * 0.004).toFixed(1),
      );
      eng.multiplier = nextMult;
      setMultiplier(nextMult);

      const nextScore = Math.round(
        targetRow + eng.bonusScore + (rowDelta > 0 ? (nextMult - 1) * 2 : 0),
      );
      // Keep score monotonic and equal to at least targetRow so score tests remain deterministic
      const committedScore = Math.max(targetRow, nextScore);
      eng.score = committedScore;
      setScore(committedScore);

      if (committedScore > highScore) {
        const updated = saveRoadsterHighScore(committedScore);
        setHighScore(updated);
        setNewRecord(true);
      }
    }
  }, [addFloatingText, highScore, spawnThrusterBurst]);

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

  // Multi-touch / Pointer swipe & tap gesture handling
  const pointerStartRef = useRef<{ x: number; y: number; swiped: boolean } | null>(
    null,
  );

  const handleCanvasPointerDown = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ) => {
    if (status !== 'playing') return;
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
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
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

          // Check collectible items on landing tile
          const landedLane = eng.lanes.get(eng.playerRow);
          if (landedLane) {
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
              addFloatingText(
                eng.playerRow,
                eng.playerCol,
                '+5 DATA CHIP',
                '#2dd4bf',
              );
            } else if (collected === 'shield') {
              setShields((s) => {
                const nextS = Math.min(MAX_SHIELDS, s + 1);
                eng.hp = nextS;
                return nextS;
              });
              addFloatingText(
                eng.playerRow,
                eng.playerCol,
                '+1 SHIELD',
                '#fbbf24',
              );
            }
          }

          // Check 15-tile Flashcard Checkpoint interval
          if (
            !isBreakMode &&
            activeCards.length > 0 &&
            eng.maxRowReached > 0 &&
            eng.maxRowReached % CHECKPOINT_INTERVAL === 0 &&
            eng.lastCheckpointRow !== eng.maxRowReached
          ) {
            eng.lastCheckpointRow = eng.maxRowReached;
            setModalReason('checkpoint');
            setCrashReason(
              `Checkpoint ${eng.maxRowReached} reached! Answer 1 card for +1 Shield & Multiplier Boost.`,
            );
            setStatus('revive-quiz');
            return;
          }
        }
      } else {
        processInputQueue();
      }

      // 2. Continuous SpaceX cold-gas thruster spark emitter underneath hovering Roadster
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

      // 3. Generate upcoming procedural lanes ahead of camera
      const maxNeededRow = Math.ceil(eng.cameraRow) + 20;
      for (let r = Math.floor(eng.cameraRow) - 5; r <= maxNeededRow; r++) {
        if (r >= 0 && !eng.lanes.has(r)) {
          eng.lanes.set(r, generateLane(r, eng.seedBase));
        }
      }

      // 4. Advance vehicles, plasma barges, and Hyperloop plasma trains
      eng.lanes.forEach((lane) => {
        if (lane.type === 'highway' || lane.type === 'canal') {
          for (const obs of lane.obstacles) {
            obs.x = (obs.x + lane.speed * dt + GRID_COLS) % GRID_COLS;
          }
        } else if (lane.type === 'hyperloop') {
          const prevTrain = lane.trainActive;
          lane.warningTimer += dt;
          if (lane.warningTimer >= 4.25) {
            lane.warningTimer = 0;
            lane.trainActive = false;
          } else if (lane.warningTimer >= 3.65) {
            lane.trainActive = true;
            if (
              !prevTrain &&
              Math.abs(lane.index - eng.renderRow) <= 3
            ) {
              eng.cameraShake = Math.max(eng.cameraShake, 0.45);
            }
          } else {
            lane.trainActive = false;
          }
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

      // 6. Smooth Isometric Camera Tracking & Dynamic Lerp
      const creepSpeed =
        eng.maxRowReached > 0
          ? 0.48 + Math.min(0.65, eng.maxRowReached * 0.011)
          : 0;
      eng.cameraRow += creepSpeed * dt;
      if (eng.renderRow > eng.cameraRow) {
        eng.cameraRow +=
          (eng.renderRow - eng.cameraRow) * Math.min(1, dt * 8.5);
      }
      eng.cameraCol +=
        (eng.renderCol - eng.cameraCol) * Math.min(1, dt * 6.5);

      const canvas = canvasRef.current;
      const cw = canvas ? canvas.width : canvasDims.width;
      const ch = canvas ? canvas.height : canvasDims.height;
      const { tileWidth, tileHeight } = computeResponsiveTileSize(cw, ch);
      const targetOffset = computeTargetCameraOffset(
        eng.cameraRow,
        eng.cameraCol,
        cw,
        ch,
        tileWidth,
        tileHeight,
      );
      eng.cameraOffset = lerpCameraOffset(
        eng.cameraOffset,
        targetOffset,
        dt,
        9.0,
      );

      // 7. Collision & Canal Carry Physics
      const currentLane = eng.lanes.get(Math.round(eng.renderRow));
      if (currentLane && eng.invulnerableTimer <= 0) {
        const check = checkLaneCollision(currentLane, eng.renderCol);

        // Carry Roadster across Plasma Canal when landed on a digital crate/barge
        if (
          eng.hopProgress >= 1 &&
          currentLane.type === 'canal' &&
          !check.crashed &&
          check.bargeCarrySpeed
        ) {
          eng.playerCol += check.bargeCarrySpeed * dt;
          eng.renderCol = eng.playerCol;
          if (eng.playerCol < -0.3 || eng.playerCol > GRID_COLS - 0.7) {
            check.crashed = true;
            check.reason = 'Carried off the edge of the Plasma Canal!';
          }
        }

        const effectiveCrash =
          currentLane.type === 'canal' && eng.hopProgress < 1
            ? false
            : check.crashed;

        const fellBehindCamera = eng.renderRow < eng.cameraRow - 3.2;

        if (effectiveCrash || fellBehindCamera) {
          const reason = fellBehindCamera
            ? 'Outrun by the advancing Cyber-Horizon!'
            : check.reason || 'Roadster impact detected!';

          eng.cameraShake = 1.0;

          if (shields > 1) {
            setShields((s) => {
              const next = Math.max(0, s - 1);
              eng.hp = next;
              return next;
            });
            eng.invulnerableTimer = 1.75;
            eng.playerCol = Math.max(
              1,
              Math.min(GRID_COLS - 2, Math.round(eng.playerCol)),
            );
            eng.renderCol = eng.playerCol;
            if (fellBehindCamera) {
              eng.playerRow = Math.ceil(eng.cameraRow) + 1;
              eng.renderRow = eng.playerRow;
            }
            addFloatingText(
              eng.renderRow,
              eng.renderCol,
              'SHIELD ABSORBED!',
              '#38bdf8',
            );
            spawnThrusterBurst(eng.renderCol, eng.renderRow, 24);
          } else if (!isBreakMode && !reviveUsed && activeCards.length > 0) {
            setShields(0);
            eng.hp = 0;
            setModalReason('crash');
            setCrashReason(reason);
            setStatus('revive-quiz');
            return;
          } else {
            setShields(0);
            eng.hp = 0;
            setCrashReason(reason);
            setStatus('gameover');
            return;
          }
        }
      }

      // 8. Render 2.5D Isometric Scene
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          renderRoadsterScene(ctx, eng, canvas.width, canvas.height, now);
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
    highScore,
    isBreakMode,
    processInputQueue,
    reviveUsed,
    shields,
    spawnThrusterBurst,
    status,
  ]);

  // Flashcard question for Checkpoint / Revive (+1 Shield)
  const currentCard: SRSCard | null = useMemo(() => {
    if (activeCards.length === 0) return null;
    return activeCards[cardIndex % activeCards.length];
  }, [activeCards, cardIndex]);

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

  const handleReviveAnswer = (isCorrect: boolean) => {
    if (currentCard) {
      if (onSyncSrs) {
        onSyncSrs(currentCard.id, isCorrect ? 3 : 1);
      } else {
        optionalStore?.recordCardsCovered(1);
      }
    }
    setCardIndex((i) => i + 1);
    setQuestionSeed((s) => s + 1);
    setWrittenDraft('');

    const eng = engineRef.current;

    if (modalReason === 'checkpoint') {
      if (isCorrect) {
        setShields((s) => {
          const next = Math.min(MAX_SHIELDS, s + 1);
          eng.hp = next;
          return next;
        });
        const nextMult = Number(Math.min(5.0, eng.multiplier + 0.5).toFixed(1));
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
        addFloatingText(
          eng.playerRow,
          eng.playerCol,
          'CHECKPOINT CLEAR +15',
          '#2dd4bf',
        );
      }
      eng.invulnerableTimer = 1.5;
      setStatus('playing');
      return;
    }

    // Crash revive flow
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
      setShields(1);
      eng.hp = 1;
      addFloatingText(eng.playerRow, 4, 'SYSTEMS REVIVED!', '#38bdf8');
      setStatus('playing');
    } else {
      setStatus('gameover');
    }
  };

  const handleWrittenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedPrompt || !writtenDraft.trim()) return;
    const result = checkWrittenAnswer(
      writtenDraft,
      resolvedPrompt.answerText,
    );
    handleReviveAnswer(result.correct);
  };

  const handleRestart = () => {
    initEngine();
    setScore(0);
    setMaxRow(0);
    setMultiplier(1.0);
    setNewRecord(false);
    setShields(isBreakMode ? 1 : MAX_SHIELDS);
    setReviveUsed(false);
    setCrashReason('');
    setWrittenDraft('');
    setStatus('playing');
  };

  const stageInfo = useMemo(() => getStageInfo(maxRow), [maxRow]);
  const hopsToCheckpoint = useMemo(
    () => getHopsUntilCheckpoint(maxRow),
    [maxRow],
  );

  const shieldHeartsDisplay = useMemo(() => {
    const total = isBreakMode ? 1 : MAX_SHIELDS;
    return Array.from({ length: total }, (_, idx) =>
      idx < shields ? '❤️' : '🖤',
    ).join(' ');
  }, [isBreakMode, shields]);

  return (
    <div
      data-testid="crossy-road-mode"
      style={{ touchAction: 'none' }}
      className="relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-2.5 pb-2.5 sm:px-5 sm:pb-4 bg-[#04060b]"
    >
      {/* Top Navigation & Mode Bar */}
      <header
        className="shrink-0 w-full max-w-5xl mx-auto z-30"
        style={{
          paddingTop:
            'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.4rem)',
        }}
      >
        <div className="glass-panel relative !overflow-visible flex flex-col gap-2 rounded-2xl px-3 py-2 sm:px-4 sm:py-2.5 border border-white/15 bg-[#0b101d]/85 backdrop-blur-xl">
          {!isBreakMode && onSwitchMode && (
            <div className="hidden md:flex items-center justify-center pb-2 border-b border-white/10">
              <StudyModeSwitcher
                currentMode="roadster"
                onSelectMode={onSwitchMode}
                compact
                includeAllGames
              />
            </div>
          )}

          {/* Primary HUD Row: Stage + Score (Left) | Multiplier + HP/Shields (Right) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Top-Left HUD: Back, Stage 01, Score, Checkpoint */}
            <div className="flex items-center gap-2 min-w-0">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Exit Roadster Game"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}

              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                  <span
                    data-testid="roadster-stage-label"
                    className="text-[10px] sm:text-[11px] font-mono font-bold tracking-wider uppercase text-cyan-300 truncate"
                  >
                    {stageInfo.fullLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs tabular-nums">
                  <span className="font-mono font-extrabold text-white tracking-tight">
                    SCORE: <span data-testid="roadster-score">{score}</span>
                  </span>
                  <span className="text-[10px] font-mono text-amber-300 inline-flex items-center gap-1">
                    <Trophy className="h-3 w-3 text-amber-400" />
                    <span data-testid="roadster-high-score">{highScore}</span>
                  </span>
                  {!isBreakMode && (
                    <span
                      data-testid="roadster-next-checkpoint"
                      className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-teal-300 bg-teal-500/10 border border-teal-500/25 rounded-md px-1.5 py-0.5"
                    >
                      Next Flashcard in {hopsToCheckpoint} hops
                    </span>
                  )}
                </div>
              </div>

              {!isBreakMode && onSelectSource && (
                <div className="hidden lg:block ml-1">
                  <StudySourceSelector
                    currentDeckId={deck.id}
                    currentDeckName={deck.name}
                    onSelectSource={onSelectSource}
                    compact
                  />
                </div>
              )}
            </div>

            {/* Top-Right HUD: Multiplier & HP/Shields */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 text-xs tabular-nums shrink-0">
              <span
                data-testid="roadster-multiplier"
                className="inline-flex items-center gap-1 rounded-xl border border-fuchsia-500/35 bg-fuchsia-500/15 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-fuchsia-200"
              >
                MULTIPLIER x{multiplier.toFixed(1)}
              </span>

              <span
                data-testid="roadster-shields"
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-cyan-200"
                title="Cold-Gas Energy Shields"
              >
                <Shield className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                <span className="hidden sm:inline">HP/SHIELD:</span>
                <span>[{shieldHeartsDisplay}]</span>
                <span className="sr-only">{shields}</span>
              </span>

              {!isBreakMode && (
                <button
                  type="button"
                  onClick={handleRestart}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Restart Roadster Run"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main 2.5D Isometric Canvas Viewport */}
      <div
        ref={stageWrapperRef}
        className="relative flex-1 min-h-0 w-full max-w-5xl mx-auto my-2 flex flex-col items-center justify-center"
      >
        <div className="relative w-full h-full rounded-3xl border border-white/15 bg-[#04060b] overflow-hidden shadow-2xl flex items-center justify-center">
          {/* Specular Top Edge Highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent z-10" />

          <canvas
            ref={canvasRef}
            width={canvasDims.width}
            height={canvasDims.height}
            data-testid="roadster-canvas"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={() => {
              pointerStartRef.current = null;
            }}
            style={{ touchAction: 'none' }}
            className="w-full h-full block cursor-pointer touch-none select-none"
          />

          {/* Mobile Next-Checkpoint Pill (visible on compact screens) */}
          {!isBreakMode && status === 'playing' && (
            <div className="sm:hidden pointer-events-none absolute top-3 left-3 z-20">
              <div className="rounded-lg border border-teal-500/30 bg-black/70 backdrop-blur-md px-2.5 py-1 text-[10px] font-mono font-semibold text-teal-300">
                Next Flashcard in {hopsToCheckpoint} hops
              </div>
            </div>
          )}

          {/* Bottom Controls Banner & Ergonomic Touch Pad */}
          {status === 'playing' && (
            <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
              {/* Tactile Quick-Steer Touch Buttons for Mobile Ergonomics (44px min touch targets) */}
              <div className="flex items-center gap-1.5 pointer-events-auto sm:hidden">
                <button
                  type="button"
                  onClick={() => queueHop(0, -1)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/70 backdrop-blur-md flex items-center justify-center text-white active:scale-95"
                  aria-label="Steer Left"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => queueHop(1, 0)}
                  className="h-11 min-w-[76px] px-4 rounded-xl bg-white text-[#0a0c10] font-semibold text-xs flex items-center justify-center gap-1 shadow-lg active:scale-95"
                  aria-label="Hop Forward"
                >
                  <ArrowUp className="h-4 w-4" />
                  <span>HOP</span>
                </button>
                <button
                  type="button"
                  onClick={() => queueHop(-1, 0)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/70 backdrop-blur-md flex items-center justify-center text-white active:scale-95"
                  aria-label="Hop Back"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => queueHop(0, 1)}
                  className="h-11 min-w-[44px] rounded-xl border border-white/20 bg-black/70 backdrop-blur-md flex items-center justify-center text-white active:scale-95"
                  aria-label="Steer Right"
                >
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div
                data-testid="roadster-controls-banner"
                className="rounded-full border border-white/15 bg-black/70 backdrop-blur-md px-4 py-1.5 text-[11px] font-mono font-semibold tracking-wide text-slate-200 shadow-lg text-center"
              >
                TAP / SPACE to Hop • SWIPE or ARROWS to Steer
              </div>
            </div>
          )}

          {/* Checkpoint / Revive Flashcard Modal Overlay */}
          {status === 'revive-quiz' &&
            currentCard &&
            resolvedPrompt &&
            mcOptions && (
              <div
                data-testid="roadster-revive-modal"
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
              >
                <div className="glass-panel w-full max-w-md rounded-3xl p-5 space-y-4 border border-white/20 bg-[#0d1322]/95 shadow-2xl">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-3 py-1 text-xs font-bold text-cyan-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      Answer 1 Card to Revive (+1 Shield)
                    </span>

                    {/* MCQ vs Written Mode Switcher */}
                    <div className="inline-flex items-center rounded-xl border border-white/15 bg-black/40 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setQuizInputMode('mcq')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors cursor-pointer ${
                          quizInputMode === 'mcq'
                            ? 'bg-white text-[#0a0c10]'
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
                            ? 'bg-white text-[#0a0c10]'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Keyboard className="h-3 w-3" />
                        Written
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-rose-300 font-medium">
                    {crashReason}
                  </p>

                  <div className="rounded-2xl border border-white/15 bg-black/45 p-3.5 text-xs sm:text-sm font-semibold text-white">
                    <FormattedCardText text={resolvedPrompt.promptText} />
                  </div>

                  {quizInputMode === 'mcq' ? (
                    <div className="space-y-2">
                      {mcOptions.options.map((opt, idx) => (
                        <button
                          key={`revive-opt-${idx}`}
                          type="button"
                          data-testid={`roadster-revive-option-${idx}`}
                          onClick={() =>
                            handleReviveAnswer(idx === mcOptions.correctIndex)
                          }
                          className="flex w-full items-start gap-2.5 rounded-xl border border-white/15 bg-white/5 p-2.5 text-left text-xs text-white hover:border-cyan-400 hover:bg-cyan-500/10 transition-colors cursor-pointer"
                        >
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/10 text-[10px] font-bold tabular-nums text-cyan-300">
                            {idx + 1}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <form onSubmit={handleWrittenSubmit} className="space-y-2.5">
                      <input
                        type="text"
                        value={writtenDraft}
                        onChange={(e) => setWrittenDraft(e.target.value)}
                        placeholder="Type accounting answer to revive..."
                        className="w-full rounded-xl border border-white/20 bg-black/50 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95 cursor-pointer"
                      >
                        Submit &amp; Revive (+1 Shield)
                      </button>
                    </form>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-mono text-slate-400">
                      Next Flashcard in {CHECKPOINT_INTERVAL} hops
                    </span>
                    <button
                      type="button"
                      onClick={() => handleReviveAnswer(false)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      Skip Revive
                    </button>
                  </div>
                </div>
              </div>
            )}

          {/* Game Over Overlay */}
          {status === 'gameover' && (
            <div
              data-testid="roadster-gameover-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            >
              {newRecord && <Confetti />}
              <div className="glass-panel w-full max-w-md rounded-3xl p-6 text-center space-y-4 border border-white/20 bg-[#0d1322]/95 shadow-2xl">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
                  <Trophy className="h-6 w-6" />
                </div>
                {newRecord && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-0.5 text-xs font-bold text-amber-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    New Roadster Distance Record!
                  </span>
                )}
                <div>
                  <h2 className="text-xl font-bold text-white">
                    {isBreakMode
                      ? 'Break Run Complete!'
                      : 'Roadster Run Complete'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    {crashReason ||
                      'Great thruster run across the isometric cyber-grid.'}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div className="rounded-2xl border border-white/15 bg-black/40 p-3">
                    <div className="text-xl font-extrabold text-white">
                      {score}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Score
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/15 bg-black/40 p-3">
                    <div className="text-xl font-extrabold text-fuchsia-300">
                      x{multiplier.toFixed(1)}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Multiplier
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/15 bg-black/40 p-3">
                    <div className="text-xl font-extrabold text-amber-300">
                      {highScore}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      High Score
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-3 pt-2">
                  {isBreakMode && onFinishBreak ? (
                    <button
                      type="button"
                      data-testid="roadster-back-to-study"
                      onClick={() => onFinishBreak(score)}
                      className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95 cursor-pointer"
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
                          className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer"
                        >
                          Exit
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="roadster-play-again"
                        onClick={handleRestart}
                        className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95 cursor-pointer"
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
