import { readSetting, writeSetting } from './repo';

export const ROADSTER_HIGH_SCORE_KEY = 'recall.crossy.highScore';
export const ROADSTER_INCENTIVE_KEY = 'recall.settings.roadsterIncentive';
export const ROADSTER_FLASHCARDS_KEY = 'recall.crossy.flashcards';
export const ROADSTER_VEHICLE_KEY = 'recall.crossy.vehicle';
export const ROADSTER_MUTED_KEY = 'recall.crossy.muted';

export const GRID_COLS = 9; // Playable columns 0..8 (center is 4, matching -4..+4 in Expo-Crossy-Road)
export const APRON_COLS_LEFT = -8; // Full-bleed Crossy-Road boundary apron left
export const APRON_COLS_RIGHT = 16; // Full-bleed Crossy-Road boundary apron right

/**
 * Expo-Crossy-Road Road.ts & Water.ts off-screen wrap bounds:
 * Center is col 4, offset is +-11 columns -> [-7, 15] (22-column loop).
 * Vehicles & logs enter/exit far off-screen and never pop or wrap inside 0..8.
 */
export const WORLD_WRAP_MIN = -7;
export const WORLD_WRAP_MAX = 15;
export const WORLD_WRAP_SPAN = WORLD_WRAP_MAX - WORLD_WRAP_MIN; // 22 columns

export const DEFAULT_TILE_WIDTH = 68;
export const DEFAULT_TILE_HEIGHT = 52;
export const DEFAULT_HOP_ELEVATION = 32;
export const HOP_DURATION_SEC = 0.19; // Tuned 190ms hop duration (Expo-Crossy-Road ~0.2s two-phase animation)
export const MAX_BUFFERED_HOPS = 4; // Multi-hop FIFO input buffer capacity for rapid tapping
export const CAMERA_LOOKAHEAD_ROWS = 0.85; // Camera leads player slightly forward so upcoming traffic is easier to read
export const HORIZON_WARNING_DISTANCE = 2.0; // Warn when renderRow < cameraRow - 2.0 (1.6 rows before -3.6 death threshold)
export const HORIZON_DEATH_DISTANCE = 3.6; // Death when renderRow < cameraRow - 3.6
export const OBSTACLE_FORGIVENESS_MARGIN = 0.12; // Expo-Crossy-Road Road.ts collisionBox -0.10..0.12 bumper forgiveness trim
export const TRAIN_FORGIVENESS_MARGIN = 0.18; // RailRoad.ts nose/tail forgiveness margin
export const CHECKPOINT_INTERVAL = 15;
export const MAX_SHIELDS = 1;

/**
 * Crossy Road Bird's-Eye Camera Projection Factors (cloned from Expo-Crossy-Road CrossyCamera (-1, 2.8, -2.9)):
 * - Lanes run nearly horizontally across the viewport with a gentle downward-right tilt (CROSSY_COL_SLANT_Y).
 * - Hopping forward (+laneRow) moves steeply UP the screen (-tileHeight) with a slight rightward orthographic angle (CROSSY_ROW_SKEW_X).
 */
export const CROSSY_ROW_SKEW_X = 0.22;
export const CROSSY_COL_SLANT_Y = 0.24;

export type RoadsterVehicleId = 'roadster' | 'cybertruck' | 'starship' | 'optimus';

export interface RoadsterVehicleSpec {
  id: RoadsterVehicleId;
  name: string;
  shortLabel: string;
  subtitle: string;
  accentColor: string;
}

export const ROADSTER_FLEET: RoadsterVehicleSpec[] = [
  {
    id: 'roadster',
    name: 'Flying Tesla Roadster',
    shortLabel: 'Roadster',
    subtitle: 'SpaceX Package · Starman & Cold-Gas COPV Thrusters',
    accentColor: '#e11d48',
  },
  {
    id: 'cybertruck',
    name: 'Cybertruck Beast',
    shortLabel: 'Cybertruck',
    subtitle: 'Tri-Motor Exoskeleton · Full-Width Laser Lightbar',
    accentColor: '#94a3b8',
  },
  {
    id: 'starship',
    name: 'Starship Prototype',
    shortLabel: 'Starship',
    subtitle: 'Starbase Orbital Hopper · Methalox Raptor Plume',
    accentColor: '#38bdf8',
  },
  {
    id: 'optimus',
    name: 'Optimus Gen-2',
    shortLabel: 'Optimus',
    subtitle: 'Bi-Pedal Tesla Bot · Neural Vision Actuator Stride',
    accentColor: '#f59e0b',
  },
];

export type LaneType = 'plaza' | 'highway' | 'hyperloop' | 'canal' | 'hazard';

export type ObstacleKind =
  | 'coupe'
  | 'semi'
  | 'pod'
  | 'barge'
  | 'lilypad'
  | 'train'
  | 'gate';

export interface LaneObstacle {
  x: number; // Position in grid column units (moves across WORLD_WRAP_MIN..WORLD_WRAP_MAX)
  width: number; // Width in grid columns (e.g. 1.15 for car, 1.85 for semi, 2.7 for log/barge)
  kind: ObstacleKind;
  color: string;
  elevation?: number;
  variant?: string;
}

export interface LaneBarrier {
  col: number;
  kind: 'tree' | 'gate' | 'block';
  height: number;
  variant?: number;
}

export interface LaneItem {
  col: number;
  kind: 'chip' | 'shield';
  collected: boolean;
}

export interface LaneData {
  index: number; // 0, 1, 2, ... forward progress (negative rows for back apron)
  type: LaneType;
  speed: number; // columns per second (signed for direction)
  obstacles: LaneObstacle[];
  trees: number[]; // Blocked column indices for 'plaza' / 'hazard' lanes (Grass.ts obstacleMap)
  barriers?: LaneBarrier[];
  items?: LaneItem[];
  warningTimer: number; // For 'hyperloop' (RailRoad.ts) Starship crossing cycle
  trainActive: boolean;
  trainPosition?: number;
  trainWidth?: number;
  trainMoving?: boolean;
  waterMode?: 'log' | 'lilypad';
  lilyPadPositions?: number[];
  isFirstRoadLane?: boolean;
}

export interface Particle {
  x: number; // grid col
  y: number; // grid row
  z?: number; // vertical height px
  vx: number;
  vy: number;
  vz?: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  kind?: 'thruster' | 'spark' | 'burst' | 'trail' | 'splash' | 'foam' | 'smoke';
}

export interface FloatingText {
  id: number;
  row: number;
  col: number;
  z: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface IsoOffset {
  x: number;
  y: number;
}

export type Point2D = IsoOffset;

export type Vertex3D = readonly [col: number, row: number, zPx: number];

export interface IsometricMetrics {
  tileWidth: number;
  tileHeight: number;
}

export interface Poly3DGradientSpec {
  from: Vertex3D;
  to: Vertex3D;
  stops: ReadonlyArray<readonly [number, string]>;
}

export interface Poly3DOptions {
  metrics?: IsometricMetrics;
  cameraOffset?: Point2D;
  fill?: string | CanvasGradient;
  gradient?: Poly3DGradientSpec;
  stroke?: string;
  lineWidth?: number;
  specularEdge?: readonly [number, number] | boolean;
  specularColor?: string;
  aoShadow?: boolean | string;
  glowColor?: string;
  glowBlur?: number;
  alpha?: number;
}

export interface Wheel3DOptions {
  rimColor?: string;
  tireColor?: string;
  accentColor?: string;
  wellColor?: string;
  widthCols?: number;
  orientation?: 'col' | 'row';
}

export interface RoadsterEngineState {
  playerRow: number;
  playerCol: number;
  renderRow: number;
  renderCol: number;
  hopZ: number;
  hopProgress: number; // 0..1 when hopping, 1 when landed
  hopFromRow: number;
  hopFromCol: number;
  hopToRow: number;
  hopToCol: number;
  facingAngle: number; // 0 = forward, PI/2 = right, -PI/2 = left, PI = back
  renderFacingAngle?: number; // Smoothed visual heading angle for fluid yaw interpolation
  snapZCarry?: number; // Remaining Z height carry during fast snap-chaining
  bumpTimer?: number; // Micro-bump feedback timer on edge/tree block
  bumpDirRow?: number;
  bumpDirCol?: number;
  crashType?: 'impact' | 'water' | 'horizon';
  crashTimer?: number;
  lastCloseCallRow?: number;
  lastCloseCallAt?: number;
  cameraRow: number;
  cameraCol: number;
  cameraOffset: IsoOffset;
  cameraShake: number;
  maxRowReached: number;
  score: number;
  bonusScore: number;
  multiplier: number;
  hp: number;
  lastCheckpointRow: number;
  lanes: Map<number, LaneData>;
  inputQueue: Array<[number, number]>;
  particles: Particle[];
  floatingTexts: FloatingText[];
  invulnerableTimer: number;
  thrustBurstTimer: number;
  seedBase: number;
  /** Crossy Road squash-and-stretch ("posie") & landing bounce states (CrossyPlayer.ts / Water.ts) */
  vehicleId: RoadsterVehicleId;
  isPreparingHop: boolean;
  landingBounceTimer: number;
  bargeBounceTimer: number;
}

const inMemorySettings = new Map<string, string>();

function readRoadsterPref(key: string): string | null {
  const fromRepo = readSetting(key);
  if (fromRepo !== null && fromRepo !== undefined) {
    return fromRepo;
  }
  return inMemorySettings.get(key) ?? null;
}

function writeRoadsterPref(key: string, value: string | null): void {
  if (value === null) {
    inMemorySettings.delete(key);
  } else {
    inMemorySettings.set(key, value);
  }
  writeSetting(key, value);
}

export function loadRoadsterHighScore(): number {
  const raw = readRoadsterPref(ROADSTER_HIGH_SCORE_KEY);
  const parsed = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function saveRoadsterHighScore(score: number): number {
  const prev = loadRoadsterHighScore();
  const next = Math.max(prev, Math.floor(score));
  writeRoadsterPref(ROADSTER_HIGH_SCORE_KEY, String(next));
  return next;
}

export function isRoadsterIncentiveEnabled(): boolean {
  const raw = readRoadsterPref(ROADSTER_INCENTIVE_KEY);
  if (raw === null || raw === undefined) return false;
  return raw === 'true' || raw === '1';
}

export function setRoadsterIncentiveEnabled(enabled: boolean | null): void {
  if (enabled === null) {
    writeRoadsterPref(ROADSTER_INCENTIVE_KEY, null);
    return;
  }
  writeRoadsterPref(ROADSTER_INCENTIVE_KEY, enabled ? 'true' : 'false');
}

export function isRoadsterFlashcardsEnabled(): boolean {
  const raw = readRoadsterPref(ROADSTER_FLASHCARDS_KEY);
  if (raw === null || raw === undefined) return true;
  return raw !== 'false' && raw !== '0';
}

export function setRoadsterFlashcardsEnabled(enabled: boolean): void {
  writeRoadsterPref(ROADSTER_FLASHCARDS_KEY, enabled ? 'true' : 'false');
}

export function loadRoadsterVehicle(): RoadsterVehicleId {
  const raw = readRoadsterPref(ROADSTER_VEHICLE_KEY);
  if (
    raw === 'roadster' ||
    raw === 'cybertruck' ||
    raw === 'starship' ||
    raw === 'optimus'
  ) {
    return raw;
  }
  return 'roadster';
}

export function saveRoadsterVehicle(vehicle: RoadsterVehicleId): void {
  writeRoadsterPref(ROADSTER_VEHICLE_KEY, vehicle);
}

export function isRoadsterMuted(): boolean {
  const raw = readRoadsterPref(ROADSTER_MUTED_KEY);
  return raw === 'true' || raw === '1';
}

export function setRoadsterMuted(muted: boolean): void {
  writeRoadsterPref(ROADSTER_MUTED_KEY, muted ? 'true' : 'false');
}

/**
 * Lightweight Web Audio synthesizer for Crossy Road / SpaceX arcade feedback.
 * Safely no-ops in headless/test environments or when muted.
 */
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export type RoadsterSoundEffect =
  | 'hop'
  | 'land'
  | 'chip'
  | 'shield'
  | 'crash'
  | 'train'
  | 'bell'
  | 'whoosh'
  | 'blocked'
  | 'splash';

export function playRoadsterSound(
  effect: RoadsterSoundEffect,
  muted = false,
): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (effect === 'hop') {
      const pitchJitter = 0.94 + Math.random() * 0.12;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(440 * pitchJitter, now + 0.065);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (effect === 'land') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.05);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (effect === 'chip') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.055);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (effect === 'shield') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.05);
      osc.frequency.setValueAtTime(1046.5, now + 0.11);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (effect === 'bell') {
      // Twin-tone metallic railroad crossing ding-ding bell
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1318.5, now);
      osc.frequency.setValueAtTime(1480.0, now + 0.095);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.004, now + 0.085);
      gain.gain.setValueAtTime(0.05, now + 0.095);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (effect === 'whoosh') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(135, now + 0.12);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (effect === 'blocked') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.setValueAtTime(95, now + 0.04);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.start(now);
      osc.stop(now + 0.095);
    } else if (effect === 'train') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.22);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (effect === 'splash') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.18);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    } else if (effect === 'crash') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.22);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  } catch {
    // Ignore audio context errors in restricted environments
  }
}

/**
 * Crossy Road Bird's-Eye Top-Down Orthographic Projection:
 * Translates (row, col) grid coordinates to 2D canvas space looking down from a steep bird's-eye angle:
 * - Moving across columns (+col) runs nearly horizontally with a gentle downward-right slant (CROSSY_COL_SLANT_Y).
 * - Moving forward across rows (-row / +laneRow) moves steeply UP the screen (-tileHeight) and slightly right (+CROSSY_ROW_SKEW_X).
 */
export function projectIso(
  row: number,
  col: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
  offset: IsoOffset = { x: 0, y: 0 },
  z = 0,
): { isoX: number; isoY: number } {
  const isoX = col * tileWidth - row * (tileWidth * CROSSY_ROW_SKEW_X) + offset.x;
  const isoY = row * tileHeight + col * (tileHeight * CROSSY_COL_SLANT_Y) + offset.y - z;
  return { isoX, isoY };
}

/**
 * Maps forward game lane index `laneRow` (0, 1, 2...) and `col` (0..8)
 * to screen bird's-eye coordinates so hopping forward moves steeply UP the screen
 * and upcoming lanes scroll downward toward the player.
 */
export function projectGridTile(
  laneRow: number,
  col: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
  offset: IsoOffset = { x: 0, y: 0 },
  z = 0,
): { isoX: number; isoY: number } {
  return projectIso(-laneRow, col, tileWidth, tileHeight, offset, z);
}

/**
 * Continuous 3D world-to-screen vertex helper.
 * Supports fractional `col` and `row` coordinates (e.g., local vertex offsets `(dx, dy, dz)`
 * relative to an entity's center `(col, row)`) and vertical elevation `zPx`.
 */
export function projectWorld3D(
  col: number,
  row: number,
  zPx: number,
  metrics: IsometricMetrics = {
    tileWidth: DEFAULT_TILE_WIDTH,
    tileHeight: DEFAULT_TILE_HEIGHT,
  },
  cameraOffset: Point2D = { x: 0, y: 0 },
): Point2D {
  const { isoX, isoY } = projectGridTile(
    row,
    col,
    metrics.tileWidth,
    metrics.tileHeight,
    cameraOffset,
    zPx,
  );
  return { x: isoX, y: isoY };
}

/**
 * Projects an array of `[col, row, zPx]` 3D vertices via `projectWorld3D` and renders
 * filled/stroked polygon faces with linear gradients, 1px specular highlight edges,
 * and subtle ambient occlusion shadows.
 */
export function drawPoly3D(
  ctx: CanvasRenderingContext2D,
  vertices3D: ReadonlyArray<Vertex3D>,
  options: Poly3DOptions = {},
): Point2D[] {
  const metrics = options.metrics ?? {
    tileWidth: DEFAULT_TILE_WIDTH,
    tileHeight: DEFAULT_TILE_HEIGHT,
  };
  const cam = options.cameraOffset ?? { x: 0, y: 0 };
  const pts = vertices3D.map(([c, r, z]) =>
    projectWorld3D(c, r, z, metrics, cam),
  );
  if (pts.length < 3) return pts;

  ctx.save();
  if (options.alpha !== undefined) {
    ctx.globalAlpha = options.alpha;
  }

  // Subtle ambient occlusion under-shadow
  if (options.aoShadow) {
    ctx.fillStyle =
      typeof options.aoShadow === 'string'
        ? options.aoShadow
        : 'rgba(2, 6, 23, 0.34)';
    ctx.beginPath();
    ctx.moveTo(pts[0].x - 1.5, pts[0].y + 2.2);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x - 1.5, pts[i].y + 2.2);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (options.glowColor) {
    ctx.shadowColor = options.glowColor;
    ctx.shadowBlur = options.glowBlur ?? 10;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();

  if (options.gradient) {
    const gFrom = projectWorld3D(
      options.gradient.from[0],
      options.gradient.from[1],
      options.gradient.from[2],
      metrics,
      cam,
    );
    const gTo = projectWorld3D(
      options.gradient.to[0],
      options.gradient.to[1],
      options.gradient.to[2],
      metrics,
      cam,
    );
    const grad = ctx.createLinearGradient(gFrom.x, gFrom.y, gTo.x, gTo.y);
    for (const [stop, color] of options.gradient.stops) {
      grad.addColorStop(stop, color);
    }
    ctx.fillStyle = grad;
    ctx.fill();
  } else if (options.fill) {
    ctx.fillStyle = options.fill;
    ctx.fill();
  }

  if (options.stroke) {
    ctx.strokeStyle = options.stroke;
    ctx.lineWidth = options.lineWidth ?? 1.0;
    ctx.stroke();
  }

  if (options.specularEdge) {
    const [idxA, idxB] = Array.isArray(options.specularEdge)
      ? options.specularEdge
      : [0, 1];
    const pA = pts[idxA % pts.length];
    const pB = pts[idxB % pts.length];
    if (pA && pB) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = options.specularColor ?? 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }
  }

  ctx.restore();
  return pts;
}

/**
 * Renders a 3D dark alloy wheel inside a recessed wheel well in bird's-eye 2.5D space.
 */
export function drawWheel3D(
  ctx: CanvasRenderingContext2D,
  centerCol: number,
  centerRow: number,
  zCenterPx: number,
  radiusPx: number,
  metrics: IsometricMetrics = {
    tileWidth: DEFAULT_TILE_WIDTH,
    tileHeight: DEFAULT_TILE_HEIGHT,
  },
  cameraOffset: Point2D = { x: 0, y: 0 },
  options: Wheel3DOptions = {},
): Point2D {
  const hub = projectWorld3D(
    centerCol,
    centerRow,
    zCenterPx,
    metrics,
    cameraOffset,
  );
  const wellColor = options.wellColor ?? '#020617';
  const tireColor = options.tireColor ?? '#090d16';
  const rimColor = options.rimColor ?? '#94a3b8';
  const accentColor = options.accentColor ?? '#38bdf8';
  const rx = radiusPx * 1.05;
  const ry = radiusPx * 0.88;

  ctx.save();
  // 1. Dark recessed wheel-arch cutout
  ctx.fillStyle = wellColor;
  ctx.beginPath();
  ctx.ellipse(hub.x, hub.y - 1.2, rx * 1.22, ry * 1.18, 0.18, Math.PI, 0);
  ctx.fill();

  // 2. 3D Tire cylinder tread depth
  ctx.fillStyle = '#050811';
  ctx.beginPath();
  ctx.ellipse(hub.x - 1.2, hub.y + 0.8, rx, ry, 0.18, 0, Math.PI * 2);
  ctx.fill();

  // 3. Outer tire sidewall
  ctx.fillStyle = tireColor;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(hub.x, hub.y, rx, ry, 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 4. Multi-spoke dark alloy rim & cyber caliper accent
  ctx.fillStyle = rimColor;
  ctx.beginPath();
  ctx.ellipse(hub.x, hub.y, rx * 0.56, ry * 0.56, 0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(hub.x, hub.y, Math.max(1.2, radiusPx * 0.32), -0.8, 0.9);
  ctx.stroke();

  ctx.restore();
  return hub;
}

/**
 * Dynamic hop elevation arc: z = Math.sin(progress * Math.PI) * hopElevationHeight
 */
export function calculateHopZ(
  progress: number,
  hopElevationHeight = DEFAULT_HOP_ELEVATION,
): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return Math.sin(clamped * Math.PI) * hopElevationHeight;
}

/**
 * Two-phase hop horizontal easing (cloned from Expo-Crossy-Road CrossyPlayer.ts PlayerPositionAnimation):
 * Covers 75% of tile distance in the first half of the hop (0..0.5) and settles the final 25% in 0.5..1.0.
 */
export function easeCrossyHopProgress(progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  if (p <= 0.5) {
    // 0 -> 0.75 with smooth ease-out
    const u = p / 0.5;
    return 0.75 * (1 - (1 - u) * (1 - u) * 0.35 - (1 - u) * 0.65);
  }
  // 0.75 -> 1.0 over second half
  const v = (p - 0.5) / 0.5;
  return 0.75 + 0.25 * (1 - (1 - v) * (1 - v));
}

/**
 * Crossy Road squash-and-stretch scale factors (cloned from CrossyPlayer.ts PlayerScaleAnimation & runPosieAnimation)
 * Delivers visible stretch on takeoff, airborne elongation, landing squash, and an elastic settle bounce.
 */
export function computeCrossyScale(
  hopProgress: number,
  isPreparingHop = false,
  landingBounceTimer = 0,
): { scaleX: number; scaleY: number } {
  if (isPreparingHop && hopProgress >= 1) {
    return { scaleX: 1.18, scaleY: 0.78 };
  }
  if (hopProgress < 1) {
    if (hopProgress < 0.25) {
      // Stretch on takeoff (scaleY elongates along jump heading, scaleX narrows)
      const t = hopProgress / 0.25;
      return {
        scaleX: 1.05 - 0.17 * t,
        scaleY: 0.90 + 0.32 * t,
      };
    }
    if (hopProgress < 0.75) {
      // High airborne flight: elongated arc
      return { scaleX: 0.88, scaleY: 1.22 };
    }
    // Landing impact: squash wide onto the ground tile
    const t = (hopProgress - 0.75) / 0.25;
    return {
      scaleX: 0.88 + 0.32 * t,
      scaleY: 1.22 - 0.44 * t,
    };
  }
  if (landingBounceTimer > 0) {
    // Settle with decaying elastic landing bounce
    const bounce = Math.sin((landingBounceTimer / 0.14) * Math.PI);
    return {
      scaleX: 1 + bounce * 0.14,
      scaleY: 1 - bounce * 0.14,
    };
  }
  return { scaleX: 1, scaleY: 1 };
}

export function computeResponsiveTileSize(
  canvasWidth: number,
  canvasHeight: number,
): { tileWidth: number; tileHeight: number } {
  const minDim = Math.min(canvasWidth * 1.12, canvasHeight * 0.95);
  const tileWidth = Math.max(48, Math.min(76, Math.round(minDim / 8.0)));
  const tileHeight = Math.round(tileWidth * 0.76);
  return { tileWidth, tileHeight };
}

export function computeTargetCameraOffset(
  cameraRow: number,
  cameraCol: number,
  canvasWidth: number,
  canvasHeight: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
  verticalRatio = 0.68,
): IsoOffset {
  const isoRow = -cameraRow;
  const targetX =
    canvasWidth * 0.48 -
    (cameraCol * tileWidth - isoRow * (tileWidth * CROSSY_ROW_SKEW_X));
  const targetY =
    canvasHeight * verticalRatio -
    (isoRow * tileHeight + cameraCol * (tileHeight * CROSSY_COL_SLANT_Y));
  return { x: targetX, y: targetY };
}

export function lerpCameraOffset(
  current: IsoOffset,
  target: IsoOffset,
  dt: number,
  speed = 10,
): IsoOffset {
  const alpha = Math.min(1, Math.max(0, 1 - Math.exp(-speed * Math.max(0, dt))));
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

/**
 * Normalizes any angle into [-PI, PI] and performs frame-rate-independent
 * shortest-angle exponential smoothing.
 */
export function lerpShortestAngle(
  current: number,
  target: number,
  dt: number,
  speed = 26,
): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const alpha = Math.min(1, Math.max(0, 1 - Math.exp(-speed * Math.max(0, dt))));
  let next = current + diff * alpha;
  while (next > Math.PI) next -= Math.PI * 2;
  while (next < -Math.PI) next += Math.PI * 2;
  return next;
}

/**
 * Computes exact screen-space rotation angle from world logical heading
 * (0 = forward +row, +PI/2 = right +col, -PI/2 = left -col, PI = back -row)
 * using the `projectGridTile` orthographic basis vectors.
 */
export function computeOrthographicHeadingAngle(
  logicalAngle: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): number {
  const origin = projectGridTile(0, 0, tileWidth, tileHeight, { x: 0, y: 0 }, 0);
  const fwd = projectGridTile(1, 0, tileWidth, tileHeight, { x: 0, y: 0 }, 0);
  const right = projectGridTile(0, 1, tileWidth, tileHeight, { x: 0, y: 0 }, 0);

  const fx = fwd.isoX - origin.isoX;
  const fy = fwd.isoY - origin.isoY;
  const rx = right.isoX - origin.isoX;
  const ry = right.isoY - origin.isoY;

  const dirRow = Math.cos(logicalAngle);
  const dirCol = Math.sin(logicalAngle);
  return Math.atan2(dirRow * fy + dirCol * ry, dirRow * fx + dirCol * rx);
}

/**
 * Smart 2-slot Crossy Road input buffer:
 * - Caps same-direction queued hops at 1 (prevents runaway mashing).
 * - Preserves 2 distinct directional moves in FIFO order (e.g. Left then Up).
 */
export function enqueueSmartRoadsterHop(
  queue: Array<[number, number]>,
  dRow: number,
  dCol: number,
  maxSlots = 2,
): Array<[number, number]> {
  if (queue.length === 0) {
    queue.push([dRow, dCol]);
    return queue;
  }
  const hasSameQueued = queue.some(([r, c]) => r === dRow && c === dCol);
  if (hasSameQueued) {
    return queue;
  }
  if (queue.length < maxSlots) {
    queue.push([dRow, dCol]);
  }
  return queue;
}

export function getStageInfo(row: number): {
  stageNumber: number;
  stageCode: string;
  title: string;
  fullLabel: string;
  speedMultiplier: number;
  trafficDensity: number;
  themeAccent: string;
} {
  // Stage advances every 10 hops (and at every 15-hop checkpoint) so environment variety is seen early and escalates steadily
  const stageNumber = Math.floor(Math.max(0, row) / 10) + 1;
  const stageCode = String(stageNumber).padStart(2, '0');
  const themes = [
    { title: 'THE OUTER HIGHWAY', accent: '#38bdf8' },
    { title: 'STARSHIP LAUNCH CORRIDOR', accent: '#f43f5e' },
    { title: 'ASDS BOOSTER CANAL', accent: '#2dd4bf' },
    { title: 'STARBASE BOCA CHICA', accent: '#f59e0b' },
    { title: 'ORBITAL STARLINK GRID', accent: '#a855f7' },
  ];
  const picked = themes[(stageNumber - 1) % themes.length];
  const speedMultiplier = Number(
    Math.min(2.15, 1 + (stageNumber - 1) * 0.18 + Math.max(0, row) * 0.005).toFixed(2),
  );
  const trafficDensity = Math.min(4, 2 + Math.floor((stageNumber - 1) / 2));
  return {
    stageNumber,
    stageCode,
    title: picked.title,
    fullLabel: `STAGE ${stageCode}: ${picked.title}`,
    speedMultiplier,
    trafficDensity,
    themeAccent: picked.accent,
  };
}

export function getHopsUntilCheckpoint(
  maxRowReached: number,
  interval = CHECKPOINT_INTERVAL,
): number {
  const rem = Math.max(0, maxRowReached) % interval;
  return interval - rem;
}

function seededRand(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xfffffff) / 0x10000000;
  };
}

/**
 * Helper from Expo-Crossy-Road CrossyGame.ts:
 * Returns all unblocked playable columns (0..8) from a grass/plaza row.
 */
export function getClearPositionsFromGrass(lane?: LaneData): number[] {
  const blocked = new Set(lane?.trees ?? []);
  const clear: number[] = [];
  for (let c = 0; c < GRID_COLS; c++) {
    if (!blocked.has(c)) {
      clear.push(c);
    }
  }
  return clear;
}

const TESLA_TRAFFIC_PALETTE = [
  { variant: 'red_car', color: '#e11d48' }, // Model S Plaid Midnight Crimson
  { variant: 'blue_car', color: '#0ea5e9' }, // Model Y Electric Cyan
  { variant: 'taxi', color: '#eab308' }, // Tesla Cybercab Robotaxi Gold
  { variant: 'green_car', color: '#10b981' }, // Roadster Gunmetal Emerald
  { variant: 'orange_car', color: '#f8fafc' }, // Pearl White Model 3 Performance
  { variant: 'purple_car', color: '#8b5cf6' }, // Ultraviolet Cyber-Coupe
  { variant: 'police_car', color: '#38bdf8' }, // Starbase Security Interceptor
];

/**
 * Cloned & adapted from Expo-Crossy-Road-master (`CrossyGame.ts`, `Row/Grass.ts`, `Row/Road.ts`, `Row/Water.ts`, `Row/RailRoad.ts`):
 * - Uses wide [-7, 15] off-screen spawn/wrap span (22 columns) so cars and logs never pop or bunch up.
 * - Coordinates adjacent grass & water rows (`requiredClearPositions` / `lilyPadPositions`) to guarantee a winnable path.
 * - Uses SpaceX Starships as high-speed trains on RailRoad (`hyperloop`) tracks.
 * - Escalates traffic speed and density per stage via `getStageInfo(index)`.
 */
function getPlannedSegmentLaneType(index: number, seedBase: number): LaneType {
  const segment = Math.floor(index / CHECKPOINT_INTERVAL);
  const offset = index % CHECKPOINT_INTERVAL;
  if (offset === 0) return 'plaza';

  if (segment === 0) {
    // Rows 3..14: cohesive early highway, safe plazas, canal with lilypad at row 8, hazard, hyperloop
    const earlySchedule: Record<number, LaneType> = {
      3: 'highway',
      4: 'highway',
      5: 'plaza',
      6: 'highway',
      7: 'canal',
      8: 'canal',
      9: 'hazard',
      10: 'highway',
      11: 'highway',
      12: 'highway',
      13: 'hyperloop',
      14: 'plaza',
    };
    if (earlySchedule[offset]) {
      return earlySchedule[offset];
    }
  }

  // Deterministic 15-row segment chunk planner: clusters of 2-3 highways / canals separated by 1-2 safe plazas
  const segRng = seededRand(segment * 31337 + seedBase);
  const plan: LaneType[] = new Array(CHECKPOINT_INTERVAL).fill('plaza');
  let cursor = 1;

  // Deterministic cluster sequence covering all 5 lane varieties cleanly within every 15-row segment
  const firstHazard = segRng() < 0.5 ? 'hazard' : 'plaza';
  const clusters: Array<{ type: LaneType; minLen: number; maxLen: number }> = [
    { type: 'highway', minLen: 2, maxLen: Math.min(4, 2 + Math.floor(segment / 2)) },
    { type: firstHazard, minLen: 1, maxLen: 2 },
    { type: 'canal', minLen: 2, maxLen: 3 },
    { type: firstHazard === 'hazard' ? 'plaza' : 'hazard', minLen: 1, maxLen: 1 },
    { type: 'hyperloop', minLen: 1, maxLen: segRng() < 0.35 ? 2 : 1 },
    { type: 'plaza', minLen: 1, maxLen: 1 },
    { type: 'highway', minLen: 2, maxLen: 3 },
    { type: 'plaza', minLen: 1, maxLen: 2 },
  ];

  // Rotate starting biome slightly for segments >= 2 while preserving every cluster type in 0..60
  const rotateBy = segment <= 1 ? 0 : Math.floor(segRng() * 2) * 2;
  let ci = 0;
  while (cursor < CHECKPOINT_INTERVAL) {
    const pick = clusters[(ci + rotateBy) % clusters.length];
    const span =
      pick.minLen +
      Math.floor(segRng() * (pick.maxLen - pick.minLen + 1));
    for (let k = 0; k < span && cursor < CHECKPOINT_INTERVAL; k++) {
      plan[cursor] = pick.type;
      cursor++;
    }
    ci++;
  }

  return plan[offset];
}

export function generateLane(
  index: number,
  seedBase = 101,
  previousLane?: LaneData,
): LaneData {
  // Back wall rows behind starting area (CrossyGame.ts Fill.solid)
  if (index < -2) {
    const solidTrees = Array.from({ length: GRID_COLS }, (_, c) => c);
    return {
      index,
      type: 'plaza',
      speed: 0,
      obstacles: [],
      trees: solidTrees,
      barriers: solidTrees.map((c) => ({
        col: c,
        kind: c % 2 === 0 ? 'tree' : 'block',
        height: 28,
        variant: c % 3,
      })),
      items: [],
      warningTimer: 0,
      trainActive: false,
      trainPosition: -18,
      trainWidth: 11,
      trainMoving: false,
    };
  }

  // Safe starting Starbase launch pad zone (CrossyGame.ts Fill.empty around startingRow)
  if (index <= 2) {
    const initialTrees = index <= 0 ? [] : [0, 8];
    return {
      index,
      type: 'plaza',
      speed: 0,
      obstacles: [],
      trees: initialTrees,
      barriers: initialTrees.map((c, idx) => ({
        col: c,
        kind: 'tree',
        height: 26 + (idx % 2) * 4,
        variant: idx % 3,
      })),
      items: index === 2 ? [{ col: 4, kind: 'chip', collected: false }] : [],
      warningTimer: 0,
      trainActive: false,
      trainPosition: -18,
      trainWidth: 11,
      trainMoving: false,
    };
  }

  const stage = getStageInfo(index);
  const rng = seededRand(index * 7919 + seedBase);
  const plannedType = getPlannedSegmentLaneType(index, seedBase);
  // Alternate direction on consecutive lanes so moving logs/cars cross cleanly
  const prevDir =
    previousLane && previousLane.speed !== 0
      ? Math.sign(previousLane.speed)
      : 0;
  const dir =
    prevDir !== 0 && rng() < 0.72 ? -prevDir : rng() > 0.5 ? 1 : -1;

  // 1. Grass / Starbase Plaza or Megapack Hazard Row (Row/Grass.ts)
  // Also forced every 15 rows for Supercharger Flashcard Checkpoints
  const isCheckpointRow = index > 0 && index % CHECKPOINT_INTERVAL === 0;
  if (plannedType === 'plaza' || plannedType === 'hazard' || isCheckpointRow) {
    const isHazardZone = !isCheckpointRow && plannedType === 'hazard';

    // Coordinate with preceding Water row (`CrossyGame.ts` lines 282-291):
    // Keep all lilyPadPositions (and center corridor) clear so player is never trapped!
    const requiredClear = new Set<number>([4]);
    if (previousLane?.type === 'canal' && previousLane.lilyPadPositions) {
      for (const padCol of previousLane.lilyPadPositions) {
        requiredClear.add(Math.round(padCol));
      }
    }

    const trees: number[] = [];
    const barriers: LaneBarrier[] = [];

    if (!isCheckpointRow) {
      // Cloned from Row/Grass.ts treeGen: 1 to 3 obstacles in the 9-col playable area, scaling slightly with stage
      const maxObstacles = Math.min(
        4,
        Math.round(rng() * 2) + 1 + (stage.stageNumber >= 3 ? 1 : 0),
      );
      for (let c = 0; c < GRID_COLS; c++) {
        if (trees.length >= maxObstacles) break;
        if (requiredClear.has(c)) continue;
        if (rng() > 0.62) {
          trees.push(c);
          // Row/Grass.ts HAS_VARIETY: boulder/megapack block, cyber tree, or supercharger gate
          const vRoll = rng();
          const kind: 'tree' | 'gate' | 'block' = isHazardZone
            ? vRoll < 0.55
              ? 'gate'
              : 'block'
            : vRoll < 0.6
              ? 'tree'
              : vRoll < 0.82
                ? 'block'
                : 'gate';
          barriers.push({
            col: c,
            kind,
            height:
              kind === 'tree'
                ? 26 + Math.floor(rng() * 8)
                : kind === 'gate'
                  ? 25
                  : 19,
            variant: Math.floor(rng() * 4),
          });
        }
      }
    }

    const items: LaneItem[] = [];
    const openCols = Array.from({ length: GRID_COLS }, (_, i) => i).filter(
      (c) => !trees.includes(c),
    );
    if (openCols.length > 0 && rng() < (isHazardZone ? 0.58 : 0.38)) {
      const itemCol = openCols[Math.floor(rng() * openCols.length)];
      items.push({
        col: itemCol,
        kind: 'chip',
        collected: false,
      });
    }

    return {
      index,
      type: isHazardZone ? 'hazard' : 'plaza',
      speed: 0,
      obstacles: [],
      trees,
      barriers,
      items,
      warningTimer: 0,
      trainActive: false,
      trainPosition: -18,
      trainWidth: 11,
      trainMoving: false,
    };
  }

  // 2. Road Row (`Row/Road.ts`) - Autonomous Tesla Traffic across 22-col span [-7, 15]
  if (plannedType === 'highway') {
    const isEarlyRow = index < 10;
    const isSemiLane = isEarlyRow ? rng() < 0.22 : rng() < 0.34;
    // Per-row traffic speed archetypes modeled after Expo-Crossy-Road Road.ts (0.02..0.08/frame)
    // Ensure consecutive highway lanes have distinct speeds so adjacent rows never move in lockstep
    const speedArchetype = rng();
    let baseSpeed = isEarlyRow
      ? isSemiLane
        ? 1.05 + speedArchetype * 0.65 // Calm early semi (1.05..1.70)
        : speedArchetype < 0.40
          ? 1.25 + rng() * 0.35 // Calm early cruiser (1.25..1.60)
          : speedArchetype < 0.80
            ? 1.70 + rng() * 0.45 // Calm early commuter (1.70..2.15)
            : 2.20 + rng() * 0.45 // Calm early express (2.20..2.65)
      : isSemiLane
        ? 1.30 + speedArchetype * 0.95
        : speedArchetype < 0.35
          ? 1.55 + rng() * 0.50 // Cruiser lane
          : speedArchetype < 0.78
            ? 2.15 + rng() * 0.70 // Commuter lane
            : 2.80 + rng() * 0.60; // Express interceptor lane
    if (
      previousLane?.type === 'highway' &&
      Math.abs(baseSpeed * stage.speedMultiplier - Math.abs(previousLane.speed)) < 0.45
    ) {
      baseSpeed = baseSpeed > 2.3 ? baseSpeed - 0.65 : baseSpeed + 0.65;
    }
    const speed = baseSpeed * stage.speedMultiplier * dir;

    // Cloned from Road.ts: 2 vehicles in early rows for calm readable pacing, up to 3 in higher stages
    const numCars = isEarlyRow
      ? 2
      : isSemiLane
        ? stage.stageNumber >= 3 && rng() < 0.45
          ? 3
          : 2
        : stage.stageNumber >= 2 || rng() >= 0.45
          ? 3
          : 2;

    // Non-uniform per-row gap patterns (modeled after Expo-Crossy-Road Road.ts: xPos -= (Math.random() * 3 + 5) * xDir)
    // Creates readable platoons followed by generous crossing windows instead of robotic equal spacing
    const isPlatoonPattern = rng() < 0.48;
    const obstacles: LaneObstacle[] = [];
    let cursorX = WORLD_WRAP_MIN + rng() * 6.5;

    for (let i = 0; i < numCars; i++) {
      const obsWidth = isSemiLane ? 1.85 : 1.15;
      if (i > 0) {
        const gapCols = isEarlyRow
          ? obsWidth + 6.2 + rng() * 3.6 // Extra generous crossing windows in early rows
          : isPlatoonPattern && i === 1
            ? obsWidth + 2.85 + rng() * 1.85 // Tight 2-vehicle platoon
            : obsWidth + 5.15 + rng() * 3.4; // Wide Crossy-Road crossing gap
        cursorX += gapCols;
      }
      const rawX =
        WORLD_WRAP_MIN +
        ((((cursorX - WORLD_WRAP_MIN) % WORLD_WRAP_SPAN) + WORLD_WRAP_SPAN) %
          WORLD_WRAP_SPAN);

      if (isSemiLane) {
        const semiVariants = ['white_semi', 'red_semi', 'blue_truck'] as const;
        const sv = semiVariants[(i + index) % semiVariants.length];
        obstacles.push({
          x: rawX,
          width: obsWidth,
          kind: 'semi',
          color: sv === 'white_semi' ? '#f8fafc' : sv === 'red_semi' ? '#dc2626' : '#3b82f6',
          variant: sv === 'blue_truck' ? 'blue_truck' : 'white_semi',
        });
      } else {
        const pick =
          TESLA_TRAFFIC_PALETTE[
            Math.floor(rng() * TESLA_TRAFFIC_PALETTE.length)
          ];
        const kind: ObstacleKind = rng() < 0.28 ? 'pod' : 'coupe';
        obstacles.push({
          x: rawX,
          width: obsWidth,
          kind,
          color: pick.color,
          variant: pick.variant,
          elevation: kind === 'pod' ? 4 : 0,
        });
      }
    }

    const items: LaneItem[] = [];
    if (rng() < 0.25) {
      items.push({
        col: Math.floor(rng() * (GRID_COLS - 2)) + 1,
        kind: 'chip',
        collected: false,
      });
    }

    return {
      index,
      type: 'highway',
      speed,
      obstacles,
      trees: [],
      barriers: [],
      items,
      warningTimer: 0,
      trainActive: false,
      trainPosition: -18,
      trainWidth: 11,
      trainMoving: false,
      isFirstRoadLane: previousLane ? previousLane.type !== 'highway' : true,
    };
  }

  // 3. RailRoad Row (`Row/RailRoad.ts`) - SpaceX Starship Supersonic Launch Track!
  if (plannedType === 'hyperloop') {
    const trainWidth = 11;
    const trainSpeed = (28 + Math.min(12, (stage.stageNumber - 1) * 3)) * dir;
    return {
      index,
      type: 'hyperloop',
      speed: trainSpeed,
      obstacles: [],
      trees: [],
      barriers: [],
      items:
        rng() < 0.35
          ? [
              {
                col: Math.floor(rng() * (GRID_COLS - 2)) + 1,
                kind: 'chip',
                collected: false,
              },
            ]
          : [],
      warningTimer: rng() * 2.1,
      trainActive: false,
      trainPosition: dir > 0 ? -16 : GRID_COLS + 16,
      trainWidth,
      trainMoving: false,
    };
  }

  // 4. Water Row (`Row/Water.ts`) - Dynamic Logs/Barges OR Static LilyPad Drone Pads
  const isLilyPadRow =
    index > 6 &&
    index % 4 === 0 &&
    previousLane?.waterMode !== 'lilypad';

  if (isLilyPadRow) {
    // Cloned from Row/Water.ts generateStatic(clearPositions)
    const clearPositions =
      previousLane &&
      (previousLane.type === 'plaza' || previousLane.type === 'hazard')
        ? getClearPositionsFromGrass(previousLane)
        : [1, 2, 3, 4, 5, 6, 7];

    const numPads = Math.floor(rng() * 2) + 3; // 3 to 4 pads across 0..8
    const positions: number[] = [];
    let colPos = Math.floor(rng() * 2) + 1;
    for (let i = 0; i < numPads; i++) {
      if (colPos < GRID_COLS - 1) {
        positions.push(colPos);
      }
      colPos += Math.floor(rng() * 2) + 2;
    }

    // Ensure at least one lily pad is at a clear position from the previous grass row (Water.ts lines 57-71)
    if (clearPositions.length > 0) {
      const hasAccessiblePad = positions.some((p) =>
        clearPositions.includes(p),
      );
      if (!hasAccessiblePad) {
        const clearPick =
          clearPositions[Math.floor(rng() * clearPositions.length)];
        positions[0] = clearPick;
        positions.sort((a, b) => a - b);
      }
    }

    const obstacles: LaneObstacle[] = positions.map((p) => ({
      x: p - 0.1,
      width: 1.2,
      kind: 'lilypad',
      color: '#10b981',
    }));

    return {
      index,
      type: 'canal',
      speed: 0,
      obstacles,
      trees: [],
      barriers: [],
      items: [],
      warningTimer: 0,
      trainActive: false,
      trainPosition: -18,
      trainWidth: 11,
      trainMoving: false,
      waterMode: 'lilypad',
      lilyPadPositions: positions,
    };
  }

  // Cloned from Row/Water.ts generateDynamic:
  // 3 long logs / SpaceX ASDS recovery barges distributed across the 22-col [-7, 15] span,
  // with 1-2 barges ALWAYS inside the playable 0..8 corridor so logs never fail to appear!
  const speed = (1.25 + rng() * 0.95) * Math.min(1.6, stage.speedMultiplier) * dir;
  const numLogs = 3;
  const logSpacing = WORLD_WRAP_SPAN / numLogs; // 7.33 columns apart
  const logWidth = 2.65; // Generous 2.65-column barge/log length
  // Anchor first log inside playable corridor [1..5] so player never waits for an empty river
  const firstX = 1.2 + rng() * 3.2;
  const obstacles: LaneObstacle[] = [];

  for (let i = 0; i < numLogs; i++) {
    let x = firstX + i * logSpacing;
    while (x > WORLD_WRAP_MAX) x -= WORLD_WRAP_SPAN;
    while (x < WORLD_WRAP_MIN) x += WORLD_WRAP_SPAN;
    obstacles.push({
      x,
      width: logWidth,
      kind: 'barge',
      color: '#38bdf8',
      variant: i % 2 === 0 ? 'asds_barge' : 'oak_log',
    });
  }

  return {
    index,
    type: 'canal',
    speed,
    obstacles,
    trees: [],
    barriers: [],
    items: [],
    warningTimer: 0,
    trainActive: false,
    trainPosition: -18,
    trainWidth: 11,
    trainMoving: false,
    waterMode: 'log',
  };
}

/**
 * Advances all lane obstacles (Road.ts drive, Water.ts move, RailRoad.ts Starship train drive)
 * across the 22-column off-screen wrap range [WORLD_WRAP_MIN, WORLD_WRAP_MAX].
 */
export function advanceLaneObstacles(lane: LaneData, dt: number): {
  starshipJustLaunched: boolean;
} {
  let starshipJustLaunched = false;

  if (lane.type === 'highway' || lane.type === 'canal') {
    if (lane.speed === 0) return { starshipJustLaunched: false };
    for (const obs of lane.obstacles) {
      if (obs.kind === 'lilypad') continue;
      obs.x += lane.speed * dt;
      if (lane.speed > 0 && obs.x > WORLD_WRAP_MAX) {
        obs.x -= WORLD_WRAP_SPAN;
      } else if (lane.speed < 0 && obs.x < WORLD_WRAP_MIN) {
        obs.x += WORLD_WRAP_SPAN;
      }
    }
  } else if (lane.type === 'hyperloop') {
    const prevTrain = lane.trainActive;
    const trainWidth = lane.trainWidth ?? 11;
    const dir = lane.speed >= 0 ? 1 : -1;
    lane.warningTimer += dt;

    // RailRoad.ts cycle:
    // 0.0..2.1s: Clear track
    // 2.1..3.2s: Crossing signal lights ring/flash (startRingingLight)
    // 3.2..4.5s: SpaceX Starship streaks across the launch track from off-screen left to right (or right to left)
    if (lane.warningTimer >= 4.5) {
      lane.warningTimer = 0;
      lane.trainActive = false;
      lane.trainMoving = false;
      lane.trainPosition = dir > 0 ? -trainWidth - 5 : GRID_COLS + 5;
    } else if (lane.warningTimer >= 3.2) {
      lane.trainActive = true;
      lane.trainMoving = true;
      const passProgress = (lane.warningTimer - 3.2) / 1.3; // 0..1
      const startX = dir > 0 ? -trainWidth - 3 : GRID_COLS + 3;
      const endX = dir > 0 ? GRID_COLS + 4 : -trainWidth - 4;
      lane.trainPosition = startX + (endX - startX) * passProgress;
      if (!prevTrain) {
        starshipJustLaunched = true;
      }
    } else {
      lane.trainActive = false;
      lane.trainMoving = false;
      lane.trainPosition = dir > 0 ? -trainWidth - 5 : GRID_COLS + 5;
    }
  }

  return { starshipJustLaunched };
}

export function checkLaneCollision(
  lane: LaneData,
  playerCol: number,
): { crashed: boolean; reason?: string; bargeCarrySpeed?: number; landedPadX?: number } {
  // CrossyPlayer heroWidth = 0.60 centered on [playerCol, playerCol + 1] (forgiving 0.20 tile margin on each side)
  const playerLeft = playerCol + 0.20;
  const playerRight = playerCol + 0.80;

  if (lane.type === 'plaza' || lane.type === 'hazard') {
    return { crashed: false };
  }

  if (lane.type === 'hyperloop') {
    if (lane.trainActive) {
      if (lane.trainMoving && lane.trainPosition !== undefined) {
        const trainLeft = lane.trainPosition + TRAIN_FORGIVENESS_MARGIN;
        const trainRight =
          lane.trainPosition + (lane.trainWidth ?? 11) - TRAIN_FORGIVENESS_MARGIN;
        if (playerRight > trainLeft && playerLeft < trainRight) {
          return {
            crashed: true,
            reason: 'Struck by a supersonic SpaceX Starship on the launch rail!',
          };
        }
        return { crashed: false };
      }
      return {
        crashed: true,
        reason: 'Struck by a supersonic SpaceX Starship on the launch rail!',
      };
    }
    return { crashed: false };
  }

  if (lane.type === 'highway') {
    for (const obs of lane.obstacles) {
      // Forgiving hitbox trim (Expo-Crossy-Road Road.ts collisionBox = heroWidth/2 + width/2 - 0.1)
      // Prevents visual bumper/tailfin near-misses from punishing the player
      const margin = Math.min(OBSTACLE_FORGIVENESS_MARGIN, obs.width * 0.2);
      const obsLeft = obs.x + margin;
      const obsRight = obs.x + obs.width - margin;
      if (playerRight > obsLeft && playerLeft < obsRight) {
        return {
          crashed: true,
          reason:
            obs.kind === 'semi'
              ? 'Collided with an autonomous Cyber-Semi!'
              : obs.kind === 'pod'
                ? 'Intercepted by a Boring Co. Flying Transport Pod!'
                : 'Clipped by high-speed Autopilot Cybercab traffic!',
        };
      }
    }
    return { crashed: false };
  }

  if (lane.type === 'canal') {
    const center = playerCol + 0.5;
    for (const obs of lane.obstacles) {
      // Forgiving Crossy Road Water.ts collisionBox margin (+0.30 on each end of log/pad)
      const obsLeft = obs.x - 0.30;
      const obsRight = obs.x + obs.width + 0.30;
      if (center >= obsLeft && center <= obsRight) {
        return {
          crashed: false,
          bargeCarrySpeed: obs.kind === 'lilypad' ? 0 : lane.speed,
          landedPadX:
            obs.kind === 'lilypad' ? Math.round(obs.x + 0.1) : undefined,
        };
      }
    }
    return { crashed: true, reason: 'Dropped into a Plasma Canal chasm!' };
  }

  return { crashed: false };
}

export function checkItemCollection(
  lane: LaneData,
  playerCol: number,
): 'chip' | 'shield' | null {
  if (!lane.items || lane.items.length === 0) return null;
  for (const item of lane.items) {
    if (!item.collected && Math.abs(item.col - playerCol) <= 0.6) {
      item.collected = true;
      return item.kind;
    }
  }
  return null;
}

/**
 * Detects a tight road/train near-miss (0 < clearance < 0.25 cols)
 * between the player hitbox and an approaching or passing vehicle/Starship.
 */
export function detectCloseCall(lane: LaneData, playerCol: number): boolean {
  const playerLeft = playerCol + 0.20;
  const playerRight = playerCol + 0.80;

  if (lane.type === 'highway') {
    for (const obs of lane.obstacles) {
      const margin = Math.min(OBSTACLE_FORGIVENESS_MARGIN, obs.width * 0.2);
      const obsLeft = obs.x + margin;
      const obsRight = obs.x + obs.width - margin;
      if (playerRight <= obsLeft) {
        const clearance = obsLeft - playerRight;
        if (clearance > 0 && clearance < 0.25) return true;
      } else if (playerLeft >= obsRight) {
        const clearance = playerLeft - obsRight;
        if (clearance > 0 && clearance < 0.25) return true;
      }
    }
  } else if (lane.type === 'hyperloop' && lane.trainActive && lane.trainMoving && lane.trainPosition !== undefined) {
    const trainLeft = lane.trainPosition + TRAIN_FORGIVENESS_MARGIN;
    const trainRight = lane.trainPosition + (lane.trainWidth ?? 11) - TRAIN_FORGIVENESS_MARGIN;
    if (playerRight <= trainLeft) {
      const clearance = trainLeft - playerRight;
      if (clearance > 0 && clearance < 0.25) return true;
    } else if (playerLeft >= trainRight) {
      const clearance = playerLeft - trainRight;
      if (clearance > 0 && clearance < 0.25) return true;
    }
  }
  return false;
}

export function createInitialEngineState(
  isBreakMode = false,
  seedOverride?: number,
  vehicleId: RoadsterVehicleId = 'roadster',
): RoadsterEngineState {
  const seedBase =
    seedOverride ?? Math.floor(Math.random() * 90000) + 1000;
  const lanes = new Map<number, LaneData>();
  let prevLane: LaneData | undefined;
  for (let r = -6; r <= 32; r++) {
    const lane = generateLane(r, seedBase, prevLane);
    lanes.set(r, lane);
    prevLane = lane;
  }
  const initialOffset = computeTargetCameraOffset(
    0,
    4,
    450,
    580,
    DEFAULT_TILE_WIDTH,
    DEFAULT_TILE_HEIGHT,
  );
  return {
    playerRow: 0,
    playerCol: 4,
    renderRow: 0,
    renderCol: 4,
    hopZ: 0,
    hopProgress: 1,
    hopFromRow: 0,
    hopFromCol: 4,
    hopToRow: 0,
    hopToCol: 4,
    facingAngle: 0,
    renderFacingAngle: 0,
    cameraRow: 0,
    cameraCol: 4,
    cameraOffset: initialOffset,
    cameraShake: 0,
    maxRowReached: 0,
    score: 0,
    bonusScore: 0,
    multiplier: 1.0,
    hp: isBreakMode ? 1 : MAX_SHIELDS,
    lastCheckpointRow: 0,
    lanes,
    inputQueue: [],
    particles: [],
    floatingTexts: [],
    invulnerableTimer: 0,
    thrustBurstTimer: 0,
    seedBase,
    vehicleId,
    isPreparingHop: false,
    landingBounceTimer: 0,
    bargeBounceTimer: 0,
  };
}

/**
 * Draws a bird's-eye orthographic ground tile by projecting all 4 grid corners
 * `[laneRow - 0.5 .. laneRow + 0.5] x [col - 0.5 .. col + 0.5]` with 3D slab bevels.
 */
function drawIsoTile(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  col: number,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  topColor: string,
  leftEdgeColor: string,
  rightEdgeColor: string,
  borderColor?: string,
  slabDepth = 6,
) {
  const tBL = projectGridTile(laneRow + 0.5, col - 0.5, tileW, tileH, offset, 0);
  const tBR = projectGridTile(laneRow + 0.5, col + 0.5, tileW, tileH, offset, 0);
  const tFR = projectGridTile(laneRow - 0.5, col + 0.5, tileW, tileH, offset, 0);
  const tFL = projectGridTile(laneRow - 0.5, col - 0.5, tileW, tileH, offset, 0);

  if (slabDepth > 0) {
    // Front 3D slab bevel (tFL -> tFR)
    ctx.fillStyle = leftEdgeColor;
    ctx.beginPath();
    ctx.moveTo(tFL.isoX, tFL.isoY);
    ctx.lineTo(tFR.isoX, tFR.isoY);
    ctx.lineTo(tFR.isoX, tFR.isoY + slabDepth);
    ctx.lineTo(tFL.isoX, tFL.isoY + slabDepth);
    ctx.closePath();
    ctx.fill();

    // Right 3D slab bevel (tFR -> tBR)
    ctx.fillStyle = rightEdgeColor;
    ctx.beginPath();
    ctx.moveTo(tFR.isoX, tFR.isoY);
    ctx.lineTo(tBR.isoX, tBR.isoY);
    ctx.lineTo(tBR.isoX, tBR.isoY + slabDepth);
    ctx.lineTo(tFR.isoX, tFR.isoY + slabDepth);
    ctx.closePath();
    ctx.fill();
  }

  // Top bird's-eye surface quad
  ctx.fillStyle = topColor;
  ctx.beginPath();
  ctx.moveTo(tBL.isoX, tBL.isoY);
  ctx.lineTo(tBR.isoX, tBR.isoY);
  ctx.lineTo(tFR.isoX, tFR.isoY);
  ctx.lineTo(tFL.isoX, tFL.isoY);
  ctx.closePath();
  ctx.fill();

  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draws a 3D extruded voxel prism box in Crossy Road bird's-eye top-down perspective
 * over [colStart, colStart + widthCols] at laneRow.
 */
function drawIsoPrism(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  colStart: number,
  widthCols: number,
  depthRows: number,
  heightPx: number,
  zBase: number,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  colors: {
    top: string;
    left: string;
    right: string;
    stroke?: string;
    glow?: string;
  },
) {
  const rNear = laneRow - depthRows * 0.5; // Front edge (closer to bottom of screen)
  const rFar = laneRow + depthRows * 0.5; // Back edge (further up the screen)
  const cLeft = colStart - 0.5;
  const cRight = colStart - 0.5 + widthCols;

  const bFL = projectGridTile(rNear, cLeft, tileW, tileH, offset, zBase);
  const bFR = projectGridTile(rNear, cRight, tileW, tileH, offset, zBase);
  const bBR = projectGridTile(rFar, cRight, tileW, tileH, offset, zBase);
  const bBL = projectGridTile(rFar, cLeft, tileW, tileH, offset, zBase);

  const tFL = { isoX: bFL.isoX, isoY: bFL.isoY - heightPx };
  const tFR = { isoX: bFR.isoX, isoY: bFR.isoY - heightPx };
  const tBR = { isoX: bBR.isoX, isoY: bBR.isoY - heightPx };
  const tBL = { isoX: bBL.isoX, isoY: bBL.isoY - heightPx };

  ctx.save();

  // Crisp Crossy Road directional ground shadow when close to ground
  if (zBase <= 4 && heightPx >= 8) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.24)';
    ctx.beginPath();
    ctx.moveTo(bFL.isoX - 4, bFL.isoY + 3);
    ctx.lineTo(bFR.isoX - 2, bFR.isoY + 4);
    ctx.lineTo(bBR.isoX - 2, bBR.isoY + 3);
    ctx.lineTo(bBL.isoX - 5, bBL.isoY + 2);
    ctx.closePath();
    ctx.fill();
  }

  if (colors.glow) {
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 10;
  }

  // Front vertical face facing viewer at bottom of screen (bFL -> bFR)
  ctx.fillStyle = colors.left;
  ctx.beginPath();
  ctx.moveTo(bFL.isoX, bFL.isoY);
  ctx.lineTo(bFR.isoX, bFR.isoY);
  ctx.lineTo(tFR.isoX, tFR.isoY);
  ctx.lineTo(tFL.isoX, tFL.isoY);
  ctx.closePath();
  ctx.fill();

  // Right vertical side face (bFR -> bBR)
  ctx.fillStyle = colors.right;
  ctx.beginPath();
  ctx.moveTo(bFR.isoX, bFR.isoY);
  ctx.lineTo(bBR.isoX, bBR.isoY);
  ctx.lineTo(tBR.isoX, tBR.isoY);
  ctx.lineTo(tFR.isoX, tFR.isoY);
  ctx.closePath();
  ctx.fill();

  // Prominent bird's-eye top roof face (tFL -> tFR -> tBR -> tBL)
  ctx.fillStyle = colors.top;
  ctx.beginPath();
  ctx.moveTo(tFL.isoX, tFL.isoY);
  ctx.lineTo(tFR.isoX, tFR.isoY);
  ctx.lineTo(tBR.isoX, tBR.isoY);
  ctx.lineTo(tBL.isoX, tBL.isoY);
  ctx.closePath();
  ctx.fill();

  if (colors.stroke) {
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();
}

function traceRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

/**
 * Draws the 3D Crossing Signal Light (`TrainLight.ts` & `RailRoad.ts` from Expo-Crossy-Road).
 * Features alternating `active_light_a` and `active_light_b` every 200ms (`ringLight`).
 */
function drawStarshipSignalGantry(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  col: number,
  isWarning: boolean,
  trainActive: boolean,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  now: number,
) {
  // Striped crossing signal mast (RailRoad.ts light.position.z = -0.5)
  drawIsoPrism(ctx, laneRow - 0.3, col + 0.38, 0.22, 0.22, 26, 0, tileW, tileH, offset, {
    top: '#f8fafc',
    left: '#334155',
    right: '#64748b',
  });
  // Crossarm signal housing
  drawIsoPrism(ctx, laneRow - 0.3, col + 0.14, 0.7, 0.26, 8, 20, tileW, tileH, offset, {
    top: '#1e293b',
    left: '#090d16',
    right: '#0f172a',
    stroke: isWarning || trainActive ? '#f43f5e' : '#64748b',
  });

  // Alternating dual red signal lamps (active_0 / active_1 from RailRoad.ts ringLight 200ms)
  const lampCenter = projectGridTile(laneRow - 0.3, col, tileW, tileH, offset, 24);
  const phase = Math.floor(now / 180) % 2 === 0;
  const active = isWarning || trainActive;

  ctx.save();
  // Lamp A
  const lampAOn = active && phase;
  ctx.fillStyle = lampAOn ? '#ff2a55' : '#4c0519';
  if (lampAOn) {
    ctx.shadowColor = '#f43f5e';
    ctx.shadowBlur = 14;
  }
  ctx.beginPath();
  ctx.arc(lampCenter.isoX - 5.5, lampCenter.isoY, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Lamp B
  const lampBOn = active && !phase;
  ctx.shadowBlur = lampBOn ? 14 : 0;
  ctx.fillStyle = lampBOn ? '#ff2a55' : '#4c0519';
  ctx.beginPath();
  ctx.arc(lampCenter.isoX + 5.5, lampCenter.isoY, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the SpaceX Hyperloop / Starship Maglev Train streaking across a `hyperloop` corridor.
 * Features a sleek tapered 3D aerodynamic nosecone, articulated high-speed fuselage cars
 * with illuminated cabin windows, and trailing red/cyan plasma streaks.
 */
function drawSpaceXStarshipTrain(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  trainStartCol: number,
  trainWidthCols: number,
  speed: number,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  now: number,
) {
  const clampedStart = Math.max(APRON_COLS_LEFT - 1, trainStartCol);
  const clampedEnd = Math.min(APRON_COLS_RIGHT + 1, trainStartCol + trainWidthCols);
  const visibleLen = clampedEnd - clampedStart;
  if (visibleLen <= 0.3) return;

  const metrics: IsometricMetrics = { tileWidth: tileW, tileHeight: tileH };
  const movingRight = speed >= 0;
  const rNear = laneRow - 0.34;
  const rFar = laneRow + 0.34;
  const rMid = laneRow;
  const dirSign = movingRight ? 1 : -1;

  // Align leading nosecone tip closely with trainPosition + trainWidth (collision box bounds)
  const noseLen = Math.min(1.35, Math.max(0.6, trainWidthCols * 0.14));
  const rawTipCol = movingRight
    ? trainStartCol + trainWidthCols - 0.5
    : trainStartCol - 0.5;
  const rawNoseBaseCol = rawTipCol - dirSign * noseLen;
  const rawTailCol = movingRight
    ? trainStartCol - 0.5
    : trainStartCol + trainWidthCols - 0.5;

  const cStart = movingRight
    ? Math.max(APRON_COLS_LEFT - 1, rawTailCol)
    : Math.max(APRON_COLS_LEFT - 1, rawNoseBaseCol);
  const cEnd = movingRight
    ? Math.min(APRON_COLS_RIGHT + 1, rawNoseBaseCol)
    : Math.min(APRON_COLS_RIGHT + 1, rawTailCol);
  const hasVisibleBarrel = cEnd - cStart > 0.2;

  const noseBaseCol = rawNoseBaseCol;
  const tailBaseCol = movingRight ? cStart : cEnd;

  // 1. Intense Multi-Beam Crimson & Amber Laser Streaks along the induction rails
  const trailStart = movingRight ? Math.max(APRON_COLS_LEFT - 1, rawTailCol - 4.5) : rawTailCol;
  const trailEnd = movingRight ? rawTailCol : Math.min(APRON_COLS_RIGHT + 1, rawTailCol + 4.5);
  if (trailEnd > trailStart && trailEnd >= APRON_COLS_LEFT - 1 && trailStart <= APRON_COLS_RIGHT + 1) {
    const clampedTrailStart = Math.max(APRON_COLS_LEFT - 1, trailStart);
    const clampedTrailEnd = Math.min(APRON_COLS_RIGHT + 1, trailEnd);
    drawPoly3D(
      ctx,
      [
        [clampedTrailStart, laneRow - 0.32, 2],
        [clampedTrailEnd, laneRow - 0.32, 2],
        [clampedTrailEnd, laneRow + 0.32, 2],
        [clampedTrailStart, laneRow + 0.32, 2],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [movingRight ? clampedTrailEnd : clampedTrailStart, laneRow, 2],
          to: [movingRight ? clampedTrailStart : clampedTrailEnd, laneRow, 2],
          stops: [
            [0, 'rgba(255, 42, 75, 0.88)'],
            [0.35, 'rgba(249, 115, 22, 0.65)'],
            [0.7, 'rgba(255, 42, 75, 0.28)'],
            [1, 'rgba(255, 42, 75, 0)'],
          ],
        },
      },
    );
  }

  // 2. Aft & Forward Aerodynamic Actuated Flaps (Far-side drawn behind fuselage)
  // Far-side aft delta flap
  if (tailBaseCol >= APRON_COLS_LEFT && tailBaseCol <= APRON_COLS_RIGHT) {
    drawPoly3D(
      ctx,
      [
        [tailBaseCol + dirSign * 0.2, rFar - 0.04, 11],
        [tailBaseCol + dirSign * 1.35, rFar - 0.04, 13],
        [tailBaseCol + dirSign * 0.95, rFar + 0.38, 16],
        [tailBaseCol + dirSign * 0.1, rFar + 0.32, 12],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#1e293b',
        stroke: '#64748b',
      },
    );
  }

  // Far-side forward canard flap
  if (noseBaseCol >= APRON_COLS_LEFT && noseBaseCol <= APRON_COLS_RIGHT) {
    drawPoly3D(
      ctx,
      [
        [noseBaseCol - dirSign * 0.85, rFar - 0.04, 12],
        [noseBaseCol - dirSign * 0.1, rFar - 0.04, 11],
        [noseBaseCol - dirSign * 0.2, rFar + 0.28, 14],
        [noseBaseCol - dirSign * 0.75, rFar + 0.24, 13],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#1e293b',
        stroke: '#64748b',
      },
    );
  }

  if (hasVisibleBarrel) {
    // 3. Black Hexagonal TPS Heat-Shield Lower Belly (z = 3..11)
    drawPoly3D(
      ctx,
      [
        [cStart, rNear, 3],
        [cEnd, rNear, 3],
        [cEnd, rNear, 11],
        [cStart, rNear, 11],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [cStart, rNear, 3],
          to: [cStart, rNear, 11],
          stops: [
            [0, '#050811'],
            [0.6, '#0f172a'],
            [1, '#1e293b'],
          ],
        },
        stroke: '#334155',
        aoShadow: 'rgba(2, 6, 23, 0.65)',
      },
    );

    // 4. Cylindrical 304L Cryogenic Stainless-Steel Upper Fuselage Barrel (z = 11..22)
    drawPoly3D(
      ctx,
      [
        [cStart, rNear, 11],
        [cEnd, rNear, 11],
        [cEnd, rNear + 0.07, 20],
        [cStart, rNear + 0.07, 20],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [cStart, rNear, 11],
          to: [cStart, rNear + 0.07, 20],
          stops: [
            [0, '#64748b'],
            [0.45, '#cbd5e1'],
            [1, '#f8fafc'],
          ],
        },
        stroke: '#475569',
      },
    );

    // 5. Dorsal Stainless Crown & Specular Spine (z = 20..23)
    drawPoly3D(
      ctx,
      [
        [cStart, rNear + 0.07, 20],
        [cEnd, rNear + 0.07, 20],
        [cEnd, rFar - 0.07, 20],
        [cStart, rFar - 0.07, 20],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [cStart, rNear, 22],
          to: [cEnd, rFar, 22],
          stops: [
            [0, '#e2e8f0'],
            [0.45, '#ffffff'],
            [1, '#94a3b8'],
          ],
        },
        stroke: '#cbd5e1',
        specularEdge: [0, 1],
        specularColor: '#ffffff',
      },
    );

    // Dorsal raceway cable spine + vertical stainless weld ring seams
    drawPoly3D(
      ctx,
      [
        [cStart, rMid - 0.04, 21.5],
        [cEnd, rMid - 0.04, 21.5],
        [cEnd, rMid + 0.04, 21.5],
        [cStart, rMid + 0.04, 21.5],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#64748b',
        stroke: '#e2e8f0',
      },
    );

    const segStart = Math.ceil(cStart + 0.5);
    const segEnd = Math.floor(cEnd - 0.5);
    for (let c = segStart; c <= segEnd; c += 0.9) {
      // Circumferential weld ring seam
      const pBot = projectWorld3D(c, rNear, 4, metrics, offset);
      const pMid = projectWorld3D(c, rNear + 0.07, 20, metrics, offset);
      const pFar = projectWorld3D(c, rFar - 0.07, 20, metrics, offset);
      ctx.save();
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(pBot.x, pBot.y);
      ctx.lineTo(pMid.x, pMid.y);
      ctx.lineTo(pFar.x, pFar.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 6. Near-side Aft & Forward Aerodynamic Flaps + Vertical Dorsal Stabilizer Fin
  if (tailBaseCol >= APRON_COLS_LEFT && tailBaseCol <= APRON_COLS_RIGHT) {
    // Near-side aft delta flap
    drawPoly3D(
      ctx,
      [
        [tailBaseCol + dirSign * 0.2, rNear + 0.04, 11],
        [tailBaseCol + dirSign * 1.4, rNear + 0.04, 13],
        [tailBaseCol + dirSign * 0.95, rNear - 0.36, 8],
        [tailBaseCol + dirSign * 0.1, rNear - 0.3, 7],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#0f172a',
        stroke: '#94a3b8',
        specularEdge: [0, 1],
      },
    );

    // Tall vertical dorsal tail stabilizer fin (matching reference Starship)
    drawPoly3D(
      ctx,
      [
        [tailBaseCol + dirSign * 0.3, rMid, 20],
        [tailBaseCol + dirSign * 1.65, rMid, 20],
        [tailBaseCol + dirSign * 0.85, rMid, 33],
        [tailBaseCol + dirSign * 0.2, rMid, 31],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [tailBaseCol, rMid, 20],
          to: [tailBaseCol, rMid, 33],
          stops: [
            [0, '#94a3b8'],
            [0.6, '#e2e8f0'],
            [1, '#0f172a'],
          ],
        },
        stroke: '#f8fafc',
      },
    );
  }

  if (noseBaseCol >= APRON_COLS_LEFT && noseBaseCol <= APRON_COLS_RIGHT) {
    // Near-side forward aero flap
    drawPoly3D(
      ctx,
      [
        [noseBaseCol - dirSign * 0.85, rNear + 0.04, 12],
        [noseBaseCol - dirSign * 0.1, rNear + 0.04, 11],
        [noseBaseCol - dirSign * 0.2, rNear - 0.28, 8],
        [noseBaseCol - dirSign * 0.75, rNear - 0.24, 9],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#0f172a',
        stroke: '#94a3b8',
      },
    );
  }

  // 7. Stepped Voxel / Ogive Black-and-Steel Nosecone at Leading End (trimmed within collision bounds)
  const noseTipCol = Math.max(APRON_COLS_LEFT - 1, Math.min(APRON_COLS_RIGHT + 1, rawTipCol));
  const noseMidCol = (noseBaseCol + noseTipCol) * 0.5;
  if (
    Math.abs(noseTipCol - noseBaseCol) > 0.2 &&
    noseTipCol >= APRON_COLS_LEFT - 1 &&
    noseBaseCol <= APRON_COLS_RIGHT + 1
  ) {
    // Lower black TPS heat-shield nosecone section
    drawPoly3D(
      ctx,
      [
        [noseBaseCol, rNear, 3.5],
        [noseMidCol, rNear + 0.08, 5],
        [noseTipCol, rMid, 8.5],
        [noseMidCol, rNear + 0.1, 15],
        [noseBaseCol, rNear + 0.05, 16],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: '#090d16',
        stroke: '#334155',
      },
    );
    // Upper stainless + black nosecone crown
    drawPoly3D(
      ctx,
      [
        [noseBaseCol, rNear + 0.05, 16],
        [noseMidCol, rNear + 0.1, 15],
        [noseTipCol, rMid, 8.5],
        [noseMidCol, rFar - 0.1, 15],
        [noseBaseCol, rFar - 0.05, 16],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [noseBaseCol, rMid, 18],
          to: [noseTipCol, rMid, 8.5],
          stops: [
            [0, '#e2e8f0'],
            [0.5, '#64748b'],
            [0.55, '#0f172a'],
            [1, '#020617'],
          ],
        },
        stroke: '#94a3b8',
        specularEdge: [0, 1],
      },
    );
  }

  // 8. Blazing 6-Raptor Methalox Exhaust Plume at Trailing Skirt
  const plumeLen = (2.1 + Math.sin(now * 0.09) * 0.5) * (movingRight ? -1 : 1);
  if (tailBaseCol >= APRON_COLS_LEFT - 2 && tailBaseCol <= APRON_COLS_RIGHT + 2) {
    drawPoly3D(
      ctx,
      [
        [tailBaseCol, rNear + 0.06, 6],
        [tailBaseCol + plumeLen, rMid, 11],
        [tailBaseCol, rFar - 0.06, 17],
      ],
      {
        metrics,
        cameraOffset: offset,
        gradient: {
          from: [tailBaseCol, rMid, 11],
          to: [tailBaseCol + plumeLen, rMid, 11],
          stops: [
            [0, '#ffffff'],
            [0.35, '#fb923c'],
            [0.7, '#ff2a4b'],
            [1, 'rgba(255, 42, 75, 0)'],
          ],
        },
      },
    );
  }
}

/**
 * Helper to draw a crisp 3D isometric voxel box with top, front-left, and front-right faces
 * and optional glowing neon edge outlines (matching the reference voxel diorama).
 */
function drawVoxelBox3D(
  ctx: CanvasRenderingContext2D,
  cCenter: number,
  rCenter: number,
  wCols: number,
  dRows: number,
  zBot: number,
  zTop: number,
  metrics: IsometricMetrics,
  offset: Point2D,
  colors: {
    top: string;
    front: string;
    right: string;
    stroke?: string;
    lineWidth?: number;
    glowColor?: string;
    glowBlur?: number;
    aoShadow?: boolean | string;
  },
) {
  const hw = wCols * 0.5;
  const hd = dRows * 0.5;
  const cL = cCenter - hw;
  const cR = cCenter + hw;
  const rN = rCenter - hd;
  const rF = rCenter + hd;

  // Front face (rN, cL -> cR)
  drawPoly3D(
    ctx,
    [
      [cL, rN, zBot],
      [cR, rN, zBot],
      [cR, rN, zTop],
      [cL, rN, zTop],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: colors.front,
      stroke: colors.stroke,
      lineWidth: colors.lineWidth ?? 1.0,
      aoShadow: colors.aoShadow,
    },
  );

  // Right face (cR, rN -> rF)
  drawPoly3D(
    ctx,
    [
      [cR, rN, zBot],
      [cR, rF, zBot],
      [cR, rF, zTop],
      [cR, rN, zTop],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: colors.right,
      stroke: colors.stroke,
      lineWidth: colors.lineWidth ?? 1.0,
    },
  );

  // Top face (zTop)
  drawPoly3D(
    ctx,
    [
      [cL, rF, zTop],
      [cR, rF, zTop],
      [cR, rN, zTop],
      [cL, rN, zTop],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: colors.top,
      stroke: colors.stroke,
      lineWidth: colors.lineWidth ?? 1.15,
      glowColor: colors.glowColor,
      glowBlur: colors.glowBlur,
      specularEdge: [2, 3],
      specularColor: colors.stroke ?? 'rgba(255,255,255,0.55)',
    },
  );
}

/**
 * Renders a Voxel Neon-Trimmed Cyber Tree / Foliage Cluster on Starbase Bio-Terraces (`plaza` / `hazard`).
 * Inspired directly by the reference image: dark-emerald / teal stepped cubic canopy blocks with crisp
 * glowing mint-neon edges (`#34d399` / `#6ee7b7`) atop a recessed illuminated planter pedestal.
 */
function drawCyberPine3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  col: number,
  height: number,
  metrics: IsometricMetrics,
  offset: Point2D,
  isBoundary = false,
) {
  // 1. Recessed Dark Planter Base Pad with Neon-Mint Rim
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.54,
    0.5,
    0,
    3.5,
    metrics,
    offset,
    {
      top: '#1e293b',
      front: '#090d16',
      right: '#0f172a',
      stroke: isBoundary ? 'rgba(52, 211, 153, 0.45)' : 'rgba(52, 211, 153, 0.75)',
      lineWidth: 1.0,
      aoShadow: 'rgba(2, 6, 23, 0.5)',
    },
  );

  // 2. Dark Metallic Trunk Pillar
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.2,
    0.2,
    3.5,
    9.5,
    metrics,
    offset,
    {
      top: '#334155',
      front: '#0f172a',
      right: '#1e293b',
      stroke: '#475569',
      lineWidth: 0.9,
    },
  );

  // 3. Stepped Voxel Foliage Cubes with Glowing Neon-Mint Trim (matching reference image)
  const hScale = Math.max(0.82, height / 26);
  const strokeCol = isBoundary ? '#10b981' : '#6ee7b7';

  // Lower main canopy cube
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.56,
    0.52,
    8.5,
    8.5 + 10 * hScale,
    metrics,
    offset,
    {
      top: '#10b981',
      front: '#065f46',
      right: '#047857',
      stroke: strokeCol,
      lineWidth: 1.15,
    },
  );

  // Side accent sub-cube for architectural voxel silhouette
  const sideOffset = ((Math.abs(laneRow + col) % 2) === 0 ? 1 : -1) * 0.14;
  drawVoxelBox3D(
    ctx,
    col + sideOffset,
    laneRow - 0.06,
    0.34,
    0.34,
    11.5,
    11.5 + 9.5 * hScale,
    metrics,
    offset,
    {
      top: '#34d399',
      front: '#047857',
      right: '#059669',
      stroke: '#a7f3d0',
      lineWidth: 1.05,
    },
  );

  // Upper crown voxel block
  drawVoxelBox3D(
    ctx,
    col - sideOffset * 0.35,
    laneRow + 0.03,
    0.36,
    0.34,
    8.5 + 9.5 * hScale,
    8.5 + 17.5 * hScale,
    metrics,
    offset,
    {
      top: '#34d399',
      front: '#059669',
      right: '#10b981',
      stroke: '#a7f3d0',
      lineWidth: 1.15,
    },
  );
}

/**
 * Renders a 3D Tesla Megapack / Starbase Cryo-Transformer Unit (`block` barrier on `plaza` / `hazard`).
 * Replaces the old orange/cyan wireframe pyramid with an authentic industrial 3D enclosure featuring
 * cooling louver vents, warning stripes, and LED status telemetry bars.
 */
function drawBasaltCrystal3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  col: number,
  variant: number,
  metrics: IsometricMetrics,
  offset: Point2D,
) {
  const isAmber = variant % 2 !== 0;
  const accent = isAmber ? '#f59e0b' : '#38bdf8';

  // 1. Concrete / Steel Mounting Pad with Hazard Corner Trim
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.72,
    0.62,
    0,
    3.5,
    metrics,
    offset,
    {
      top: '#1e293b',
      front: '#090d16',
      right: '#0f172a',
      stroke: '#475569',
      aoShadow: 'rgba(2, 6, 23, 0.55)',
    },
  );

  // 2. Main Megapack Insulated Enclosure Cabinet
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.64,
    0.52,
    3.5,
    18.5,
    metrics,
    offset,
    {
      top: '#e2e8f0',
      front: '#1e293b',
      right: '#334155',
      stroke: '#94a3b8',
      lineWidth: 1.1,
    },
  );

  // 3. Rooftop HVAC Chiller Module
  drawVoxelBox3D(
    ctx,
    col - 0.08,
    laneRow,
    0.36,
    0.34,
    18.5,
    21.5,
    metrics,
    offset,
    {
      top: '#94a3b8',
      front: '#0f172a',
      right: '#1e293b',
      stroke: '#cbd5e1',
      lineWidth: 0.9,
    },
  );

  // 4. Front Louver Vent Grille & Glowing Telemetry Status Strip
  const rFront = laneRow - 0.265;
  for (const zBar of [7, 10, 13]) {
    const pL = projectWorld3D(col - 0.22, rFront, zBar, metrics, offset);
    const pR = projectWorld3D(col + 0.04, rFront, zBar, metrics, offset);
    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(pL.x, pL.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.stroke();
    ctx.restore();
  }

  // Glowing vertical LED charge/hazard indicator bar on front right
  const ledBot = projectWorld3D(col + 0.18, rFront, 6.5, metrics, offset);
  const ledTop = projectWorld3D(col + 0.18, rFront, 15.5, metrics, offset);
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 8;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(ledBot.x, ledBot.y);
  ctx.lineTo(ledTop.x, ledTop.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders a 3D Tesla Supercharger V4 Arch Pedestal (`gate` barrier on `plaza` / `hazard`).
 * Features a sleek white-and-obsidian open-center charging stall with a glowing crimson/cyan
 * LED light frame and holster cable dock.
 */
function drawStarbaseBeacon3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  col: number,
  height: number,
  metrics: IsometricMetrics,
  offset: Point2D,
  now: number,
) {
  const zTop = Math.max(22, height);
  const pulse = 0.72 + Math.sin(now * 0.01 + col) * 0.28;

  // 1. Heavy Dark-Steel Mounting Pad with Glowing Base Halo
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.66,
    0.54,
    0,
    4,
    metrics,
    offset,
    {
      top: '#334155',
      front: '#090d16',
      right: '#1e293b',
      stroke: '#64748b',
      aoShadow: 'rgba(2, 6, 23, 0.55)',
    },
  );

  // 2. Left & Right White Supercharger Vertical Pillars
  for (const side of [-0.17, 0.17]) {
    drawVoxelBox3D(
      ctx,
      col + side,
      laneRow,
      0.15,
      0.24,
      4,
      zTop - 3,
      metrics,
      offset,
      {
        top: '#f8fafc',
        front: '#cbd5e1',
        right: '#94a3b8',
        stroke: '#475569',
        lineWidth: 0.95,
      },
    );
  }

  // 3. Top Arch Cross-Header Canopy
  drawVoxelBox3D(
    ctx,
    col,
    laneRow,
    0.5,
    0.26,
    zTop - 3,
    zTop + 1.5,
    metrics,
    offset,
    {
      top: '#ffffff',
      front: '#e2e8f0',
      right: '#94a3b8',
      stroke: '#cbd5e1',
      lineWidth: 1.05,
    },
  );

  // 4. Recessed Glowing Crimson/Cyan Inner Arch Light Strip & Status Beacon
  const iBotL = projectWorld3D(col - 0.08, laneRow - 0.13, 5.5, metrics, offset);
  const iTopL = projectWorld3D(col - 0.08, laneRow - 0.13, zTop - 3.5, metrics, offset);
  const iTopR = projectWorld3D(col + 0.08, laneRow - 0.13, zTop - 3.5, metrics, offset);
  const iBotR = projectWorld3D(col + 0.08, laneRow - 0.13, 5.5, metrics, offset);

  ctx.save();
  ctx.strokeStyle = '#ff2a4b';
  ctx.shadowColor = '#ff2a4b';
  ctx.shadowBlur = 10 * pulse;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(iBotL.x, iBotL.y);
  ctx.lineTo(iTopL.x, iTopL.y);
  ctx.lineTo(iTopR.x, iTopR.y);
  ctx.lineTo(iBotR.x, iBotR.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders a SpaceX Autonomous Spaceport Drone Ship (ASDS) Barge or Cargo Container Pontoon
 * on Cryo-Plasma Canals (`canal`). Matches the reference image with 3D deck walls, corner
 * equipment modules, crates, and a perspectively projected SpaceX landing pad or cargo bay.
 */
function drawAsdsBarge3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  clampedStart: number,
  visibleWidth: number,
  speed: number,
  metrics: IsometricMetrics,
  offset: Point2D,
  now: number,
) {
  const cLeft = clampedStart - 0.5;
  const cRight = clampedStart - 0.5 + visibleWidth;
  const cMid = (cLeft + cRight) * 0.5;
  const rNear = laneRow - 0.38;
  const rFar = laneRow + 0.38;
  const bevel = Math.min(0.16, visibleWidth * 0.1);
  const wakeBias = Math.sign(speed) * 0.04;

  // 1. Subtle Cyan/White Thruster Wash Foam at Bow & Stern
  const ripplePulse = (Math.sin(now * 0.012 + clampedStart) + 1) * 0.5;
  for (const endCol of [cLeft - 0.06 - wakeBias, cRight + 0.06 - wakeBias]) {
    drawPoly3D(
      ctx,
      [
        [endCol - 0.08, laneRow - 0.22, 1],
        [endCol + 0.08, laneRow - 0.22, 1],
        [endCol + 0.08, laneRow + 0.22, 1],
        [endCol - 0.08, laneRow + 0.22, 1],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: `rgba(186, 230, 253, ${0.28 + ripplePulse * 0.25})`,
      },
    );
  }

  // 2. Heavy 3D Steel Marine Hull (Front & Right Extruded Walls)
  const hullBotZ = 1;
  const hullTopZ = 8.5;
  const deckFL: Vertex3D = [cLeft + bevel, rNear, hullTopZ];
  const deckFR: Vertex3D = [cRight - bevel, rNear, hullTopZ];
  const deckMidR: Vertex3D = [cRight, laneRow, hullTopZ];
  const deckBR: Vertex3D = [cRight - bevel, rFar, hullTopZ];
  const deckBL: Vertex3D = [cLeft + bevel, rFar, hullTopZ];
  const deckMidL: Vertex3D = [cLeft, laneRow, hullTopZ];

  // Front steel hull wall
  drawPoly3D(
    ctx,
    [
      [cLeft, laneRow, hullBotZ],
      [cLeft + bevel, rNear, hullBotZ],
      [cRight - bevel, rNear, hullBotZ],
      [cRight, laneRow, hullBotZ],
      deckMidR,
      deckFR,
      deckFL,
      deckMidL,
    ],
    {
      metrics,
      cameraOffset: offset,
      gradient: {
        from: [cLeft, rNear, hullBotZ],
        to: [cRight, rNear, hullTopZ],
        stops: [
          [0, '#090d16'],
          [0.5, '#1e293b'],
          [1, '#334155'],
        ],
      },
      stroke: '#475569',
      aoShadow: 'rgba(2, 6, 23, 0.6)',
    },
  );

  // Top Marine Deck Surface
  drawPoly3D(ctx, [deckMidL, deckFL, deckFR, deckMidR, deckBR, deckBL], {
    metrics,
    cameraOffset: offset,
    gradient: {
      from: deckFL,
      to: deckBR,
      stops: [
        [0, '#1e293b'],
        [0.5, '#0f172a'],
        [1, '#1e293b'],
      ],
    },
    stroke: '#38bdf8',
    lineWidth: 1.2,
    specularEdge: [1, 2],
    specularColor: 'rgba(56, 189, 248, 0.7)',
  });

  // 3. Yellow Hazard Perimeter Marking + 3D Deck Superstructures + Perspective SpaceX Target
  if (visibleWidth >= 0.9) {
    const insetC = Math.min(0.24, visibleWidth * 0.16);
    drawPoly3D(
      ctx,
      [
        [cLeft + insetC, rNear + 0.07, hullTopZ + 0.4],
        [cRight - insetC, rNear + 0.07, hullTopZ + 0.4],
        [cRight - insetC, rFar - 0.07, hullTopZ + 0.4],
        [cLeft + insetC, rFar - 0.07, hullTopZ + 0.4],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: 'rgba(15, 23, 42, 0.85)',
        stroke: '#eab308',
        lineWidth: 1.4,
      },
    );

    // 3D Station-Keeping Generator Modules & Amber Cargo Crates at Bow & Stern
    if (visibleWidth >= 1.5) {
      drawVoxelBox3D(
        ctx,
        cLeft + 0.28,
        laneRow,
        0.26,
        0.44,
        hullTopZ,
        hullTopZ + 5.5,
        metrics,
        offset,
        {
          top: '#e2e8f0',
          front: '#475569',
          right: '#64748b',
          stroke: '#94a3b8',
          lineWidth: 0.9,
        },
      );
      drawVoxelBox3D(
        ctx,
        cRight - 0.28,
        laneRow + 0.05,
        0.24,
        0.36,
        hullTopZ,
        hullTopZ + 5.0,
        metrics,
        offset,
        {
          top: '#cbd5e1',
          front: '#334155',
          right: '#475569',
          stroke: '#94a3b8',
          lineWidth: 0.9,
        },
      );
      // Small amber supply crate next to stern module (like reference image)
      drawVoxelBox3D(
        ctx,
        cRight - 0.46,
        laneRow - 0.14,
        0.16,
        0.18,
        hullTopZ,
        hullTopZ + 3.2,
        metrics,
        offset,
        {
          top: '#f59e0b',
          front: '#92400e',
          right: '#b45309',
          stroke: '#fde68a',
          lineWidth: 0.8,
        },
      );
    }

    // 3D Projected Octagonal Landing Target Ring + Stylized SpaceX 'X' on Deck Plane
    const ringZ = hullTopZ + 0.7;
    const rx = Math.min(0.32, visibleWidth * 0.2);
    const ry = 0.22;
    const ringPts: Vertex3D[] = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      ringPts.push([
        cMid + Math.cos(ang) * rx,
        laneRow + Math.sin(ang) * ry,
        ringZ,
      ]);
    }
    drawPoly3D(ctx, ringPts, {
      metrics,
      cameraOffset: offset,
      fill: 'rgba(15, 23, 42, 0.9)',
      stroke: '#facc15',
      lineWidth: 1.35,
    });

    // Projected 3D X-mark strokes on deck
    const x1A = projectWorld3D(cMid - rx * 0.5, laneRow - ry * 0.5, ringZ + 0.2, metrics, offset);
    const x1B = projectWorld3D(cMid + rx * 0.5, laneRow + ry * 0.5, ringZ + 0.2, metrics, offset);
    const x2A = projectWorld3D(cMid - rx * 0.5, laneRow + ry * 0.5, ringZ + 0.2, metrics, offset);
    const x2B = projectWorld3D(cMid + rx * 0.55, laneRow - ry * 0.55, ringZ + 0.2, metrics, offset);
    ctx.save();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(x1A.x, x1A.y);
    ctx.lineTo(x1B.x, x1B.y);
    ctx.moveTo(x2A.x, x2A.y);
    ctx.lineTo(x2B.x, x2B.y);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Renders a Static 3D SpaceX Octagonal Recovery Pontoon Pad (`lilypad` mode on `canal`).
 * Replaces the old flat yellow X with a raised bevelled steel landing platform with corner
 * thruster bumpers, yellow hazard striping, and a 3D projected deck emblem.
 */
function drawCyberDronePad3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  startCol: number,
  widthCols: number,
  metrics: IsometricMetrics,
  offset: Point2D,
) {
  const cMid = startCol + widthCols * 0.5 - 0.5;
  const zTop = 7.0;

  // 1. Submerged Cyan Glow Halo around Pontoon
  drawPoly3D(
    ctx,
    [
      [cMid - 0.5, laneRow - 0.42, 1],
      [cMid + 0.5, laneRow - 0.42, 1],
      [cMid + 0.5, laneRow + 0.42, 1],
      [cMid - 0.5, laneRow + 0.42, 1],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: 'rgba(34, 211, 238, 0.22)',
      stroke: 'rgba(56, 189, 248, 0.5)',
      lineWidth: 1,
    },
  );

  // 2. Heavy 3D Steel Platform Base
  drawVoxelBox3D(
    ctx,
    cMid,
    laneRow,
    0.88,
    0.72,
    1,
    zTop,
    metrics,
    offset,
    {
      top: '#1e293b',
      front: '#090d16',
      right: '#0f172a',
      stroke: '#38bdf8',
      lineWidth: 1.25,
      aoShadow: 'rgba(2, 6, 23, 0.55)',
    },
  );

  // 3. Corner Bumper Bollards on Left & Right Deck Edges
  for (const side of [-0.34, 0.34]) {
    drawVoxelBox3D(
      ctx,
      cMid + side,
      laneRow,
      0.12,
      0.32,
      zTop,
      zTop + 3.2,
      metrics,
      offset,
      {
        top: '#cbd5e1',
        front: '#334155',
        right: '#475569',
        stroke: '#94a3b8',
        lineWidth: 0.85,
      },
    );
  }

  // 4. Recessed Yellow Hazard Target Frame & 3D Projected SpaceX 'X'
  drawPoly3D(
    ctx,
    [
      [cMid - 0.24, laneRow - 0.24, zTop + 0.3],
      [cMid + 0.24, laneRow - 0.24, zTop + 0.3],
      [cMid + 0.24, laneRow + 0.24, zTop + 0.3],
      [cMid - 0.24, laneRow + 0.24, zTop + 0.3],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#0f172a',
      stroke: '#facc15',
      lineWidth: 1.4,
    },
  );

  const p1 = projectWorld3D(cMid - 0.13, laneRow - 0.13, zTop + 0.5, metrics, offset);
  const p2 = projectWorld3D(cMid + 0.13, laneRow + 0.13, zTop + 0.5, metrics, offset);
  const p3 = projectWorld3D(cMid - 0.13, laneRow + 0.13, zTop + 0.5, metrics, offset);
  const p4 = projectWorld3D(cMid + 0.15, laneRow - 0.15, zTop + 0.5, metrics, offset);
  ctx.save();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.moveTo(p3.x, p3.y);
  ctx.lineTo(p4.x, p4.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Shades or tints a hex color by `amount` (-1..1).
 */
function shadeHexColor(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + Math.round(255 * amount)));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + Math.round(255 * amount)));
  const b = Math.min(255, Math.max(0, (num & 0xff) + Math.round(255 * amount)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Renders a Closed, Solid Low-Poly 3D NPC Tesla Vehicle (Model S Plaid, Model 3, Cybercab,
 * Falcon Wing Model X, or Starbase Security Interceptor) with all visible faces shaded
 * (front/rear end cap, lower body side, sloped hood, windshield, side windows, roof, rear deck,
 * and 3D alloy wheels).
 */
function drawNpcCar3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  clampedStart: number,
  visibleWidth: number,
  speed: number,
  obs: LaneObstacle,
  metrics: IsometricMetrics,
  offset: Point2D,
) {
  const dir = speed >= 0 ? 1 : -1;
  const cCenter = clampedStart - 0.5 + visibleWidth * 0.5;
  const halfLen = Math.min(0.54, visibleWidth * 0.5);
  const cRear = cCenter - dir * halfLen;
  const cFront = cCenter + dir * halfLen;
  const cHoodBase = cCenter + dir * (halfLen * 0.36);
  const cRoofFront = cCenter + dir * (halfLen * 0.1);
  const cRoofRear = cCenter - dir * (halfLen * 0.42);
  const cDeckRear = cCenter - dir * (halfLen * 0.78);

  const rNear = laneRow - 0.29;
  const rFar = laneRow + 0.29;
  const rGlassNear = laneRow - 0.23;
  const rGlassFar = laneRow + 0.23;

  const baseZ = (obs.elevation ?? 0) + 2;
  const beltZ = baseZ + 6.5;
  const roofZ = baseZ + 12.8;
  const primaryColor = obs.color || '#e11d48';
  const sideDark = shadeHexColor(primaryColor, -0.22);
  const topBright = shadeHexColor(primaryColor, 0.16);

  // 1. Volumetric Ground Headlight Cones on Wet Asphalt
  const beamEndCol = cFront + dir * 0.9;
  drawPoly3D(
    ctx,
    [
      [cFront, rNear + 0.05, 1],
      [beamEndCol, rNear - 0.12, 1],
      [beamEndCol, rFar + 0.12, 1],
      [cFront, rFar - 0.05, 1],
    ],
    {
      metrics,
      cameraOffset: offset,
      gradient: {
        from: [cFront, laneRow, 1],
        to: [beamEndCol, laneRow, 1],
        stops: [
          [0, 'rgba(224, 242, 254, 0.35)'],
          [0.5, 'rgba(56, 189, 248, 0.12)'],
          [1, 'rgba(56, 189, 248, 0)'],
        ],
      },
    },
  );

  // 2. Ground Contact Shadow under Chassis
  drawPoly3D(
    ctx,
    [
      [cRear, rNear - 0.02, 0.8],
      [cFront, rNear - 0.02, 0.8],
      [cFront, rFar + 0.02, 0.8],
      [cRear, rFar + 0.02, 0.8],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: 'rgba(2, 6, 23, 0.62)',
    },
  );

  // 3. Lower Body Side Panel (facing camera at rNear)
  drawPoly3D(
    ctx,
    [
      [cRear, rNear, baseZ],
      [cFront, rNear, baseZ],
      [cFront, rNear, beltZ - 0.8],
      [cHoodBase, rNear, beltZ],
      [cRear, rNear, beltZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: sideDark,
      stroke: 'rgba(15, 23, 42, 0.65)',
      lineWidth: 1.0,
    },
  );

  // 4. Right-Side Vertical End Facet (Front grille when dir > 0, Rear tail panel when dir < 0)
  const cRightEnd = dir > 0 ? cFront : cRear;
  const rightTopZ = dir > 0 ? beltZ - 0.8 : beltZ;
  drawPoly3D(
    ctx,
    [
      [cRightEnd, rNear, baseZ],
      [cRightEnd, rFar, baseZ],
      [cRightEnd, rFar, rightTopZ],
      [cRightEnd, rNear, rightTopZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: shadeHexColor(primaryColor, -0.32),
      stroke: '#1e293b',
    },
  );

  // 5. Tapered Aerodynamic Front Hood & Rear Trunk Deck
  drawPoly3D(
    ctx,
    [
      [cHoodBase, rNear, beltZ],
      [cFront, rNear, beltZ - 0.8],
      [cFront, rFar, beltZ - 0.8],
      [cHoodBase, rFar, beltZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: topBright,
      stroke: 'rgba(255, 255, 255, 0.35)',
      specularEdge: [0, 1],
    },
  );

  drawPoly3D(
    ctx,
    [
      [cRear, rNear, beltZ],
      [cDeckRear, rNear, beltZ + 0.6],
      [cDeckRear, rFar, beltZ + 0.6],
      [cRear, rFar, beltZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: primaryColor,
      stroke: 'rgba(255, 255, 255, 0.25)',
    },
  );

  // 6. Closed 3D Cabin Greenhouse (Side Window + Front Windshield + Rear Fastback + Roof)
  // Near-side smoked glass window wall
  drawPoly3D(
    ctx,
    [
      [cDeckRear, rNear, beltZ + 0.6],
      [cHoodBase, rNear, beltZ],
      [cRoofFront, rGlassNear, roofZ],
      [cRoofRear, rGlassNear, roofZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#0f172a',
      stroke: '#475569',
      lineWidth: 1.0,
    },
  );

  // B-pillar divider on side window
  const bPillarBot = projectWorld3D(cCenter, rNear, beltZ + 0.3, metrics, offset);
  const bPillarTop = projectWorld3D(cCenter, rGlassNear, roofZ, metrics, offset);
  ctx.save();
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(bPillarBot.x, bPillarBot.y);
  ctx.lineTo(bPillarTop.x, bPillarTop.y);
  ctx.stroke();
  ctx.restore();

  // Sloped front windshield
  drawPoly3D(
    ctx,
    [
      [cRoofFront, rGlassNear, roofZ],
      [cHoodBase, rNear, beltZ],
      [cHoodBase, rFar, beltZ],
      [cRoofFront, rGlassFar, roofZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      gradient: {
        from: [cRoofFront, rGlassNear, roofZ],
        to: [cHoodBase, rFar, beltZ],
        stops: [
          [0, '#090d16'],
          [0.6, '#1e293b'],
          [1, '#38bdf8'],
        ],
      },
      stroke: '#7dd3fc',
      lineWidth: 0.95,
    },
  );

  // Angled rear fastback window
  drawPoly3D(
    ctx,
    [
      [cDeckRear, rNear, beltZ + 0.6],
      [cRoofRear, rGlassNear, roofZ],
      [cRoofRear, rGlassFar, roofZ],
      [cDeckRear, rFar, beltZ + 0.6],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#0f172a',
      stroke: '#475569',
      lineWidth: 0.95,
    },
  );

  // Cabin roof panel
  drawPoly3D(
    ctx,
    [
      [cRoofRear, rGlassNear, roofZ],
      [cRoofFront, rGlassNear, roofZ],
      [cRoofFront, rGlassFar, roofZ],
      [cRoofRear, rGlassFar, roofZ],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: topBright,
      stroke: 'rgba(255, 255, 255, 0.5)',
      specularEdge: [0, 1],
    },
  );

  // Optional open gullwing / Falcon-Wing doors on pod / white SUV variants (like reference image)
  if (obs.kind === 'pod') {
    drawPoly3D(
      ctx,
      [
        [cRoofRear, rGlassNear, roofZ],
        [cRoofFront, rGlassNear, roofZ],
        [cRoofFront, rNear - 0.14, roofZ + 4.5],
        [cRoofRear, rNear - 0.14, roofZ + 4.5],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: topBright,
        stroke: '#ffffff',
      },
    );
  } else if (obs.variant === 'police_car') {
    // Starbase Security Patrol Lightbar
    drawVoxelBox3D(
      ctx,
      cCenter,
      laneRow,
      0.16,
      0.34,
      roofZ,
      roofZ + 2.2,
      metrics,
      offset,
      {
        top: '#38bdf8',
        front: '#ff2a4b',
        right: '#ffffff',
        stroke: '#ffffff',
        glowColor: '#38bdf8',
        glowBlur: 8,
      },
    );
  }

  // 7. Near-side 3D Alloy Wheels in Recessed Arches
  const wRearCol = cCenter - dir * (halfLen * 0.56);
  const wFrontCol = cCenter + dir * (halfLen * 0.56);
  drawWheel3D(ctx, wRearCol, rNear, baseZ + 0.8, 3.8, metrics, offset, {
    accentColor: primaryColor,
  });
  drawWheel3D(ctx, wFrontCol, rNear, baseZ + 0.8, 3.8, metrics, offset, {
    accentColor: '#cbd5e1',
  });

  // 8. Crisp Front LED Headlight Bar & Crimson Rear LED Tail-Strip
  drawPoly3D(
    ctx,
    [
      [cFront, rNear + 0.03, beltZ - 2.2],
      [cFront, rFar - 0.03, beltZ - 2.2],
      [cFront, rFar - 0.03, beltZ - 0.8],
      [cFront, rNear + 0.03, beltZ - 0.8],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#ffffff',
      stroke: 'rgba(125, 211, 252, 0.8)',
      lineWidth: 1.1,
    },
  );

  drawPoly3D(
    ctx,
    [
      [cRear, rNear + 0.03, beltZ - 2.0],
      [cRear, rFar - 0.03, beltZ - 2.0],
      [cRear, rFar - 0.03, beltZ - 0.5],
      [cRear, rNear + 0.03, beltZ - 0.5],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#ff2a4b',
      stroke: 'rgba(251, 113, 133, 0.75)',
      lineWidth: 1.0,
    },
  );
}

/**
 * Renders a Full 3D Autonomous Tesla Semi Heavy Hauler (White, Crimson Red, or Deep Blue cab +
 * long boxed cargo trailer with closed end caps, rooftop aerodynamic fairing, wraparound visor,
 * and multi-axle wheel sets - matching the reference highway).
 */
function drawTeslaSemi3D(
  ctx: CanvasRenderingContext2D,
  laneRow: number,
  clampedStart: number,
  visibleWidth: number,
  speed: number,
  obs: LaneObstacle,
  metrics: IsometricMetrics,
  offset: Point2D,
) {
  const dir = speed >= 0 ? 1 : -1;
  const cLeft = clampedStart - 0.5;
  const cRight = clampedStart - 0.5 + visibleWidth;
  const rNear = laneRow - 0.34;
  const rFar = laneRow + 0.34;
  const isRedSemi = obs.color === '#dc2626';
  const isBlue = obs.variant === 'blue_truck';

  const cabLen = Math.min(0.56, visibleWidth * 0.32);
  const cCabFront = dir > 0 ? cRight : cLeft;
  const cCabBack = dir > 0 ? cRight - cabLen : cLeft + cabLen;
  const cTrailerFront = dir > 0 ? cCabBack - 0.04 : cCabBack + 0.04;
  const cTrailerRear = dir > 0 ? cLeft : cRight;

  const tMin = Math.min(cTrailerFront, cTrailerRear);
  const tMax = Math.max(cTrailerFront, cTrailerRear);

  // 1. Forward Headlight Volumetric Cone
  const beamTip = cCabFront + dir * 1.05;
  drawPoly3D(
    ctx,
    [
      [cCabFront, rNear, 1],
      [beamTip, rNear - 0.15, 1],
      [beamTip, rFar + 0.15, 1],
      [cCabFront, rFar, 1],
    ],
    {
      metrics,
      cameraOffset: offset,
      gradient: {
        from: [cCabFront, laneRow, 1],
        to: [beamTip, laneRow, 1],
        stops: [
          [0, 'rgba(240, 249, 255, 0.38)'],
          [1, 'rgba(56, 189, 248, 0)'],
        ],
      },
    },
  );

  // 2. Closed 3D Cargo Trailer Box (z = 4..23)
  if (tMax - tMin > 0.2) {
    const trailerTop = isRedSemi ? '#1e293b' : isBlue ? '#93c5fd' : '#f8fafc';
    const trailerFront = isRedSemi ? '#0f172a' : isBlue ? '#1d4ed8' : '#cbd5e1';
    const trailerRight = isRedSemi ? '#111827' : isBlue ? '#1e3a8a' : '#94a3b8';

    drawVoxelBox3D(
      ctx,
      (tMin + tMax) * 0.5,
      laneRow,
      tMax - tMin,
      rFar - rNear,
      4,
      23,
      metrics,
      offset,
      {
        top: trailerTop,
        front: trailerFront,
        right: trailerRight,
        stroke: isRedSemi ? '#334155' : '#e2e8f0',
        lineWidth: 1.05,
        aoShadow: 'rgba(2, 6, 23, 0.6)',
      },
    );

    // Dark undercarriage skirt & crimson/amber side running strip
    drawPoly3D(
      ctx,
      [
        [tMin, rNear, 3.8],
        [tMax, rNear, 3.8],
        [tMax, rNear, 5.2],
        [tMin, rNear, 5.2],
      ],
      {
        metrics,
        cameraOffset: offset,
        fill: isRedSemi ? '#ef4444' : '#38bdf8',
      },
    );
  }

  // 3. Closed 3D Aerodynamic Tractor Cab (with high-roof sleeper fairing matching reference image)
  const cabMin = Math.min(cCabFront, cCabBack);
  const cabMax = Math.max(cCabFront, cCabBack);
  const cMidCab = (cCabFront + cCabBack) * 0.5;
  const cabTopColor = isRedSemi ? '#ef4444' : isBlue ? '#60a5fa' : '#ffffff';
  const cabFrontColor = isRedSemi ? '#b91c1c' : isBlue ? '#2563eb' : '#e2e8f0';
  const cabRightColor = isRedSemi ? '#991b1b' : isBlue ? '#1d4ed8' : '#94a3b8';

  // Lower cab chassis block
  drawVoxelBox3D(
    ctx,
    cMidCab,
    laneRow,
    cabMax - cabMin,
    0.64,
    3,
    12,
    metrics,
    offset,
    {
      top: cabTopColor,
      front: cabFrontColor,
      right: cabRightColor,
      stroke: isRedSemi ? '#f87171' : '#cbd5e1',
      lineWidth: 1.0,
    },
  );

  // Upper sleeper roof fairing block (aligned toward rear of cab)
  const rearCabCenter = cCabBack + dir * (cabLen * 0.28);
  drawVoxelBox3D(
    ctx,
    rearCabCenter,
    laneRow,
    cabLen * 0.56,
    0.6,
    12,
    21.5,
    metrics,
    offset,
    {
      top: cabTopColor,
      front: cabFrontColor,
      right: cabRightColor,
      stroke: isRedSemi ? '#f87171' : '#e2e8f0',
      lineWidth: 1.0,
    },
  );

  // Sloped wraparound dark windshield visor on leading face of cab
  const visorFront = cCabFront - dir * (cabLen * 0.06);
  const visorTop = cCabBack + dir * (cabLen * 0.52);
  drawPoly3D(
    ctx,
    [
      [visorTop, rNear + 0.03, 19.5],
      [visorFront, rNear + 0.03, 11.5],
      [visorFront, rFar - 0.03, 11.5],
      [visorTop, rFar - 0.03, 19.5],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#090d16',
      stroke: '#38bdf8',
      lineWidth: 1.0,
    },
  );

  // Near-side cab window
  drawPoly3D(
    ctx,
    [
      [rearCabCenter - dir * 0.05, rNear + 0.01, 12.2],
      [visorFront - dir * 0.04, rNear + 0.01, 12.0],
      [visorTop, rNear + 0.02, 18.8],
      [rearCabCenter - dir * 0.05, rNear + 0.02, 18.8],
    ],
    {
      metrics,
      cameraOffset: offset,
      fill: '#090d16',
      stroke: '#475569',
    },
  );

  // 4. Multi-Axle 3D Wheels (Tandem trailer axles + tractor drive & steer axles)
  drawWheel3D(ctx, tMin + 0.2, rNear, 3.2, 4.0, metrics, offset);
  drawWheel3D(ctx, tMin + 0.44, rNear, 3.2, 4.0, metrics, offset);
  drawWheel3D(ctx, cCabBack + dir * 0.14, rNear, 3.2, 4.0, metrics, offset);
  drawWheel3D(ctx, cCabFront - dir * 0.14, rNear, 3.2, 4.0, metrics, offset, {
    accentColor: '#38bdf8',
  });
}

/**
 * Draws the player's SpaceX Flying White Tesla Roadster (with 3 Vertical Cold-Gas Thruster
 * Plumes & Volumetric Ground-Effect Smoke Cushion) or selected Fleet Vehicle (Cybertruck,
 * Starship, Optimus) as a multi-faceted 3D miniature with dynamic lighting.
 */
export function drawPlayerFleetVehicle(
  ctx: CanvasRenderingContext2D,
  eng: RoadsterEngineState,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  now: number,
) {
  const vehicle = eng.vehicleId || 'roadster';
  const yawAngle = eng.renderFacingAngle ?? eng.facingAngle;
  const bumpMag =
    (eng.bumpTimer ?? 0) > 0
      ? Math.sin(((eng.bumpTimer ?? 0) / 0.12) * Math.PI) * 0.14
      : 0;
  const visualRow = eng.renderRow + bumpMag * (eng.bumpDirRow ?? 0);
  const visualCol = eng.renderCol + bumpMag * (eng.bumpDirCol ?? 0);

  const crashT =
    eng.crashTimer !== undefined ? Math.min(1, eng.crashTimer / 0.4) : 0;
  const isWaterCrash = eng.crashType === 'water' && crashT > 0;
  const isImpactCrash =
    (eng.crashType === 'impact' || eng.crashType === 'horizon') && crashT > 0;

  const baseHoverZ =
    vehicle === 'optimus'
      ? 3.5 + Math.abs(Math.sin(now * 0.008)) * 2.5
      : 9.5 + Math.sin(now * 0.01) * 2.2;
  const hopZ =
    (eng.hopProgress < 1
      ? calculateHopZ(eng.hopProgress, DEFAULT_HOP_ELEVATION)
      : 0) + (eng.snapZCarry ?? 0);
  const bargeDip =
    eng.bargeBounceTimer > 0
      ? -Math.sin((eng.bargeBounceTimer / 0.22) * Math.PI) * 4.0
      : 0;
  const crashSinkZ = isWaterCrash ? -crashT * 14 : isImpactCrash ? -crashT * 5 : 0;
  const totalZ = Math.max(-4, baseHoverZ + hopZ + bargeDip + crashSinkZ);

  const metrics: IsometricMetrics = { tileWidth: tileW, tileHeight: tileH };
  const groundPos = projectGridTile(
    visualRow,
    visualCol,
    tileW,
    tileH,
    offset,
    0,
  );
  const carPos = projectGridTile(
    visualRow,
    visualCol,
    tileW,
    tileH,
    offset,
    totalZ,
  );

  ctx.save();
  if (isWaterCrash) {
    ctx.globalAlpha = Math.max(0.18, 1 - crashT * 0.72);
  }

  // 1. Crisp ground drop shadow ellipse on terrain directly beneath vehicle (stays grounded during hop)
  const groundShadowScale = Math.max(0.48, 1 - (hopZ / DEFAULT_HOP_ELEVATION) * 0.38);
  const groundShadowAlpha = Math.max(0.24, 0.50 - (hopZ / DEFAULT_HOP_ELEVATION) * 0.22);
  ctx.fillStyle = `rgba(3, 7, 18, ${groundShadowAlpha})`;
  ctx.beginPath();
  ctx.ellipse(
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.38 * groundShadowScale,
    tileH * 0.32 * groundShadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Expanding canal splash rings during water crash beat
  if (isWaterCrash) {
    for (let ri = 0; ri < 2; ri++) {
      const ringProgress = Math.min(1, crashT + ri * 0.18);
      ctx.strokeStyle = `rgba(125, 211, 252, ${Math.max(0, (1 - ringProgress) * 0.9)})`;
      ctx.lineWidth = 2.2 - ri * 0.6;
      ctx.beginPath();
      ctx.ellipse(
        groundPos.isoX,
        groundPos.isoY,
        tileW * (0.24 + ringProgress * 0.55),
        tileH * (0.22 + ringProgress * 0.48),
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
  }

  // Volumetric Ground-Effect Vapor/Smoke Cushion & Spotlight Reflection Pool on Tile
  const shadowScale = Math.max(0.58, 1 - hopZ / (DEFAULT_HOP_ELEVATION * 2.2));
  const pulse = 0.88 + Math.sin(now * 0.014) * 0.12;

  // Ambient cyan/crimson ground spotlight pool beneath vehicle
  const poolGrad = ctx.createRadialGradient(
    groundPos.isoX,
    groundPos.isoY,
    2,
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.48,
  );
  poolGrad.addColorStop(
    0,
    vehicle === 'starship'
      ? 'rgba(192, 132, 252, 0.62)'
      : 'rgba(248, 250, 252, 0.58)',
  );
  poolGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.38)');
  poolGrad.addColorStop(0.78, 'rgba(255, 42, 75, 0.14)');
  poolGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = poolGrad;
  ctx.beginPath();
  ctx.ellipse(
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.44 * shadowScale * pulse,
    tileH * 0.42 * shadowScale * pulse,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Hop Thruster Burst Shockwave Ring on ground
  if (eng.thrustBurstTimer > 0) {
    const burstProgress = 1 - Math.min(1, eng.thrustBurstTimer / 0.18);
    ctx.strokeStyle = `rgba(125, 211, 252, ${(1 - burstProgress) * 0.85})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(
      groundPos.isoX,
      groundPos.isoY,
      tileW * (0.26 + burstProgress * 0.38),
      tileH * (0.24 + burstProgress * 0.36),
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }

  // 2. SpaceX 3-Plume Vertical Cold-Gas Hover System & Ground Vapor Clouds (rotated cleanly with heading)
  if (vehicle !== 'optimus' && !isWaterCrash) {
    const localThrusterMounts: ReadonlyArray<readonly [number, number, number]> = [
      [-0.18, 0.04, 0.92], // Left vertical thruster (localRight, localForward, scale)
      [0.0, -0.17, 1.08], // Center-rear main COPV vertical thruster
      [0.18, 0.04, 0.92], // Right vertical thruster
    ];
    const cosYaw = Math.cos(yawAngle);
    const sinYaw = Math.sin(yawAngle);
    const thrusterMounts = localThrusterMounts.map(([lr, lf, scale]) => [
      lr * cosYaw + lf * sinYaw,
      -lr * sinYaw + lf * cosYaw,
      scale,
    ] as const);

    // 2A. Billowing Ground-Effect Vapor/Smoke Cushions directly beneath the 3 vertical thrusters
    for (let ti = 0; ti < thrusterMounts.length; ti++) {
      const [dCol, dRow, scale] = thrusterMounts[ti];
      const gThruster = projectWorld3D(
        visualCol + dCol,
        visualRow + dRow,
        1.5,
        metrics,
        offset,
      );

      // Soft radial mist pad
      const mistGrad = ctx.createRadialGradient(
        gThruster.x,
        gThruster.y,
        1,
        gThruster.x,
        gThruster.y,
        tileW * 0.22 * scale,
      );
      mistGrad.addColorStop(0, '#f8fafc');
      mistGrad.addColorStop(0.45, 'rgba(186, 230, 253, 0.78)');
      mistGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = mistGrad;
      ctx.beginPath();
      ctx.ellipse(
        gThruster.x,
        gThruster.y,
        tileW * 0.2 * scale * pulse,
        tileH * 0.16 * scale * pulse,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Clustered volumetric 3D vapor/smoke puffs around each thruster impact zone
      for (let pi = 0; pi < 4; pi++) {
        const angle = (pi * Math.PI) / 2 + now * 0.004 + ti;
        const puffDist = (4.2 + (pi % 2) * 2.4) * scale;
        const px = gThruster.x + Math.cos(angle) * puffDist;
        const py = gThruster.y + Math.sin(angle) * (puffDist * 0.62);
        const pr = (3.4 + Math.sin(now * 0.015 + pi + ti) * 0.9) * scale;

        ctx.fillStyle = pi % 2 === 0 ? '#cbd5e1' : '#e0f2fe';
        ctx.beginPath();
        ctx.arc(px, py + 1.1, pr, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(px, py, pr * 0.88, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2B. 3 Distinct Vertical Cold-Gas Thruster Plumes shooting straight down from chassis to ground
    for (let ti = 0; ti < thrusterMounts.length; ti++) {
      const [dCol, dRow, scale] = thrusterMounts[ti];
      const topNozzle = projectWorld3D(
        visualCol + dCol,
        visualRow + dRow,
        Math.max(4, totalZ - 1.5),
        metrics,
        offset,
      );
      const botImpact = projectWorld3D(
        visualCol + dCol,
        visualRow + dRow,
        1.8,
        metrics,
        offset,
      );

      const beamHalfW = (3.6 + (eng.hopProgress < 1 ? 1.2 : 0)) * scale;
      const plumeGrad = ctx.createLinearGradient(
        topNozzle.x,
        topNozzle.y,
        botImpact.x,
        botImpact.y,
      );
      plumeGrad.addColorStop(0, '#ffffff');
      plumeGrad.addColorStop(
        0.38,
        vehicle === 'starship' ? '#c084fc' : '#38bdf8',
      );
      plumeGrad.addColorStop(0.82, 'rgba(56, 189, 248, 0.85)');
      plumeGrad.addColorStop(1, 'rgba(248, 250, 252, 0.15)');

      ctx.fillStyle = plumeGrad;
      ctx.beginPath();
      ctx.moveTo(topNozzle.x - beamHalfW, topNozzle.y);
      ctx.lineTo(topNozzle.x + beamHalfW, topNozzle.y);
      ctx.lineTo(botImpact.x + beamHalfW * 0.42, botImpact.y);
      ctx.lineTo(botImpact.x - beamHalfW * 0.42, botImpact.y);
      ctx.closePath();
      ctx.fill();

      // Intense white supersonic core inside each vertical cold-gas plume
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(topNozzle.x - beamHalfW * 0.45, topNozzle.y);
      ctx.lineTo(topNozzle.x + beamHalfW * 0.45, topNozzle.y);
      ctx.lineTo(botImpact.x, botImpact.y - 1.5);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Crisp dark contact shadow underneath Optimus boots
    ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
    ctx.beginPath();
    ctx.ellipse(
      groundPos.isoX,
      groundPos.isoY,
      tileW * 0.22 * shadowScale,
      tileH * 0.22 * shadowScale,
      0.2,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // 3. Translate to Elevated 3D Vehicle Origin & Orient Along Exact Orthographic Heading
  ctx.translate(carPos.isoX, carPos.isoY);

  const screenHeadingAngle = computeOrthographicHeadingAngle(yawAngle, tileW, tileH);
  const hopPitch =
    eng.hopProgress < 1
      ? Math.cos(eng.hopProgress * Math.PI) * -0.09
      : 0;
  const lateralDir = Math.sign(eng.hopToCol - eng.hopFromCol);
  const lateralRoll =
    eng.hopProgress < 1 && lateralDir !== 0
      ? Math.sin(eng.hopProgress * Math.PI) * lateralDir * 0.11
      : 0;
  const crashSpin = isImpactCrash ? Math.sin(crashT * Math.PI * 2.5) * 0.14 : 0;
  ctx.rotate(screenHeadingAngle + hopPitch + lateralRoll + crashSpin);

  const baseScale = Math.max(0.78, Math.min(1.18, tileW / 68));
  const { scaleX, scaleY } = computeCrossyScale(
    eng.hopProgress,
    eng.isPreparingHop,
    eng.landingBounceTimer,
  );
  const crashScaleForward = isImpactCrash
    ? 1 - crashT * 0.42
    : isWaterCrash
      ? 1 - crashT * 0.48
      : 1;
  const crashScaleLateral = isImpactCrash
    ? 1 + crashT * 0.46
    : isWaterCrash
      ? 1 - crashT * 0.48
      : 1;
  // +X is vehicle forward nose, +Y is lateral width: scaleY stretches forward, scaleX widens laterally
  ctx.scale(
    baseScale * scaleY * crashScaleForward,
    baseScale * scaleX * crashScaleLateral,
  );

  // Subtle layered 2.5D under-chassis depth silhouette
  ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
  ctx.beginPath();
  ctx.ellipse(0, 2.2, 18.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const isFlashingShield =
    eng.invulnerableTimer > 0 && Math.floor(now / 75) % 2 === 0;

  // 4. Forward Volumetric Headlight Beams (+X is forward nose)
  if (vehicle !== 'optimus') {
    const beamGrad = ctx.createLinearGradient(16, 0, 62, 0);
    beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
    beamGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.24)');
    beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(16, -10.5);
    ctx.lineTo(60, -22);
    ctx.lineTo(60, -3);
    ctx.lineTo(16, -4.5);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(16, 4.5);
    ctx.lineTo(60, 3);
    ctx.lineTo(60, 22);
    ctx.lineTo(16, 10.5);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Twin Angled Rear Blue/White COPV Plasma Thrusters (-X is rear tail)
  const flamePulse =
    1 + Math.sin(now * 0.065) * 0.24 + (eng.hopProgress < 1 ? 0.75 : 0);
  const plumeLen = (vehicle === 'starship' ? 28 : 20) * flamePulse;

  for (const nozzleY of [-4.6, 4.6]) {
    const copvGrad = ctx.createLinearGradient(-17, nozzleY, -17 - plumeLen, nozzleY);
    copvGrad.addColorStop(0, '#ffffff');
    copvGrad.addColorStop(
      0.38,
      vehicle === 'starship' ? '#c084fc' : '#38bdf8',
    );
    copvGrad.addColorStop(0.75, 'rgba(14, 165, 233, 0.45)');
    copvGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = copvGrad;
    ctx.beginPath();
    ctx.moveTo(-17, nozzleY - 2.6);
    ctx.lineTo(-18 - plumeLen, nozzleY - 4.2);
    ctx.lineTo(-22 - plumeLen * 1.08, nozzleY);
    ctx.lineTo(-18 - plumeLen, nozzleY + 4.2);
    ctx.lineTo(-17, nozzleY + 2.6);
    ctx.closePath();
    ctx.fill();
  }

  if (vehicle === 'cybertruck') {
    // --- 3D ANGULAR BRUSHED STAINLESS-STEEL CYBERTRUCK EXOSHELL ---
    // 1. 4 Rugged Off-Road Tires in Flared Dark Trapezoid Fenders
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (const [wx, wy] of [
      [-13.5, -13.2],
      [12.5, -13.2],
      [-13.5, 13.2],
      [12.5, 13.2],
    ]) {
      ctx.beginPath();
      ctx.ellipse(wx, wy, 5.2, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.ellipse(wx, wy, 2.4, 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090d16';
    }

    // 2. Lower Dark Armored Rocker Chassis Extrusion
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.moveTo(-21, -11.8);
    ctx.lineTo(18, -11.5);
    ctx.lineTo(21.5, 0);
    ctx.lineTo(18, 11.5);
    ctx.lineTo(-21, 11.8);
    ctx.closePath();
    ctx.fill();

    // 3. Directional Facet-Shaded Stainless Steel Exoshell (#d1d5db, #9ca3af, #4b5563)
    const leftFacetGrad = ctx.createLinearGradient(-20, -11.5, 20, 0);
    leftFacetGrad.addColorStop(0, '#9ca3af');
    leftFacetGrad.addColorStop(0.5, '#d1d5db');
    leftFacetGrad.addColorStop(1, '#f3f4f6');
    ctx.fillStyle = isFlashingShield ? '#7dd3fc' : leftFacetGrad;
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-20, -11.2);
    ctx.lineTo(17.5, -10.8);
    ctx.lineTo(20.5, 0);
    ctx.lineTo(-20, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const rightFacetGrad = ctx.createLinearGradient(-20, 0, 20, 11.5);
    rightFacetGrad.addColorStop(0, '#d1d5db');
    rightFacetGrad.addColorStop(0.5, '#9ca3af');
    rightFacetGrad.addColorStop(1, '#4b5563');
    ctx.fillStyle = isFlashingShield ? '#38bdf8' : rightFacetGrad;
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.lineTo(20.5, 0);
    ctx.lineTo(17.5, 10.8);
    ctx.lineTo(-20, 11.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Recessed Dark Vault Tonneau Bed with Horizontal Slats (-X rear)
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(-18.5, -9.2);
    ctx.lineTo(-3.5, -9.2);
    ctx.lineTo(-3.5, 9.2);
    ctx.lineTo(-18.5, 9.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 0.9;
    for (let sx = -16.5; sx <= -5.5; sx += 2.6) {
      ctx.beginPath();
      ctx.moveTo(sx, -8.4);
      ctx.lineTo(sx, 8.4);
      ctx.stroke();
    }

    // 5. Sharp Triangular Roof Peak & Sloped Planar Armor-Glass Windshield
    const glassGrad = ctx.createLinearGradient(-3, -9, 14, 9);
    glassGrad.addColorStop(0, '#090d16');
    glassGrad.addColorStop(0.55, '#1e293b');
    glassGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = glassGrad;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-3.2, -9.2);
    ctx.lineTo(13.5, -8.4);
    ctx.lineTo(13.5, 8.4);
    ctx.lineTo(-3.2, 9.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Triangular Apex Roof Ridge Line & Diagonal Windshield Specular Slash
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(2.5, -9.4);
    ctx.lineTo(2.5, 9.4);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(5.5, -6.5);
    ctx.lineTo(11.5, 2.5);
    ctx.stroke();

    // 6. Full-Width Front Laser Lightbar & Red Rear Tailgate Light Strip
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(17.5, -10.2, 2.4, 20.4);
    ctx.restore();

    ctx.save();
    ctx.shadowColor = '#ff2a4b';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ff2a4b';
    ctx.fillRect(-20.4, -10.2, 2.2, 20.4);
    ctx.restore();
  } else if (vehicle === 'starship') {
    // --- 3D SPACEX STARSHIP ORBITAL HOPPER (STAINLESS OCTAGONAL FUSELAGE + TPS BELLY) ---
    // 1. Aft Stabilizing Delta Fins & Forward Aero Flaps (#0f172a TPS tiled)
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.1;
    // Aft fins
    ctx.beginPath();
    ctx.moveTo(-18, -9.5);
    ctx.lineTo(-13, -16.5);
    ctx.lineTo(-7, -15.5);
    ctx.lineTo(-8, -9.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-18, 9.5);
    ctx.lineTo(-13, 16.5);
    ctx.lineTo(-7, 15.5);
    ctx.lineTo(-8, 9.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Forward aero flaps
    ctx.beginPath();
    ctx.moveTo(8, -8.5);
    ctx.lineTo(12, -14.2);
    ctx.lineTo(17, -11.5);
    ctx.lineTo(15, -7.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(8, 8.5);
    ctx.lineTo(12, 14.2);
    ctx.lineTo(17, 11.5);
    ctx.lineTo(15, 7.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Black Thermal-Protection Heat-Shield Tile Belly (#0f172a lower shell)
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(-19.5, -11.2);
    ctx.lineTo(10, -11.2);
    ctx.quadraticCurveTo(23.5, -10.5, 25.5, 0);
    ctx.quadraticCurveTo(23.5, 10.5, 10, 11.2);
    ctx.lineTo(-19.5, 11.2);
    ctx.closePath();
    ctx.fill();

    // 3. Gleaming Cryogenic 304L Stainless-Steel Multi-Faceted Fuselage (#e2e8f0 / #64748b)
    const hullGrad = ctx.createLinearGradient(-18, -10, 18, 10);
    hullGrad.addColorStop(0, '#f8fafc');
    hullGrad.addColorStop(0.35, '#e2e8f0');
    hullGrad.addColorStop(0.7, '#94a3b8');
    hullGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = isFlashingShield ? '#bae6fd' : hullGrad;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-18.5, -9.8);
    ctx.lineTo(10.5, -9.8);
    ctx.quadraticCurveTo(22.5, -9.2, 24.5, 0);
    ctx.quadraticCurveTo(22.5, 9.2, 10.5, 9.8);
    ctx.lineTo(-18.5, 9.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Circumferential weld seams & specular dorsal spine
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
    ctx.lineWidth = 1;
    for (const wx of [-11, -3, 5]) {
      ctx.beginPath();
      ctx.moveTo(wx, -9.4);
      ctx.lineTo(wx, 9.4);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-17.5, -2.5);
    ctx.lineTo(19.5, -1.2);
    ctx.stroke();

    // Illuminated Orbital Crew Viewport Array
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(9.5, 0, 4.2, 5.4, 0, -1.1, 1.1);
    ctx.fill();
    ctx.stroke();

    // 4. 3 Glowing Violet/Cyan-White Sea-Level Raptor Engine Nozzles at Aft Skirt
    for (const ry of [-5.2, 0, 5.2]) {
      ctx.save();
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-19.2, ry, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (vehicle === 'optimus') {
    // --- 3D ARTICULATED TESLA OPTIMUS GEN-2 HUMANOID BIOMECH ---
    const stride =
      eng.hopProgress < 1
        ? Math.sin(eng.hopProgress * Math.PI * 2) * 5.5
        : Math.sin(now * 0.008) * 1.5;

    // 1. Dual Micro-Thruster Boots & Lower Legs
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceRoundRect(ctx, -6 - stride, -8.5, 8.5, 4.2, 2);
    traceRoundRect(ctx, -6 + stride, 4.3, 8.5, 4.2, 2);
    ctx.fill();
    ctx.stroke();

    // Micro-thruster boot cyan plasma glow
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath();
    ctx.arc(-6 - stride, -6.4, 2.1, 0, Math.PI * 2);
    ctx.arc(-6 + stride, 6.4, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Swinging Articulated Arms & Obsidian Shoulder Actuator Joints
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceRoundRect(ctx, -4 + stride * 0.8, -12.8, 10, 3.6, 1.8);
    traceRoundRect(ctx, -4 - stride * 0.8, 9.2, 10, 3.6, 1.8);
    ctx.fill();
    ctx.stroke();

    // 3. Sculpted Silver-and-Obsidian Thoracic Chest Plate
    const torsoGrad = ctx.createLinearGradient(-8, -9.5, 8, 9.5);
    torsoGrad.addColorStop(0, '#f8fafc');
    torsoGrad.addColorStop(0.55, '#e2e8f0');
    torsoGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = isFlashingShield ? '#7dd3fc' : torsoGrad;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    traceRoundRect(ctx, -7.8, -9.4, 15.6, 18.8, 5.2);
    ctx.fill();
    ctx.stroke();

    // Chest Cyber Core Seam
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(4.2, -4.5);
    ctx.lineTo(6.8, 0);
    ctx.lineTo(4.2, 4.5);
    ctx.stroke();

    // 4. Glossy Black Dome Visor Head with Glowing Cyan Optic Strip
    ctx.fillStyle = '#050811';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(1.8, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(3.2, 0, 4.4, -0.75, 0.75);
    ctx.stroke();
    ctx.restore();
  } else {
    // --- 3D FLYING TESLA ROADSTER (SPACEX COLD-GAS THRUSTER PEARLESCENT WHITE EDITION) ---
    // 1. Dark Carbon Front Splitter & Rear Venturi Diffuser Undertray
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceRoundRect(ctx, -21.5, -12.2, 43, 24.4, 8);
    ctx.fill();
    ctx.stroke();

    // 2. 4 Dark Alloy Turbine Wheels in Recessed Wheel Wells on Both Sides
    for (const [wx, wy] of [
      [-12.5, -12.6],
      [12.2, -12.6],
      [-12.5, 12.6],
      [12.2, 12.6],
    ]) {
      ctx.fillStyle = '#050811';
      ctx.beginPath();
      ctx.ellipse(wx, wy, 4.9, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.ellipse(wx, wy, 2.6, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Sculpted Pearlescent White Wide-Body Coupe Shell (#f8fafc -> #cbd5e1 with #94a3b8 side contours)
    // Flared rear haunches, pinched mid-section waist, and tapered aerodynamic nose
    const sideBevelGrad = ctx.createLinearGradient(-20, -12, 20, 12);
    sideBevelGrad.addColorStop(0, '#94a3b8');
    sideBevelGrad.addColorStop(0.5, '#cbd5e1');
    sideBevelGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = sideBevelGrad;
    ctx.beginPath();
    ctx.moveTo(-20.2, -11.4);
    ctx.quadraticCurveTo(-2, -9.8, 18.2, -10.8);
    ctx.quadraticCurveTo(22.2, 0, 18.2, 10.8);
    ctx.quadraticCurveTo(-2, 9.8, -20.2, 11.4);
    ctx.closePath();
    ctx.fill();

    const pearlGrad = ctx.createLinearGradient(-19.5, -11, 20.5, 11);
    if (isFlashingShield) {
      pearlGrad.addColorStop(0, '#e0f2fe');
      pearlGrad.addColorStop(0.5, '#7dd3fc');
      pearlGrad.addColorStop(1, '#38bdf8');
    } else {
      pearlGrad.addColorStop(0, '#f8fafc');
      pearlGrad.addColorStop(0.45, '#ffffff');
      pearlGrad.addColorStop(0.8, '#e2e8f0');
      pearlGrad.addColorStop(1, '#cbd5e1');
    }
    ctx.fillStyle = pearlGrad;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    // Flared rear haunches (-19.5, +-11.6), pinched waist (0, +-9.6), flared front fenders (16, +-10.6), tapered nose (20.8, 0)
    ctx.moveTo(-19.5, -11.6);
    ctx.bezierCurveTo(-11, -12.4, -3, -9.5, 4, -9.8);
    ctx.bezierCurveTo(10, -10.2, 15, -11.2, 18.5, -9.6);
    ctx.quadraticCurveTo(21.4, 0, 18.5, 9.6);
    ctx.bezierCurveTo(15, 11.2, 10, 10.2, 4, 9.8);
    ctx.bezierCurveTo(-3, 9.5, -11, 12.4, -19.5, 11.6);
    ctx.quadraticCurveTo(-21.2, 0, -19.5, -11.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sloped Hood Crease Lines & Rear Haunch Aero Contours (#94a3b8)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(7.5, -6.8);
    ctx.lineTo(18.2, -4.2);
    ctx.moveTo(7.5, 6.8);
    ctx.lineTo(18.2, 4.2);
    ctx.moveTo(-18.5, -7.8);
    ctx.lineTo(-9.5, -6.2);
    ctx.moveTo(-18.5, 7.8);
    ctx.lineTo(-9.5, 6.2);
    ctx.stroke();

    // 4. Sleek Tapered Smoked-Glass Windshield & Panoramic Targa Roof (#0f172a to #1e293b)
    const canopyGrad = ctx.createLinearGradient(-11, -8.5, 9, 8.5);
    canopyGrad.addColorStop(0, '#0f172a');
    canopyGrad.addColorStop(0.55, '#1e293b');
    canopyGrad.addColorStop(1, '#090d16');
    ctx.fillStyle = canopyGrad;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-11.5, -6.8);
    ctx.lineTo(3.5, -8.2);
    ctx.quadraticCurveTo(9.2, 0, 3.5, 8.2);
    ctx.lineTo(-11.5, 6.8);
    ctx.quadraticCurveTo(-13.8, 0, -11.5, -6.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Body-colored B-Pillar Targa Roof Arch
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-4.2, -7.4);
    ctx.lineTo(-4.2, 7.4);
    ctx.stroke();

    // Visible Cockpit Interior Cyan Telemetry Glow & Starman Helmet
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.ellipse(1.2, -2.2, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(-0.8, -2.2, 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Diagonal Cyan/White Specular Reflection Slash across Smoked Windshield
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(1.5, -5.8);
    ctx.lineTo(6.2, 2.4);
    ctx.stroke();

    // 5. Rear SpaceX Cold-Gas Composite Overwrapped Pressure Vessel (COPV) Nozzle Bay
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-20.8, -5.2, 2.8, 10.4);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-21.2, -3.6, 1.8, 7.2);

    // 6. Continuous Crimson-Red Rear LED Tail-Strip (#ff2a4b)
    ctx.save();
    ctx.shadowColor = '#ff2a4b';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#ff2a4b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-19.4, -10.2);
    ctx.quadraticCurveTo(-20.8, 0, -19.4, 10.2);
    ctx.stroke();
    ctx.restore();

    // 7. Full-Width Crisp White LED Front Cyber Lightbar (#ffffff)
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(17.8, -9.2);
    ctx.quadraticCurveTo(20.6, 0, 17.8, 9.2);
    ctx.stroke();
    ctx.restore();
  }

  // Brief Post-Revive Invulnerability Energy Ring
  if (eng.invulnerableTimer > 0) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Full 2.5D Starbase Midnight / Cyber-Metropolis Diorama Renderer
 * Preserves Crossy Road bird's-eye camera projection (`CROSSY_ROW_SKEW_X = 0.22`, `CROSSY_COL_SLANT_Y = 0.24`)
 * while rendering sculpted 3D polygon vehicles, Starbase bio-terraces, cryo-plasma canals, and ASDS barges.
 */
export function renderRoadsterScene(
  ctx: CanvasRenderingContext2D,
  eng: RoadsterEngineState,
  canvasWidth: number,
  canvasHeight: number,
  now: number,
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  // 1. Starbase Midnight / Cyber-Metropolis Night Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, canvasHeight);
  bgGrad.addColorStop(0, '#050811');
  bgGrad.addColorStop(0.45, '#0b1324');
  bgGrad.addColorStop(1, '#070b14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const { tileWidth: tileW, tileHeight: tileH } = computeResponsiveTileSize(
    canvasWidth,
    canvasHeight,
  );
  const metrics: IsometricMetrics = { tileWidth: tileW, tileHeight: tileH };

  // Apply dynamic camera shake (CrossyScene.rumble)
  const shakeX =
    eng.cameraShake > 0.01
      ? Math.sin(now * 0.095) * eng.cameraShake * 7
      : 0;
  const shakeY =
    eng.cameraShake > 0.01
      ? Math.cos(now * 0.115) * eng.cameraShake * 5
      : 0;

  const offset: IsoOffset = {
    x: eng.cameraOffset.x + shakeX,
    y: eng.cameraOffset.y + shakeY,
  };

  const minRow = Math.max(-5, Math.floor(eng.cameraRow) - 7);
  const maxRow = Math.ceil(eng.cameraRow) + 16;
  const playerRoundedRow = Math.round(eng.renderRow);
  const playerRoundedCol = Math.round(eng.renderCol);
  const isAirborneSort = eng.hopZ > 12;

  const drawParticlesLayer = () => {
    for (const p of eng.particles) {
      const { isoX: px, isoY: py } = projectGridTile(
        p.y,
        p.x,
        tileW,
        tileH,
        offset,
        p.z ?? 4,
      );
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(px - p.size, py - p.size, p.size * 2, p.size * 2);
      ctx.restore();
    }
  };

  // 2. Render Bird's-Eye Lanes Back-to-Front (from maxRow down to minRow)
  for (let r = maxRow; r >= minRow; r--) {
    const lane = eng.lanes.get(r) || eng.lanes.get(Math.max(0, r));
    if (!lane) continue;

    const prevLane = eng.lanes.get(r - 1);
    const isCheckpointRow = r > 0 && r % CHECKPOINT_INTERVAL === 0;

    // Frustum-cull off-screen apron columns outside [-tileW * 2, canvasWidth + tileW * 2]
    const rowShiftX = r * (tileW * CROSSY_ROW_SKEW_X) + offset.x;
    const minVisibleCol = Math.max(
      APRON_COLS_LEFT,
      Math.floor((-tileW * 2 - rowShiftX) / tileW),
    );
    const maxVisibleCol = Math.min(
      APRON_COLS_RIGHT,
      Math.ceil((canvasWidth + tileW * 2 - rowShiftX) / tileW),
    );

    // 2A. Draw Visible Tiles across Outer Apron + Playable Corridor
    for (let c = minVisibleCol; c <= maxVisibleCol; c++) {
      const isOutOfBounds = c < 0 || c >= GRID_COLS;

      if (lane.type === 'plaza' || lane.type === 'hazard') {
        // Starbase Bio-Terraces: Rich dark emerald-slate cyber-terraces (#0d1f1d & #112825)
        const isAltTile = ((r + c) & 1) === 0;
        const isHazard = lane.type === 'hazard';

        let topColor: string;
        let leftEdgeColor = '#071210';
        let rightEdgeColor = '#0a1917';

        if (isOutOfBounds) {
          topColor = isAltTile ? '#081413' : '#0a1816';
          leftEdgeColor = '#040b0a';
          rightEdgeColor = '#06100f';
        } else if (isCheckpointRow) {
          topColor = isAltTile ? '#0f2e2b' : '#133b37';
          leftEdgeColor = '#091d1b';
          rightEdgeColor = '#0d2624';
        } else if (isHazard) {
          topColor = isAltTile ? '#131b29' : '#182232';
          leftEdgeColor = '#0b1019';
          rightEdgeColor = '#0f1622';
        } else {
          topColor = isAltTile ? '#0d1f1d' : '#112825';
        }

        const borderColor = isOutOfBounds
          ? 'rgba(20, 184, 166, 0.05)'
          : isCheckpointRow
            ? 'rgba(45, 212, 191, 0.55)'
            : isHazard
              ? 'rgba(245, 158, 11, 0.16)'
              : '#14b8a622';

        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          leftEdgeColor,
          rightEdgeColor,
          borderColor,
          6,
        );

        // Specular Top Edge Highlight on Playable Bio-Terrace Tiles
        if (!isOutOfBounds) {
          const tBL = projectGridTile(r + 0.5, c - 0.5, tileW, tileH, offset, 0.5);
          const tBR = projectGridTile(r + 0.5, c + 0.5, tileW, tileH, offset, 0.5);
          ctx.strokeStyle = isCheckpointRow
            ? 'rgba(153, 246, 228, 0.65)'
            : 'rgba(45, 212, 191, 0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(tBL.isoX, tBL.isoY);
          ctx.lineTo(tBR.isoX, tBR.isoY);
          ctx.stroke();
        }

        // SpaceX Supercharger Checkpoint Chevron Markings
        if (isCheckpointRow && !isOutOfBounds) {
          const { isoX: cx, isoY: cy } = projectGridTile(r, c, tileW, tileH, offset, 1);
          ctx.strokeStyle = c === 4 ? '#ffffff' : 'rgba(94, 234, 212, 0.72)';
          ctx.lineWidth = c === 4 ? 2.2 : 1.4;
          ctx.beginPath();
          ctx.moveTo(cx - tileW * 0.15, cy + tileH * 0.05);
          ctx.lineTo(cx + tileW * 0.03, cy - tileH * 0.16);
          ctx.lineTo(cx + tileW * 0.16, cy + tileH * 0.08);
          ctx.stroke();
        }
      } else if (lane.type === 'highway') {
        // Deep Carbon-Asphalt Highway Lanes (#0b0f17 / #111827) with metallic curbs & neon-cyan dividers
        const isAltAsphalt = ((r + c) & 1) === 0;
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          isOutOfBounds ? '#070a10' : isAltAsphalt ? '#0b0f17' : '#111827',
          '#050811',
          '#090d16',
          isOutOfBounds
            ? 'rgba(148, 163, 184, 0.03)'
            : 'rgba(56, 189, 248, 0.08)',
          5,
        );

        // Metallic highway curb & glowing neon guide-strip along front edge of first road lane
        if (lane.isFirstRoadLane) {
          const curbL = projectGridTile(r - 0.49, c - 0.5, tileW, tileH, offset, 1.2);
          const curbR = projectGridTile(r - 0.49, c + 0.5, tileW, tileH, offset, 1.2);
          ctx.strokeStyle = isOutOfBounds ? '#1e293b' : '#38bdf8';
          ctx.lineWidth = isOutOfBounds ? 1.4 : 2.0;
          ctx.beginPath();
          ctx.moveTo(curbL.isoX, curbL.isoY);
          ctx.lineTo(curbR.isoX, curbR.isoY);
          ctx.stroke();
        }

        if (!isOutOfBounds) {
          const isMultiLaneDivider = prevLane?.type === 'highway';
          if (isMultiLaneDivider) {
            // Dashed neon-cyan / amber highway lane divider between consecutive road lanes
            const dLeft = projectGridTile(r - 0.48, c - 0.26, tileW, tileH, offset, 1);
            const dRight = projectGridTile(r - 0.48, c + 0.26, tileW, tileH, offset, 1);
            ctx.strokeStyle =
              (r & 1) === 0
                ? 'rgba(56, 189, 248, 0.78)'
                : 'rgba(251, 146, 60, 0.78)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(dLeft.isoX, dLeft.isoY);
            ctx.lineTo(dRight.isoX, dRight.isoY);
            ctx.stroke();
          } else {
            // Subtle wet-asphalt center guide micro-dash
            const cLeft = projectGridTile(r, c - 0.16, tileW, tileH, offset, 1);
            const cRight = projectGridTile(r, c + 0.16, tileW, tileH, offset, 1);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(cLeft.isoX, cLeft.isoY);
            ctx.lineTo(cRight.isoX, cRight.isoY);
            ctx.stroke();
          }
        }
      } else if (lane.type === 'hyperloop') {
        // Dark Recessed Ballast Trench with Twin Raised Metallic Induction Rails & Glowing Crimson Laser Guide-Lines
        const isWarning = lane.warningTimer >= 2.1 && !lane.trainActive;
        const flashOn =
          (isWarning || lane.trainActive) && Math.floor(now / 110) % 2 === 0;
        const topColor = isOutOfBounds
          ? '#070a12'
          : flashOn
            ? '#2d0b1a'
            : '#0c101b';
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          '#05070d',
          '#080b14',
          isWarning && !isOutOfBounds
            ? 'rgba(255, 42, 75, 0.65)'
            : 'rgba(148, 163, 184, 0.10)',
          5,
        );

        // Recessed induction cross-tie
        const tieNear = projectGridTile(r - 0.34, c, tileW, tileH, offset, 1);
        const tieFar = projectGridTile(r + 0.34, c, tileW, tileH, offset, 1);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(tieNear.isoX, tieNear.isoY);
        ctx.lineTo(tieFar.isoX, tieFar.isoY);
        ctx.stroke();

        // Twin raised metallic induction rails
        const r1Left = projectGridTile(r - 0.22, c - 0.5, tileW, tileH, offset, 1.8);
        const r1Right = projectGridTile(r - 0.22, c + 0.5, tileW, tileH, offset, 1.8);
        const r2Left = projectGridTile(r + 0.22, c - 0.5, tileW, tileH, offset, 1.8);
        const r2Right = projectGridTile(r + 0.22, c + 0.5, tileW, tileH, offset, 1.8);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(r1Left.isoX, r1Left.isoY);
        ctx.lineTo(r1Right.isoX, r1Right.isoY);
        ctx.moveTo(r2Left.isoX, r2Left.isoY);
        ctx.lineTo(r2Right.isoX, r2Right.isoY);
        ctx.stroke();

        // Crimson laser guide-lines (no hot-loop shadowBlur: crisp layered glow)
        const laserNearL = projectGridTile(r - 0.08, c - 0.5, tileW, tileH, offset, 2.0);
        const laserNearR = projectGridTile(r - 0.08, c + 0.5, tileW, tileH, offset, 2.0);
        const laserFarL = projectGridTile(r + 0.08, c - 0.5, tileW, tileH, offset, 2.0);
        const laserFarR = projectGridTile(r + 0.08, c + 0.5, tileW, tileH, offset, 2.0);
        if (isWarning || lane.trainActive) {
          ctx.strokeStyle = 'rgba(255, 42, 75, 0.30)';
          ctx.lineWidth = 5.0;
          ctx.beginPath();
          ctx.moveTo(laserNearL.isoX, laserNearL.isoY);
          ctx.lineTo(laserNearR.isoX, laserNearR.isoY);
          ctx.moveTo(laserFarL.isoX, laserFarL.isoY);
          ctx.lineTo(laserFarR.isoX, laserFarR.isoY);
          ctx.stroke();
        }
        ctx.strokeStyle =
          isWarning || lane.trainActive
            ? '#ff2a4b'
            : 'rgba(255, 42, 75, 0.68)';
        ctx.lineWidth = isWarning || lane.trainActive ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.moveTo(laserNearL.isoX, laserNearL.isoY);
        ctx.lineTo(laserNearR.isoX, laserNearR.isoY);
        ctx.moveTo(laserFarL.isoX, laserFarL.isoY);
        ctx.lineTo(laserFarR.isoX, laserFarR.isoY);
        ctx.stroke();
      } else if (lane.type === 'canal') {
        // Cryo-Plasma Canals: Deep luminous abyssal-cyan water (#061826 to #0c4a6e)
        const wave = Math.sin(now / 320 + c * 0.8 + r) * 0.5 + 0.5;
        const topColor = isOutOfBounds
          ? '#061826'
          : wave > 0.55
            ? '#0c4a6e'
            : '#082f49';
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          '#04101a',
          '#061826',
          'rgba(34, 211, 238, 0.24)',
          4,
        );

        // Luminous cyan canal bank trim & animated current chevrons
        if (!isOutOfBounds) {
          const drift = ((now / 600 + c * 0.35) % 1) - 0.5;
          const dirSign = lane.speed >= 0 ? 1 : -1;
          const chevCenter = projectGridTile(
            r,
            c + drift * 0.25 * dirSign,
            tileW,
            tileH,
            offset,
            1,
          );
          ctx.strokeStyle =
            wave > 0.5
              ? 'rgba(34, 211, 238, 0.65)'
              : 'rgba(56, 189, 248, 0.38)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(chevCenter.isoX - 5 * dirSign, chevCenter.isoY - 3);
          ctx.lineTo(chevCenter.isoX + 2 * dirSign, chevCenter.isoY);
          ctx.lineTo(chevCenter.isoX - 5 * dirSign, chevCenter.isoY + 3);
          ctx.stroke();
        }
      }

      // Color-coded Autopilot Target Landing Reticle on immediate forward tile (playerRow + 1, playerCol)
      if (
        r === Math.round(eng.playerRow) + 1 &&
        c === playerRoundedCol &&
        !isOutOfBounds
      ) {
        const { isoX: tx, isoY: ty } = projectGridTile(r, c, tileW, tileH, offset, 1);
        const isTrainWarningTile =
          lane.type === 'hyperloop' &&
          (lane.trainActive || lane.warningTimer >= 2.1);
        const isBlockedTile =
          (lane.type === 'plaza' || lane.type === 'hazard') &&
          lane.trees.includes(c);

        if (isTrainWarningTile) {
          const rosePulse = 0.55 + Math.sin(now / 70) * 0.35;
          ctx.strokeStyle = `rgba(244, 63, 94, ${rosePulse})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(tx, ty, tileW * 0.25, tileH * 0.25, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (isBlockedTile) {
          const amberPulse = 0.62 + Math.sin(now / 150) * 0.22;
          ctx.strokeStyle = `rgba(245, 158, 11, ${amberPulse})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(tx, ty, tileW * 0.22, tileH * 0.22, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(tx - 5, ty - 4);
          ctx.lineTo(tx + 5, ty + 4);
          ctx.moveTo(tx + 5, ty - 4);
          ctx.lineTo(tx - 5, ty + 4);
          ctx.stroke();
        } else {
          const cyanPulse = 0.45 + Math.sin(now / 150) * 0.2;
          ctx.strokeStyle = `rgba(56, 189, 248, ${cyanPulse})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(tx, ty, tileW * 0.22, tileH * 0.22, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Crisp Left/Right Playable Corridor Edge Rails along cols 0 (-0.5) and 8 (GRID_COLS - 0.5)
    const railColor =
      lane.type === 'hyperloop'
        ? 'rgba(244, 63, 94, 0.55)'
        : lane.type === 'canal'
          ? 'rgba(34, 211, 238, 0.55)'
          : 'rgba(56, 189, 248, 0.36)';
    for (const edgeCol of [-0.5, GRID_COLS - 0.5]) {
      const railNear = projectGridTile(r - 0.5, edgeCol, tileW, tileH, offset, 2.2);
      const railFar = projectGridTile(r + 0.5, edgeCol, tileW, tileH, offset, 2.2);
      ctx.strokeStyle = railColor;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(railNear.isoX, railNear.isoY);
      ctx.lineTo(railFar.isoX, railFar.isoY);
      ctx.stroke();
    }

    // 2B. Outer Boundary Corridor Cyber-Pines & Canal Bank Foam (frustum-culled)
    if (lane.type === 'plaza' || lane.type === 'hazard') {
      for (const wallCol of [-3, -2, -1, GRID_COLS, GRID_COLS + 1, GRID_COLS + 2]) {
        if (wallCol < minVisibleCol || wallCol > maxVisibleCol) continue;
        drawCyberPine3D(ctx, r, wallCol, 22, metrics, offset, true);
      }
    } else if (lane.type === 'canal') {
      for (const edgeCol of [-0.4, GRID_COLS - 0.6]) {
        for (let fi = 0; fi < 3; fi++) {
          const drift = ((now / 450 + fi * 0.33) % 1) * 0.45;
          const dirSign = edgeCol < 0 ? 1 : -1;
          const foamPos = projectGridTile(
            r + (fi - 1) * 0.22,
            edgeCol + drift * dirSign,
            tileW,
            tileH,
            offset,
            2,
          );
          const foamRadius = (1 - drift) * 4.2 + 1.4;
          ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
          ctx.beginPath();
          ctx.arc(foamPos.isoX, foamPos.isoY, foamRadius + 2.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
          ctx.beginPath();
          ctx.arc(foamPos.isoX, foamPos.isoY, foamRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2C. Draw Collectible FSD Data Chips & Cold-Gas Golden Shields on this lane
    if (lane.items) {
      for (const item of lane.items) {
        if (item.collected) continue;
        const bob = 8 + Math.sin(now / 180 + item.col) * 3;
        const { isoX, isoY } = projectGridTile(
          r,
          item.col,
          tileW,
          tileH,
          offset,
          bob,
        );
        ctx.save();
        if (item.kind === 'chip') {
          ctx.shadowColor = '#2dd4bf';
          ctx.shadowBlur = 10;
          ctx.fillStyle = '#14b8a6';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(isoX, isoY - 8);
          ctx.lineTo(isoX + 8, isoY);
          ctx.lineTo(isoX, isoY + 8);
          ctx.lineTo(isoX - 8, isoY);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.shadowColor = '#fbbf24';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#fef3c7';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(isoX, isoY, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 2D. Draw 3D Sculpted Obstacles on Bio-Terraces (Multi-Tiered Cyber-Pines, Faceted Basalt Crystals, Starbase Beacons)
    const barriers: LaneBarrier[] =
      lane.barriers && lane.barriers.length > 0
        ? lane.barriers
        : lane.trees.map((col) => ({ col, kind: 'tree', height: 26 }));

    for (const b of barriers) {
      if (b.kind === 'tree') {
        drawCyberPine3D(ctx, r, b.col, b.height, metrics, offset, false);
      } else if (b.kind === 'gate') {
        drawStarbaseBeacon3D(ctx, r, b.col, b.height, metrics, offset, now);
      } else {
        drawBasaltCrystal3D(
          ctx,
          r,
          b.col,
          b.variant ?? b.col,
          metrics,
          offset,
        );
      }
    }

    // 2E. Draw Lane Obstacles (SpaceX ASDS Barges & Drone Pads, 6-Part 3D NPC Cars & Tesla Semis, Maglev Trains)
    if (lane.type === 'canal') {
      for (const obs of lane.obstacles) {
        if (obs.kind === 'lilypad') {
          drawCyberDronePad3D(ctx, r, obs.x, obs.width, metrics, offset);
          continue;
        }

        const clampedStart = Math.max(APRON_COLS_LEFT, obs.x);
        const clampedEnd = Math.min(APRON_COLS_RIGHT + 1, obs.x + obs.width);
        const visibleWidth = clampedEnd - clampedStart;
        if (visibleWidth <= 0.15) continue;

        drawAsdsBarge3D(
          ctx,
          r,
          clampedStart,
          visibleWidth,
          lane.speed,
          metrics,
          offset,
          now,
        );
      }
    } else if (lane.type === 'highway') {
      const sortedObs = [...lane.obstacles].sort((a, b) => a.x - b.x);
      for (const obs of sortedObs) {
        const clampedStart = Math.max(APRON_COLS_LEFT, obs.x);
        const clampedEnd = Math.min(APRON_COLS_RIGHT + 1, obs.x + obs.width);
        const visibleWidth = clampedEnd - clampedStart;
        if (visibleWidth <= 0.15) continue;

        if (obs.kind === 'semi') {
          drawTeslaSemi3D(
            ctx,
            r,
            clampedStart,
            visibleWidth,
            lane.speed,
            obs,
            metrics,
            offset,
          );
        } else {
          drawNpcCar3D(
            ctx,
            r,
            clampedStart,
            visibleWidth,
            lane.speed,
            obs,
            metrics,
            offset,
          );
        }
      }
    } else if (lane.type === 'hyperloop') {
      const isWarning = lane.warningTimer >= 2.1 && !lane.trainActive;

      drawStarshipSignalGantry(
        ctx,
        r,
        1,
        isWarning,
        lane.trainActive,
        tileW,
        tileH,
        offset,
        now,
      );
      drawStarshipSignalGantry(
        ctx,
        r,
        7,
        isWarning,
        lane.trainActive,
        tileW,
        tileH,
        offset,
        now,
      );

      if (isWarning) {
        const centerWarning = projectGridTile(r, 4, tileW, tileH, offset, 16);
        ctx.save();
        ctx.font = '800 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle =
          Math.floor(now / 90) % 2 === 0 ? '#ffffff' : '#fb7185';
        ctx.shadowColor = '#e11d48';
        ctx.shadowBlur = 10;
        ctx.fillText('▲ STARSHIP INBOUND ▲', centerWarning.isoX, centerWarning.isoY);
        ctx.restore();
      }

      if (lane.trainActive) {
        const starshipStart =
          lane.trainMoving && lane.trainPosition !== undefined
            ? lane.trainPosition
            : 0;
        const starshipWidth =
          lane.trainMoving && lane.trainWidth !== undefined
            ? lane.trainWidth
            : GRID_COLS - 0.5;
        drawSpaceXStarshipTrain(
          ctx,
          r,
          starshipStart,
          starshipWidth,
          lane.speed,
          tileW,
          tileH,
          offset,
          now,
        );
      }
    }

    // 2F. Draw grounded/low-hop Player & Particles in depth order at playerRoundedRow
    if (!isAirborneSort && r === playerRoundedRow) {
      drawParticlesLayer();
      drawPlayerFleetVehicle(ctx, eng, tileW, tileH, offset, now);
    }
  }

  // Sort high airborne player (hopZ > 12) cleanly above lane seams
  if (isAirborneSort) {
    drawParticlesLayer();
    drawPlayerFleetVehicle(ctx, eng, tileW, tileH, offset, now);
  }

  // 3. Draw Floating Score / Telemetry Callouts on top
  for (const ft of eng.floatingTexts) {
    const progress = ft.life / ft.maxLife;
    const alpha = Math.max(0, 1 - progress);
    const pos = projectGridTile(
      ft.row,
      ft.col,
      tileW,
      tileH,
      offset,
      ft.z + progress * 28,
    );
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '800 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = ft.color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 6;
    ctx.fillText(ft.text, pos.isoX, pos.isoY);
    ctx.restore();
  }
}
