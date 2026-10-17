import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { useOptionalStore } from '../store/StoreContext';
import { readSetting, writeSetting } from '../lib/repo';
import {
  buildMultipleChoiceOptions,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { FormattedCardText } from '../components/FormattedCardText';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { Confetti } from '../components/Confetti';

export const ROADSTER_HIGH_SCORE_KEY = 'recall.crossy.highScore';
export const ROADSTER_INCENTIVE_KEY = 'recall.settings.roadsterIncentive';
export const GRID_COLS = 9; // Columns 0..8 (center is 4)

export type LaneType = 'plaza' | 'highway' | 'hyperloop' | 'canal';

export interface LaneObstacle {
  x: number; // In grid column units (0..9)
  width: number; // Width in grid columns (e.g. 1.2 for coupe, 2.2 for semi, 2.0 for barge)
  kind: 'coupe' | 'semi' | 'pod' | 'barge' | 'train';
  color: string;
}

export interface LaneData {
  index: number; // 0, 1, 2, ... forward progress
  type: LaneType;
  speed: number; // columns per second (signed for direction)
  obstacles: LaneObstacle[];
  trees: number[]; // Blocked column indices for 'plaza' lanes
  warningTimer: number; // For 'hyperloop' track warning & train cycle
  trainActive: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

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

export function loadRoadsterHighScore(): number {
  const raw = readSetting(ROADSTER_HIGH_SCORE_KEY);
  const parsed = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function saveRoadsterHighScore(score: number): number {
  const prev = loadRoadsterHighScore();
  const next = Math.max(prev, Math.floor(score));
  writeSetting(ROADSTER_HIGH_SCORE_KEY, String(next));
  return next;
}

export function isRoadsterIncentiveEnabled(): boolean {
  const raw = readSetting(ROADSTER_INCENTIVE_KEY);
  if (raw === null || raw === undefined) return true;
  return raw !== 'false' && raw !== '0';
}

export function setRoadsterIncentiveEnabled(enabled: boolean): void {
  writeSetting(ROADSTER_INCENTIVE_KEY, enabled ? 'true' : 'false');
}

function seededRand(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xfffffff) / 0x10000000;
  };
}

export function generateLane(index: number, seedBase = 101): LaneData {
  if (index <= 2) {
    return {
      index,
      type: 'plaza',
      speed: 0,
      obstacles: [],
      trees: index === 0 ? [] : [0, 8],
      warningTimer: 0,
      trainActive: false,
    };
  }

  const rng = seededRand(index * 7919 + seedBase);
  const roll = rng();
  const difficultyScale = 1 + Math.min(1.35, index * 0.018);
  const dir = rng() > 0.5 ? 1 : -1;

  if (roll < 0.25) {
    // Safe Cyber-Plaza with glowing pylons/trees (always leave at least 4 open columns)
    const trees: number[] = [];
    for (let c = 0; c < GRID_COLS; c++) {
      if (rng() < 0.25 && trees.length < 4) {
        trees.push(c);
      }
    }
    return {
      index,
      type: 'plaza',
      speed: 0,
      obstacles: [],
      trees,
      warningTimer: 0,
      trainActive: false,
    };
  }

  if (roll < 0.72) {
    // Multi-lane Highway
    const isSemiLane = rng() < 0.35;
    const speed = (isSemiLane ? 1.35 + rng() * 0.8 : 1.8 + rng() * 1.4) * difficultyScale * dir;
    const count = isSemiLane ? 2 : 3;
    const spacing = GRID_COLS / count;
    const obstacles: LaneObstacle[] = [];
    for (let i = 0; i < count; i++) {
      obstacles.push({
        x: (i * spacing + rng() * 1.1) % GRID_COLS,
        width: isSemiLane ? 1.9 : 1.15,
        kind: isSemiLane ? 'semi' : i % 2 === 0 ? 'coupe' : 'pod',
        color: isSemiLane ? '#6366f1' : i % 2 === 0 ? '#38bdf8' : '#a855f7',
      });
    }
    return {
      index,
      type: 'highway',
      speed,
      obstacles,
      trees: [],
      warningTimer: 0,
      trainActive: false,
    };
  }

  if (roll < 0.86) {
    // Hyperloop Rail Track
    return {
      index,
      type: 'hyperloop',
      speed: 14 * dir,
      obstacles: [],
      trees: [],
      warningTimer: rng() * 3.2,
      trainActive: false,
    };
  }

  // Plasma Canal with floating hover-barges
  const speed = (1.1 + rng() * 0.85) * dir;
  const count = 3;
  const spacing = GRID_COLS / count;
  const obstacles: LaneObstacle[] = [];
  for (let i = 0; i < count; i++) {
    obstacles.push({
      x: (i * spacing + rng() * 0.6) % GRID_COLS,
      width: 2.15,
      kind: 'barge',
      color: '#10b981',
    });
  }
  return {
    index,
    type: 'canal',
    speed,
    obstacles,
    trees: [],
    warningTimer: 0,
    trainActive: false,
  };
}

export function checkLaneCollision(
  lane: LaneData,
  playerCol: number,
): { crashed: boolean; reason?: string; bargeCarrySpeed?: number } {
  const playerLeft = playerCol + 0.18;
  const playerRight = playerCol + 0.82;

  if (lane.type === 'plaza') {
    return { crashed: false };
  }

  if (lane.type === 'hyperloop') {
    if (lane.trainActive) {
      return { crashed: true, reason: 'Struck by a high-speed Hyperloop train!' };
    }
    return { crashed: false };
  }

  if (lane.type === 'highway') {
    for (const obs of lane.obstacles) {
      const obsLeft = obs.x;
      const obsRight = obs.x + obs.width;
      // Check wrapped intervals across [0, GRID_COLS)
      const hitDirect = playerRight > obsLeft && playerLeft < obsRight;
      const hitWrapped =
        obsRight > GRID_COLS && playerLeft < obsRight - GRID_COLS;
      if (hitDirect || hitWrapped) {
        return {
          crashed: true,
          reason:
            obs.kind === 'semi'
              ? 'Collided with an autonomous Cyber-Semi!'
              : 'Clipped by high-speed highway traffic!',
        };
      }
    }
    return { crashed: false };
  }

  if (lane.type === 'canal') {
    // Player MUST be on at least one hover-barge
    const center = playerCol + 0.5;
    for (const obs of lane.obstacles) {
      const obsLeft = obs.x - 0.15;
      const obsRight = obs.x + obs.width + 0.15;
      const onDirect = center >= obsLeft && center <= obsRight;
      const onWrapped =
        obsRight > GRID_COLS && center <= obsRight - GRID_COLS;
      if (onDirect || onWrapped) {
        return { crashed: false, bargeCarrySpeed: lane.speed };
      }
    }
    return { crashed: true, reason: 'Dropped into a Plasma Canal chasm!' };
  }

  return { crashed: false };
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

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => loadRoadsterHighScore());
  const [newRecord, setNewRecord] = useState(false);
  const [shields, setShields] = useState(isBreakMode ? 0 : 1);
  const [status, setStatus] = useState<'playing' | 'revive-quiz' | 'gameover'>('playing');
  const [crashReason, setCrashReason] = useState<string>('');
  const [reviveUsed, setReviveUsed] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [questionSeed, setQuestionSeed] = useState(1);

  const activeCards = useMemo(
    () => deck.cards.filter((c) => c.front.trim() && c.back.trim()),
    [deck.cards],
  );

  // Mutable game engine state for 60fps loop without React re-render lag
  const engineRef = useRef<{
    playerRow: number;
    playerCol: number;
    renderRow: number;
    renderCol: number;
    hopProgress: number; // 0..1 when hopping, 1 when landed
    hopFromRow: number;
    hopFromCol: number;
    hopToRow: number;
    hopToCol: number;
    facingAngle: number; // radians
    cameraRow: number;
    maxRowReached: number;
    lanes: Map<number, LaneData>;
    inputQueue: Array<[number, number]>; // [dRow, dCol]
    particles: Particle[];
    invulnerableTimer: number;
    seedBase: number;
  }>({
    playerRow: 0,
    playerCol: 4,
    renderRow: 0,
    renderCol: 4,
    hopProgress: 1,
    hopFromRow: 0,
    hopFromCol: 4,
    hopToRow: 0,
    hopToCol: 4,
    facingAngle: 0,
    cameraRow: 0,
    maxRowReached: 0,
    lanes: new Map(),
    inputQueue: [],
    particles: [],
    invulnerableTimer: 0,
    seedBase: Date.now() % 100000,
  });

  const initEngine = useCallback(() => {
    const seedBase = Math.floor(Math.random() * 90000) + 1000;
    const lanes = new Map<number, LaneData>();
    for (let r = -2; r <= 28; r++) {
      lanes.set(r, generateLane(Math.max(0, r), seedBase));
    }
    engineRef.current = {
      playerRow: 0,
      playerCol: 4,
      renderRow: 0,
      renderCol: 4,
      hopProgress: 1,
      hopFromRow: 0,
      hopFromCol: 4,
      hopToRow: 0,
      hopToCol: 4,
      facingAngle: 0,
      cameraRow: -0.5,
      maxRowReached: 0,
      lanes,
      inputQueue: [],
      particles: [],
      invulnerableTimer: 0,
      seedBase,
    };
  }, []);

  useEffect(() => {
    initEngine();
  }, [initEngine]);

  const spawnThrusterBurst = useCallback((col: number, row: number, count = 14) => {
    const eng = engineRef.current;
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * 0.5 + (Math.random() - 0.5) * 1.4;
      const speed = 1.4 + Math.random() * 2.8;
      eng.particles.push({
        x: col + 0.5 + (Math.random() - 0.5) * 0.3,
        y: row + 0.2,
        vx: Math.cos(angle) * speed,
        vy: -Math.abs(Math.sin(angle)) * speed,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.25,
        color: i % 2 === 0 ? '#38bdf8' : '#c084fc',
        size: 2.5 + Math.random() * 3,
      });
    }
  }, []);

  const queueHop = useCallback((dRow: number, dCol: number) => {
    if (status !== 'playing') return;
    const eng = engineRef.current;
    // 1-step input buffer so rapid taps/keys never drop
    if (eng.inputQueue.length < 2) {
      eng.inputQueue.push([dRow, dCol]);
    }
  }, [status]);

  // Execute a queued hop if the Roadster has landed
  const processInputQueue = useCallback(() => {
    const eng = engineRef.current;
    if (eng.hopProgress < 1 || eng.inputQueue.length === 0) return;

    const [dRow, dCol] = eng.inputQueue.shift()!;
    const targetRow = Math.max(0, eng.playerRow + dRow);
    const targetCol = Math.max(0, Math.min(GRID_COLS - 1, Math.round(eng.playerCol) + dCol));

    //Ensure target lane exists
    if (!eng.lanes.has(targetRow)) {
      eng.lanes.set(targetRow, generateLane(targetRow, eng.seedBase));
    }
    const targetLane = eng.lanes.get(targetRow)!;

    // Check if blocked by a glowing tree/pylon on a cyber-plaza
    if (targetLane.type === 'plaza' && targetLane.trees.includes(targetCol)) {
      return;
    }

    eng.hopFromRow = eng.playerRow;
    eng.hopFromCol = eng.playerCol;
    eng.hopToRow = targetRow;
    eng.hopToCol = targetCol;
    eng.hopProgress = 0;

    if (dCol > 0) eng.facingAngle = 0.35;
    else if (dCol < 0) eng.facingAngle = -0.35;
    else if (dRow < 0) eng.facingAngle = Math.PI;
    else eng.facingAngle = 0;

    spawnThrusterBurst(eng.playerCol, eng.playerRow, 12);

    if (targetRow > eng.maxRowReached) {
      eng.maxRowReached = targetRow;
      setScore(targetRow);
      if (targetRow > highScore) {
        const updated = saveRoadsterHighScore(targetRow);
        setHighScore(updated);
        setNewRecord(true);
      }
    }
  }, [highScore, spawnThrusterBurst]);

  // Keyboard controls (WASD / Arrow keys / Space)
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
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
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

  // Pointer / Touch Gesture tracking on Canvas (Tap = hop forward, Swipe > 24px = directional hop)
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (status !== 'playing') return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (status !== 'playing' || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    pointerStartRef.current = null;

    if (Math.hypot(dx, dy) > 24) {
      if (Math.abs(dx) > Math.abs(dy)) {
        queueHop(0, dx > 0 ? 1 : -1);
      } else {
        queueHop(dy < 0 ? 1 : -1, 0);
      }
    } else {
      // Tap / Click anywhere -> Hop forward +1 lane!
      queueHop(1, 0);
    }
  };

  // Main 60fps Canvas Loop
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

      // 1. Process queued hop or advance active 90ms hop
      if (eng.hopProgress < 1) {
        eng.hopProgress = Math.min(1, eng.hopProgress + dt / 0.09);
        const t = eng.hopProgress;
        eng.renderRow = eng.hopFromRow + (eng.hopToRow - eng.hopFromRow) * t;
        eng.renderCol = eng.hopFromCol + (eng.hopToCol - eng.hopFromCol) * t;
        if (eng.hopProgress >= 1) {
          eng.playerRow = eng.hopToRow;
          eng.playerCol = eng.hopToCol;
          eng.renderRow = eng.playerRow;
          eng.renderCol = eng.playerCol;
        }
      } else {
        processInputQueue();
      }

      // 2. Ensure lanes ahead of camera are generated
      const maxNeededRow = Math.ceil(eng.cameraRow) + 18;
      for (let r = Math.floor(eng.cameraRow) - 3; r <= maxNeededRow; r++) {
        if (r >= 0 && !eng.lanes.has(r)) {
          eng.lanes.set(r, generateLane(r, eng.seedBase));
        }
      }

      // 3. Advance lane obstacles & Hyperloop trains
      eng.lanes.forEach((lane) => {
        if (lane.type === 'highway' || lane.type === 'canal') {
          for (const obs of lane.obstacles) {
            obs.x = (obs.x + lane.speed * dt + GRID_COLS) % GRID_COLS;
          }
        } else if (lane.type === 'hyperloop') {
          lane.warningTimer += dt;
          // 0..2.6s idle, 2.6..3.8s flashing red warning (1.2s), 3.8..4.35s hyperloop train streak!
          if (lane.warningTimer >= 4.35) {
            lane.warningTimer = 0;
            lane.trainActive = false;
          } else if (lane.warningTimer >= 3.8) {
            lane.trainActive = true;
          } else {
            lane.trainActive = false;
          }
        }
      });

      // 4. Advance particles
      eng.particles = eng.particles.filter((p) => {
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        return p.life < p.maxLife;
      });

      // 5. Camera creep + smooth follow
      const creepSpeed = eng.maxRowReached > 0 ? 0.52 + Math.min(0.65, eng.maxRowReached * 0.012) : 0;
      eng.cameraRow += creepSpeed * dt;
      const targetCam = eng.renderRow - 2.2;
      if (targetCam > eng.cameraRow) {
        eng.cameraRow += (targetCam - eng.cameraRow) * Math.min(1, dt * 8.5);
      }

      // 6. Collision check when landed (or mid-hop for highway/hyperloop)
      const currentLane = eng.lanes.get(Math.round(eng.renderRow));
      if (currentLane && eng.invulnerableTimer <= 0) {
        const check = checkLaneCollision(
          currentLane,
          eng.renderCol,
        );

        // Carry Roadster horizontally on a plasma canal hover-barge when landed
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

        // Only fail canal check once landed
        const effectiveCrash =
          currentLane.type === 'canal' && eng.hopProgress < 1
            ? false
            : check.crashed;

        // Check camera creep off bottom edge
        const fellBehindCamera = eng.renderRow < eng.cameraRow - 1.35;

        if (effectiveCrash || fellBehindCamera) {
          const reason = fellBehindCamera
            ? 'Outrun by the advancing Cyber-Horizon!'
            : check.reason || 'Roadster crash detected!';

          if (shields > 0) {
            setShields((s) => Math.max(0, s - 1));
            eng.invulnerableTimer = 1.6;
            eng.playerCol = Math.max(1, Math.min(GRID_COLS - 2, Math.round(eng.playerCol)));
            eng.renderCol = eng.playerCol;
            if (fellBehindCamera) {
              eng.playerRow = Math.ceil(eng.cameraRow) + 1;
              eng.renderRow = eng.playerRow;
            }
            spawnThrusterBurst(eng.renderCol, eng.renderRow, 22);
          } else if (!isBreakMode && !reviveUsed && activeCards.length > 0) {
            setCrashReason(reason);
            setStatus('revive-quiz');
            return;
          } else {
            setCrashReason(reason);
            setStatus('gameover');
            return;
          }
        }
      }

      // 7. Render 2.5D Isometric/Angled Scene on Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          // Deep space dark horizon gradient
          const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
          bgGrad.addColorStop(0, '#07090e');
          bgGrad.addColorStop(1, '#101522');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, w, h);

          const tileW = w / GRID_COLS;
          const tileH = Math.max(38, Math.min(54, h / 11));
          const originY = h - tileH * 2.4;

          const rowToScreenY = (r: number) => originY - (r - eng.cameraRow) * tileH;

          // Draw visible lanes from top to bottom
          const minRow = Math.max(0, Math.floor(eng.cameraRow) - 2);
          const maxRow = Math.ceil(eng.cameraRow) + 13;

          for (let r = maxRow; r >= minRow; r--) {
            const lane = eng.lanes.get(r);
            if (!lane) continue;
            const y = rowToScreenY(r);

            if (lane.type === 'plaza') {
              ctx.fillStyle = r % 2 === 0 ? '#151b2b' : '#121826';
              ctx.fillRect(0, y, w, tileH);
              ctx.strokeStyle = 'rgba(255,255,255,0.05)';
              ctx.lineWidth = 1;
              for (let c = 0; c < GRID_COLS; c++) {
                ctx.strokeRect(c * tileW, y, tileW, tileH);
              }
              // Draw glowing Cyber-Pylons / Trees
              for (const treeCol of lane.trees) {
                const tx = treeCol * tileW + tileW * 0.5;
                const ty = y + tileH * 0.5;
                ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
                ctx.beginPath();
                ctx.arc(tx, ty, tileW * 0.34, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#10b981';
                ctx.beginPath();
                ctx.arc(tx, ty - 3, tileW * 0.2, 0, Math.PI * 2);
                ctx.fill();
              }
            } else if (lane.type === 'highway') {
              ctx.fillStyle = '#0b0e17';
              ctx.fillRect(0, y, w, tileH);
              // Dashed lane markings
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
              ctx.setLineDash([10, 10]);
              ctx.beginPath();
              ctx.moveTo(0, y + tileH - 1);
              ctx.lineTo(w, y + tileH - 1);
              ctx.stroke();
              ctx.setLineDash([]);

              // Draw vehicles
              for (const obs of lane.obstacles) {
                const drawVehicle = (vx: number) => {
                  const vw = obs.width * tileW;
                  const vh = tileH * 0.68;
                  const vy = y + (tileH - vh) * 0.5;
                  ctx.fillStyle = obs.color;
                  ctx.beginPath();
                  ctx.roundRect(vx, vy, vw, vh, 7);
                  ctx.fill();
                  // Windshield highlight
                  ctx.fillStyle = 'rgba(255,255,255,0.35)';
                  ctx.fillRect(
                    lane.speed > 0 ? vx + vw - 10 : vx + 4,
                    vy + 4,
                    6,
                    vh - 8,
                  );
                };
                drawVehicle(obs.x * tileW);
                if (obs.x + obs.width > GRID_COLS) {
                  drawVehicle((obs.x - GRID_COLS) * tileW);
                }
              }
            } else if (lane.type === 'hyperloop') {
              const isWarning = lane.warningTimer >= 2.6 && !lane.trainActive;
              ctx.fillStyle = isWarning ? 'rgba(244, 63, 94, 0.22)' : '#13111c';
              ctx.fillRect(0, y, w, tileH);
              // Rail ties
              ctx.strokeStyle = isWarning
                ? 'rgba(251, 113, 133, 0.7)'
                : 'rgba(168, 85, 247, 0.35)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(0, y + tileH * 0.3);
              ctx.lineTo(w, y + tileH * 0.3);
              ctx.moveTo(0, y + tileH * 0.7);
              ctx.lineTo(w, y + tileH * 0.7);
              ctx.stroke();

              // Warning signal beacon on left & right
              if (isWarning && Math.floor(now / 110) % 2 === 0) {
                ctx.fillStyle = '#f43f5e';
                ctx.beginPath();
                ctx.arc(16, y + tileH * 0.5, 6, 0, Math.PI * 2);
                ctx.arc(w - 16, y + tileH * 0.5, 6, 0, Math.PI * 2);
                ctx.fill();
              }

              // Hyperloop Train Streak
              if (lane.trainActive) {
                const trainGrad = ctx.createLinearGradient(0, y, w, y);
                trainGrad.addColorStop(0, '#f43f5e');
                trainGrad.addColorStop(0.5, '#ffffff');
                trainGrad.addColorStop(1, '#38bdf8');
                ctx.fillStyle = trainGrad;
                ctx.fillRect(0, y + tileH * 0.15, w, tileH * 0.7);
              }
            } else if (lane.type === 'canal') {
              const canalGrad = ctx.createLinearGradient(0, y, w, y);
              canalGrad.addColorStop(0, '#042f2e');
              canalGrad.addColorStop(0.5, '#0f172a');
              canalGrad.addColorStop(1, '#042f2e');
              ctx.fillStyle = canalGrad;
              ctx.fillRect(0, y, w, tileH);

              // Hover-barges
              for (const obs of lane.obstacles) {
                const drawBarge = (bx: number) => {
                  const bw = obs.width * tileW;
                  const bh = tileH * 0.74;
                  const by = y + (tileH - bh) * 0.5;
                  ctx.fillStyle = '#1e293b';
                  ctx.strokeStyle = '#38bdf8';
                  ctx.lineWidth = 1.5;
                  ctx.beginPath();
                  ctx.roundRect(bx, by, bw, bh, 8);
                  ctx.fill();
                  ctx.stroke();
                };
                drawBarge(obs.x * tileW);
                if (obs.x + obs.width > GRID_COLS) {
                  drawBarge((obs.x - GRID_COLS) * tileW);
                }
              }
            }
          }

          // Draw Thruster Particles
          for (const p of eng.particles) {
            const px = p.x * tileW;
            const py = rowToScreenY(p.y) + tileH * 0.5;
            const alpha = Math.max(0, 1 - p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(px, py, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // Draw Player: Hovering SpaceX-Package Ruby Tesla Roadster
          const hoverBob = Math.sin(now / 150) * 3;
          const hopArc =
            eng.hopProgress < 1
              ? Math.sin(eng.hopProgress * Math.PI) * 14
              : 0;
          const rx = (eng.renderCol + 0.5) * tileW;
          const ry = rowToScreenY(eng.renderRow) + tileH * 0.5 - hoverBob - hopArc;

          ctx.save();
          ctx.translate(rx, ry);
          ctx.rotate(eng.facingAngle);

          // Cold-gas cyan/violet thruster underglow
          const glowGrad = ctx.createRadialGradient(0, 4, 2, 0, 4, tileW * 0.52);
          glowGrad.addColorStop(0, 'rgba(56, 189, 248, 0.75)');
          glowGrad.addColorStop(0.55, 'rgba(168, 85, 247, 0.35)');
          glowGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = glowGrad;
          ctx.beginPath();
          ctx.arc(0, 4, tileW * 0.52, 0, Math.PI * 2);
          ctx.fill();

          // Dual forward LED headlight cones
          const coneGrad = ctx.createLinearGradient(0, -14, 0, -56);
          coneGrad.addColorStop(0, 'rgba(224, 242, 254, 0.42)');
          coneGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(-10, -14);
          ctx.lineTo(-22, -54);
          ctx.lineTo(22, -54);
          ctx.lineTo(10, -14);
          ctx.closePath();
          ctx.fill();

          // Ruby-Red Roadster aerodynamic chassis
          const carW = Math.min(28, tileW * 0.58);
          const carH = Math.min(38, tileH * 0.78);
          ctx.fillStyle =
            eng.invulnerableTimer > 0 && Math.floor(now / 80) % 2 === 0
              ? '#38bdf8'
              : '#e11d48';
          ctx.beginPath();
          ctx.roundRect(-carW / 2, -carH / 2, carW, carH, 8);
          ctx.fill();

          // Glass canopy dome
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.roundRect(-carW * 0.34, -carH * 0.22, carW * 0.68, carH * 0.45, 5);
          ctx.fill();

          // SpaceX rear cold-gas thruster nozzle
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(-carW * 0.22, carH * 0.42, carW * 0.44, 4);

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    activeCards.length,
    isBreakMode,
    processInputQueue,
    reviveUsed,
    shields,
    spawnThrusterBurst,
    status,
  ]);

  // Flashcard question for Revive / +1 Shield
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
    setReviveUsed(true);

    if (isCorrect) {
      // Revive on a safe lane with brief invulnerability!
      const eng = engineRef.current;
      eng.invulnerableTimer = 2.0;
      eng.playerCol = 4;
      eng.renderCol = 4;
      eng.cameraRow = eng.playerRow - 2;
      // Ensure current row is a safe plaza on revive
      eng.lanes.set(eng.playerRow, {
        index: eng.playerRow,
        type: 'plaza',
        speed: 0,
        obstacles: [],
        trees: [],
        warningTimer: 0,
        trainActive: false,
      });
      setShields(1);
      setStatus('playing');
    } else {
      setStatus('gameover');
    }
  };

  const handleRestart = () => {
    initEngine();
    setScore(0);
    setNewRecord(false);
    setShields(isBreakMode ? 0 : 1);
    setReviveUsed(false);
    setCrashReason('');
    setStatus('playing');
  };

  return (
    <div
      data-testid="crossy-road-mode"
      style={{ touchAction: 'none' }}
      className="relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-3 pb-3 sm:px-6 sm:pb-6"
    >
      {/* Safe-Area Top Header */}
      <header
        className="shrink-0 w-full max-w-4xl mx-auto z-30"
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
      >
        <div className="glass-panel relative !overflow-visible flex flex-col gap-2 rounded-2xl px-3 py-2 sm:px-5 sm:py-3">
          {!isBreakMode && onSwitchMode && (
            <div className="hidden md:flex items-center justify-center pb-2 border-b border-[var(--border-subtle)]/60">
              <StudyModeSwitcher
                currentMode="roadster"
                onSelectMode={onSwitchMode}
                compact
                includeAllGames
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label="Exit Roadster Game"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-rose-300 uppercase shrink-0">
                <Zap className="h-3.5 w-3.5 text-rose-400" />
                <span className="hidden sm:inline">Hovering</span> Roadster
              </span>
              {!isBreakMode && onSelectSource && (
                <StudySourceSelector
                  currentDeckId={deck.id}
                  currentDeckName={deck.name}
                  onSelectSource={onSelectSource}
                  compact
                />
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-3 text-xs tabular-nums shrink-0">
              <span
                data-testid="roadster-shields"
                className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-bold text-cyan-300"
                title="Cold-Gas Energy Shield"
              >
                <Shield className="h-3.5 w-3.5 text-cyan-400" />
                {shields}
              </span>
              <span className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 font-bold text-[var(--text-primary)]">
                Score: <span data-testid="roadster-score">{score}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-bold text-amber-300">
                <Trophy className="h-3.5 w-3.5 text-amber-400" />
                <span data-testid="roadster-high-score">{highScore}</span>
              </span>
              {!isBreakMode && (
                <button
                  type="button"
                  onClick={handleRestart}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label="Restart Roadster Run"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Isometric/Angled Arcade Canvas Stage */}
      <div className="relative flex-1 min-h-0 w-full max-w-4xl mx-auto my-2 flex flex-col items-center justify-center">
        <div className="relative w-full h-full max-h-[640px] rounded-3xl border border-white/15 bg-[#07090e] overflow-hidden shadow-2xl flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={450}
            height={580}
            data-testid="roadster-canvas"
            onPointerDown={handleCanvasPointerDown}
            onPointerUp={handleCanvasPointerUp}
            style={{ touchAction: 'none' }}
            className="w-full h-full object-cover cursor-pointer touch-none select-none"
          />

          {/* Subtle On-Screen Controls Hint Pill */}
          {status === 'playing' && score < 3 && (
            <div className="pointer-events-none absolute bottom-4 inset-x-4 flex justify-center">
              <div className="rounded-full border border-white/15 bg-black/65 backdrop-blur-md px-3.5 py-1.5 text-[11px] font-medium text-slate-200 shadow-lg">
                Tap / Click / Space to hop forward · Swipe or WASD / Arrows to steer
              </div>
            </div>
          )}

          {/* Optional Flashcard Revive / +1 Energy Shield Overlay */}
          {status === 'revive-quiz' && currentCard && resolvedPrompt && mcOptions && (
            <div
              data-testid="roadster-revive-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            >
              <div className="glass-panel w-full max-w-md rounded-3xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 px-3 py-0.5 text-xs font-bold text-cyan-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Answer 1 Card to Revive (+1 Shield)
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatus('gameover')}
                    className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    End Run
                  </button>
                </div>

                <p className="text-xs text-rose-300 font-medium">{crashReason}</p>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3.5 text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                  <FormattedCardText text={resolvedPrompt.promptText} />
                </div>

                <div className="space-y-2">
                  {mcOptions.options.map((opt, idx) => (
                    <button
                      key={`revive-opt-${idx}`}
                      type="button"
                      data-testid={`roadster-revive-option-${idx}`}
                      onClick={() => handleReviveAnswer(idx === mcOptions.correctIndex)}
                      className="flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-left text-xs text-[var(--text-primary)] hover:border-cyan-400 transition-colors"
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
                      onClick={() => handleReviveAnswer(false)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      Skip Revive
                    </button>
                  </div>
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
              <div className="glass-panel w-full max-w-md rounded-3xl p-6 text-center space-y-4">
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
                  <h2 className="text-xl font-bold text-[var(--text-primary)]">
                    {isBreakMode ? 'Break Run Complete!' : 'Roadster Run Complete'}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {crashReason || 'Great thruster run across the cyber-grid.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                    <div className="text-2xl font-extrabold text-[var(--text-primary)]">
                      {score}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Lanes Crossed
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                    <div className="text-2xl font-extrabold text-amber-300">
                      {highScore}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                      className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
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
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Exit
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="roadster-play-again"
                        onClick={handleRestart}
                        className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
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
