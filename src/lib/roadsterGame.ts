import { readSetting, writeSetting } from './repo';

export const ROADSTER_HIGH_SCORE_KEY = 'recall.crossy.highScore';
export const ROADSTER_INCENTIVE_KEY = 'recall.settings.roadsterIncentive';
export const GRID_COLS = 9; // Columns 0..8 (center is 4)
export const DEFAULT_TILE_WIDTH = 80;
export const DEFAULT_TILE_HEIGHT = 40;
export const DEFAULT_HOP_ELEVATION = 26;
export const CHECKPOINT_INTERVAL = 15;
export const MAX_SHIELDS = 3;

export type LaneType = 'plaza' | 'highway' | 'hyperloop' | 'canal' | 'hazard';

export type ObstacleKind = 'coupe' | 'semi' | 'pod' | 'barge' | 'train' | 'gate';

export interface LaneObstacle {
  x: number; // In grid column units (0..9)
  width: number; // Width in grid columns (e.g. 1.2 for coupe, 2.0 for semi/barge)
  kind: ObstacleKind;
  color: string;
  elevation?: number;
}

export interface LaneBarrier {
  col: number;
  kind: 'tree' | 'gate' | 'block';
  height: number;
}

export interface LaneItem {
  col: number;
  kind: 'chip' | 'shield';
  collected: boolean;
}

export interface LaneData {
  index: number; // 0, 1, 2, ... forward progress
  type: LaneType;
  speed: number; // columns per second (signed for direction)
  obstacles: LaneObstacle[];
  trees: number[]; // Blocked column indices for 'plaza' / 'hazard' lanes
  barriers?: LaneBarrier[];
  items?: LaneItem[];
  warningTimer: number; // For 'hyperloop' track warning & train cycle
  trainActive: boolean;
  trainPosition?: number;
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
  kind?: 'thruster' | 'spark' | 'burst' | 'trail';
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
  facingAngle: number; // 0 = forward, 0.35 = right, -0.35 = left, Math.PI = back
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

/**
 * Core Isometric Projection:
 * Translates (row, col) grid coordinates to 2D canvas isometric space.
 */
export function projectIso(
  row: number,
  col: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
  offset: IsoOffset = { x: 0, y: 0 },
  z = 0,
): { isoX: number; isoY: number } {
  const isoX = (col - row) * (tileWidth / 2) + offset.x;
  const isoY = (col + row) * (tileHeight / 2) + offset.y - z;
  return { isoX, isoY };
}

/**
 * Maps forward game lane index `laneRow` (0, 1, 2...) and `col` (0..8)
 * to screen isometric coordinates so advancing forward moves up-right
 * and upcoming lanes scroll downward diagonally toward the player.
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
 * Dynamic hop elevation arc: z = Math.sin(progress * Math.PI) * hopElevationHeight
 */
export function calculateHopZ(
  progress: number,
  hopElevationHeight = DEFAULT_HOP_ELEVATION,
): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return Math.sin(clamped * Math.PI) * hopElevationHeight;
}

export function computeResponsiveTileSize(
  canvasWidth: number,
  canvasHeight: number,
): { tileWidth: number; tileHeight: number } {
  const minDim = Math.min(canvasWidth * 1.15, canvasHeight * 0.95);
  const tileWidth = Math.max(52, Math.min(84, Math.round(minDim / 7.2)));
  const tileHeight = Math.round(tileWidth / 2);
  return { tileWidth, tileHeight };
}

export function computeTargetCameraOffset(
  cameraRow: number,
  cameraCol: number,
  canvasWidth: number,
  canvasHeight: number,
  tileWidth = DEFAULT_TILE_WIDTH,
  tileHeight = DEFAULT_TILE_HEIGHT,
): IsoOffset {
  const isoRow = -cameraRow;
  const targetX = canvasWidth * 0.48 - (cameraCol - isoRow) * (tileWidth / 2);
  const targetY = canvasHeight * 0.68 - (cameraCol + isoRow) * (tileHeight / 2);
  return { x: targetX, y: targetY };
}

export function lerpCameraOffset(
  current: IsoOffset,
  target: IsoOffset,
  dt: number,
  speed = 8.5,
): IsoOffset {
  const alpha = Math.min(1, Math.max(0.01, dt * speed));
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

export function getStageInfo(row: number): {
  stageNumber: number;
  stageCode: string;
  title: string;
  fullLabel: string;
} {
  const stageNumber = Math.floor(Math.max(0, row) / CHECKPOINT_INTERVAL) + 1;
  const stageCode = String(stageNumber).padStart(2, '0');
  const titles = [
    'THE OUTER HIGHWAY',
    'HYPERLOOP SECTOR',
    'PLASMA CANAL CORE',
    'CYBER CITADEL GRID',
    'ORBITAL STARLINK LANE',
  ];
  const title = titles[(stageNumber - 1) % titles.length];
  return {
    stageNumber,
    stageCode,
    title,
    fullLabel: `STAGE ${stageCode}: ${title}`,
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

export function generateLane(index: number, seedBase = 101): LaneData {
  if (index <= 2) {
    const initialTrees = index === 0 ? [] : [0, 8];
    return {
      index,
      type: 'plaza',
      speed: 0,
      obstacles: [],
      trees: initialTrees,
      barriers: initialTrees.map((c) => ({ col: c, kind: 'tree', height: 26 })),
      items:
        index === 2
          ? [{ col: 4, kind: 'chip', collected: false }]
          : [],
      warningTimer: 0,
      trainActive: false,
      trainPosition: -4,
    };
  }

  const rng = seededRand(index * 7919 + seedBase);
  const roll = rng();
  const difficultyScale = 1 + Math.min(1.45, index * 0.02);
  const dir = rng() > 0.5 ? 1 : -1;

  // Safe Cyber-Plaza or Hazard Gate Zone (always leave at least 5 open columns)
  if (roll < 0.25 || index % CHECKPOINT_INTERVAL === 0) {
    const trees: number[] = [];
    const barriers: LaneBarrier[] = [];
    const isCheckpointRow = index > 0 && index % CHECKPOINT_INTERVAL === 0;
    const isHazardZone = !isCheckpointRow && index >= 11 && roll >= 0.15;

    if (!isCheckpointRow) {
      for (let c = 0; c < GRID_COLS; c++) {
        const blockChance = isHazardZone ? 0.34 : 0.24;
        if (rng() < blockChance && trees.length < 4 && c !== 4) {
          trees.push(c);
          const bRoll = rng();
          const kind = isHazardZone
            ? bRoll < 0.65
              ? 'gate'
              : 'block'
            : bRoll < 0.45
              ? 'tree'
              : bRoll < 0.75
                ? 'gate'
                : 'block';
          barriers.push({
            col: c,
            kind,
            height: kind === 'tree' ? 28 : kind === 'gate' ? 24 : 20,
          });
        }
      }
    }

    const items: LaneItem[] = [];
    const openCols = Array.from({ length: GRID_COLS }, (_, i) => i).filter(
      (c) => !trees.includes(c),
    );
    if (openCols.length > 0 && rng() < (isHazardZone ? 0.65 : 0.45)) {
      const itemCol = openCols[Math.floor(rng() * openCols.length)];
      items.push({
        col: itemCol,
        kind: rng() < 0.28 ? 'shield' : 'chip',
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
      trainPosition: -4,
    };
  }

  // Multi-lane Autonomous Cyber Highway
  if (roll < 0.72) {
    const isSemiLane = rng() < 0.36;
    const speed =
      (isSemiLane ? 1.35 + rng() * 0.85 : 1.85 + rng() * 1.45) *
      difficultyScale *
      dir;
    const count = isSemiLane ? 2 : 3;
    const spacing = GRID_COLS / count;
    const obstacles: LaneObstacle[] = [];
    for (let i = 0; i < count; i++) {
      const kind: ObstacleKind = isSemiLane
        ? 'semi'
        : i % 2 === 0
          ? 'coupe'
          : 'pod';
      obstacles.push({
        x: (i * spacing + rng() * 1.1) % GRID_COLS,
        width: isSemiLane ? 1.9 : 1.15,
        kind,
        color:
          kind === 'semi'
            ? '#f8fafc' // Neon white Cyber-Semi
            : kind === 'coupe'
              ? '#e879f9' // Luminescent magenta hovercar
              : '#38bdf8', // Flying cyan transport pod
        elevation: kind === 'pod' ? 7 : 0,
      });
    }

    const items: LaneItem[] = [];
    if (rng() < 0.28) {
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
      trainPosition: -4,
    };
  }

  // Hyperloop Laser Rail Track
  if (roll < 0.86) {
    return {
      index,
      type: 'hyperloop',
      speed: 15 * dir,
      obstacles: [],
      trees: [],
      barriers: [],
      items:
        rng() < 0.35
          ? [
              {
                col: Math.floor(rng() * (GRID_COLS - 2)) + 1,
                kind: rng() < 0.35 ? 'shield' : 'chip',
                collected: false,
              },
            ]
          : [],
      warningTimer: rng() * 2.8,
      trainActive: false,
      trainPosition: dir > 0 ? -4 : GRID_COLS + 4,
    };
  }

  // Indigo Plasma Canal with glowing digital crates / energy barges
  const speed = (1.1 + rng() * 0.85) * Math.min(1.35, difficultyScale) * dir;
  const count = 3;
  const spacing = GRID_COLS / count;
  const obstacles: LaneObstacle[] = [];
  for (let i = 0; i < count; i++) {
    obstacles.push({
      x: (i * spacing + rng() * 0.6) % GRID_COLS,
      width: 2.15,
      kind: 'barge',
      color: '#38bdf8',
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
    trainPosition: -4,
  };
}

export function checkLaneCollision(
  lane: LaneData,
  playerCol: number,
): { crashed: boolean; reason?: string; bargeCarrySpeed?: number } {
  const playerLeft = playerCol + 0.18;
  const playerRight = playerCol + 0.82;

  if (lane.type === 'plaza' || lane.type === 'hazard') {
    return { crashed: false };
  }

  if (lane.type === 'hyperloop') {
    if (lane.trainActive) {
      return {
        crashed: true,
        reason: 'Struck by an ultra-high-speed Hyperloop plasma train!',
      };
    }
    return { crashed: false };
  }

  if (lane.type === 'highway') {
    for (const obs of lane.obstacles) {
      const obsLeft = obs.x;
      const obsRight = obs.x + obs.width;
      const hitDirect = playerRight > obsLeft && playerLeft < obsRight;
      const hitWrapped =
        obsRight > GRID_COLS && playerLeft < obsRight - GRID_COLS;
      if (hitDirect || hitWrapped) {
        return {
          crashed: true,
          reason:
            obs.kind === 'semi'
              ? 'Collided with an autonomous Cyber-Semi!'
              : obs.kind === 'pod'
                ? 'Intercepted by a low-altitude Flying Transport!'
                : 'Clipped by high-speed magenta hovercar traffic!',
        };
      }
    }
    return { crashed: false };
  }

  if (lane.type === 'canal') {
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

export function checkItemCollection(
  lane: LaneData,
  playerCol: number,
): 'chip' | 'shield' | null {
  if (!lane.items || lane.items.length === 0) return null;
  const roundedCol = Math.round(playerCol);
  for (const item of lane.items) {
    if (!item.collected && Math.abs(item.col - roundedCol) <= 0.45) {
      item.collected = true;
      return item.kind;
    }
  }
  return null;
}

export function createInitialEngineState(
  isBreakMode = false,
  seedOverride?: number,
): RoadsterEngineState {
  const seedBase =
    seedOverride ?? Math.floor(Math.random() * 90000) + 1000;
  const lanes = new Map<number, LaneData>();
  for (let r = -3; r <= 30; r++) {
    lanes.set(r, generateLane(Math.max(0, r), seedBase));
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
  };
}

/**
 * Draws an isometric diamond tile with 3D extruded slab edges.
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
  slabDepth = 7,
) {
  const { isoX: cx, isoY: cy } = projectGridTile(
    laneRow,
    col,
    tileW,
    tileH,
    offset,
    0,
  );
  const hw = tileW / 2;
  const hh = tileH / 2;

  // Top diamond vertices: Top, Right, Bottom, Left
  const topX = cx;
  const topY = cy - hh;
  const rightX = cx + hw;
  const rightY = cy;
  const bottomX = cx;
  const bottomY = cy + hh;
  const leftX = cx - hw;
  const leftY = cy;

  if (slabDepth > 0) {
    // Bottom-left 3D slab bevel
    ctx.fillStyle = leftEdgeColor;
    ctx.beginPath();
    ctx.moveTo(leftX, leftY);
    ctx.lineTo(bottomX, bottomY);
    ctx.lineTo(bottomX, bottomY + slabDepth);
    ctx.lineTo(leftX, leftY + slabDepth);
    ctx.closePath();
    ctx.fill();

    // Bottom-right 3D slab bevel
    ctx.fillStyle = rightEdgeColor;
    ctx.beginPath();
    ctx.moveTo(bottomX, bottomY);
    ctx.lineTo(rightX, rightY);
    ctx.lineTo(rightX, rightY + slabDepth);
    ctx.lineTo(bottomX, bottomY + slabDepth);
    ctx.closePath();
    ctx.fill();
  }

  // Top surface diamond
  ctx.fillStyle = topColor;
  ctx.beginPath();
  ctx.moveTo(topX, topY);
  ctx.lineTo(rightX, rightY);
  ctx.lineTo(bottomX, bottomY);
  ctx.lineTo(leftX, leftY);
  ctx.closePath();
  ctx.fill();

  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draws a 3D extruded isometric prism box over [col, col + widthCols] at laneRow.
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
  const rFront = laneRow + depthRows * 0.5;
  const rBack = laneRow - depthRows * 0.5;
  const cLeft = colStart - 0.5;
  const cRight = colStart - 0.5 + widthCols;

  // 4 base corners at zBase
  const bFL = projectGridTile(rFront, cLeft, tileW, tileH, offset, zBase); // Top-most on screen
  const bFR = projectGridTile(rFront, cRight, tileW, tileH, offset, zBase); // Right-most on screen
  const bBR = projectGridTile(rBack, cRight, tileW, tileH, offset, zBase); // Bottom-most on screen
  const bBL = projectGridTile(rBack, cLeft, tileW, tileH, offset, zBase); // Left-most on screen

  // 4 roof corners at zBase + heightPx
  const tFL = { isoX: bFL.isoX, isoY: bFL.isoY - heightPx };
  const tFR = { isoX: bFR.isoX, isoY: bFR.isoY - heightPx };
  const tBR = { isoX: bBR.isoX, isoY: bBR.isoY - heightPx };
  const tBL = { isoX: bBL.isoX, isoY: bBL.isoY - heightPx };

  ctx.save();
  if (colors.glow) {
    ctx.shadowColor = colors.glow;
    ctx.shadowBlur = 10;
  }

  // Left-back visible vertical face (bBL -> bBR)
  ctx.fillStyle = colors.left;
  ctx.beginPath();
  ctx.moveTo(bBL.isoX, bBL.isoY);
  ctx.lineTo(bBR.isoX, bBR.isoY);
  ctx.lineTo(tBR.isoX, tBR.isoY);
  ctx.lineTo(tBL.isoX, tBL.isoY);
  ctx.closePath();
  ctx.fill();

  // Right-front visible vertical face (bBR -> bFR)
  ctx.fillStyle = colors.right;
  ctx.beginPath();
  ctx.moveTo(bBR.isoX, bBR.isoY);
  ctx.lineTo(bFR.isoX, bFR.isoY);
  ctx.lineTo(tFR.isoX, tFR.isoY);
  ctx.lineTo(tBR.isoX, tBR.isoY);
  ctx.closePath();
  ctx.fill();

  // Top roof face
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
    ctx.lineWidth = 1.2;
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
 * Draws the hovering SpaceX-package White Tesla Roadster in 2.5D back-quarter isometric perspective.
 */
function drawHoveringWhiteRoadster(
  ctx: CanvasRenderingContext2D,
  eng: RoadsterEngineState,
  tileW: number,
  tileH: number,
  offset: IsoOffset,
  now: number,
) {
  // Continuous 5-10px hover float + hop arc elevation
  const hoverFloat = 7.5 + Math.sin(now / 130) * 2.2;
  const hopZ =
    eng.hopProgress < 1
      ? calculateHopZ(eng.hopProgress, DEFAULT_HOP_ELEVATION)
      : 0;
  const totalZ = hoverFloat + hopZ;

  const groundPos = projectGridTile(
    eng.renderRow,
    eng.renderCol,
    tileW,
    tileH,
    offset,
    0,
  );
  const carPos = projectGridTile(
    eng.renderRow,
    eng.renderCol,
    tileW,
    tileH,
    offset,
    totalZ,
  );

  ctx.save();

  // 1. Ground Shadow & Cold-Gas Thruster Ground Reflection Pool
  const shadowScale = Math.max(0.55, 1 - hopZ / (DEFAULT_HOP_ELEVATION * 2.1));
  const poolGrad = ctx.createRadialGradient(
    groundPos.isoX,
    groundPos.isoY,
    2,
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.46,
  );
  poolGrad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
  poolGrad.addColorStop(0.45, 'rgba(249, 115, 22, 0.28)');
  poolGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = poolGrad;
  ctx.beginPath();
  ctx.ellipse(
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.42 * shadowScale,
    tileH * 0.42 * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // Hop Thruster Burst Shockwave Ring on ground
  if (eng.thrustBurstTimer > 0) {
    const burstProgress = 1 - Math.min(1, eng.thrustBurstTimer / 0.18);
    ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - burstProgress) * 0.75})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(
      groundPos.isoX,
      groundPos.isoY,
      tileW * (0.28 + burstProgress * 0.35),
      tileH * (0.28 + burstProgress * 0.35),
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }

  // Crisp dark hover shadow directly underneath chassis
  ctx.fillStyle = 'rgba(2, 6, 23, 0.68)';
  ctx.beginPath();
  ctx.ellipse(
    groundPos.isoX,
    groundPos.isoY,
    tileW * 0.27 * shadowScale,
    tileH * 0.25 * shadowScale,
    -0.42,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // 2. Translate to elevated 2.5D Roadster position
  ctx.translate(carPos.isoX, carPos.isoY);

  // Isometric forward axis angle is -26.565 deg (-Math.atan2(tileH, tileW))
  const isoForwardAngle = -Math.atan2(tileH, tileW);
  const steerTilt = eng.facingAngle * 0.45;
  const hopPitch =
    eng.hopProgress < 1
      ? Math.cos(eng.hopProgress * Math.PI) * -0.14
      : 0;
  ctx.rotate(isoForwardAngle + steerTilt + hopPitch);

  const scale = Math.max(0.72, Math.min(1.15, tileW / 76));
  ctx.scale(scale, scale);

  // 3. Forward Bright Headlight Volumetric Beams (extending forward +X in local rotated frame)
  const beamGrad = ctx.createLinearGradient(14, 0, 68, 0);
  beamGrad.addColorStop(0, 'rgba(224, 242, 254, 0.55)');
  beamGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.22)');
  beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = beamGrad;
  // Left headlight cone
  ctx.beginPath();
  ctx.moveTo(15, -9);
  ctx.lineTo(66, -24);
  ctx.lineTo(66, -3);
  ctx.lineTo(15, -4);
  ctx.closePath();
  ctx.fill();
  // Right headlight cone
  ctx.beginPath();
  ctx.moveTo(15, 4);
  ctx.lineTo(66, 3);
  ctx.lineTo(66, 24);
  ctx.lineTo(15, 9);
  ctx.closePath();
  ctx.fill();

  // 4. Continuous SpaceX Cold-Gas Thruster Plumes (rear/underneath shooting down-back -X)
  const flamePulse = 1 + Math.sin(now * 0.065) * 0.24 + (eng.hopProgress < 1 ? 0.55 : 0);
  const plumeLen = 24 * flamePulse;

  // Outer orange/amber plasma fire cone
  const outerFire = ctx.createLinearGradient(-14, 0, -14 - plumeLen, 0);
  outerFire.addColorStop(0, 'rgba(251, 146, 60, 0.95)');
  outerFire.addColorStop(0.55, 'rgba(249, 115, 22, 0.65)');
  outerFire.addColorStop(1, 'rgba(234, 88, 12, 0)');
  ctx.fillStyle = outerFire;
  ctx.beginPath();
  ctx.moveTo(-14, -7);
  ctx.lineTo(-16 - plumeLen, -12);
  ctx.lineTo(-20 - plumeLen * 1.1, 0);
  ctx.lineTo(-16 - plumeLen, 12);
  ctx.lineTo(-14, 7);
  ctx.closePath();
  ctx.fill();

  // Inner electric blue/cyan SpaceX thruster jet core
  const innerFire = ctx.createLinearGradient(-13, 0, -13 - plumeLen * 0.78, 0);
  innerFire.addColorStop(0, '#ffffff');
  innerFire.addColorStop(0.4, '#38bdf8');
  innerFire.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = innerFire;
  ctx.beginPath();
  ctx.moveTo(-13, -4.5);
  ctx.lineTo(-13 - plumeLen * 0.78, -2);
  ctx.lineTo(-15 - plumeLen * 0.85, 0);
  ctx.lineTo(-13 - plumeLen * 0.78, 2);
  ctx.lineTo(-13, 4.5);
  ctx.closePath();
  ctx.fill();

  // Downward levitation thruster jets under rear/mid chassis
  const hoverJetGrad = ctx.createLinearGradient(0, 6, -6, 19);
  hoverJetGrad.addColorStop(0, 'rgba(56, 189, 248, 0.9)');
  hoverJetGrad.addColorStop(0.6, 'rgba(249, 115, 22, 0.5)');
  hoverJetGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
  ctx.fillStyle = hoverJetGrad;
  ctx.beginPath();
  ctx.ellipse(-4, 11, 8, 5, 0.3, 0, Math.PI * 2);
  ctx.fill();

  // 5. 2.5D Isometric White Tesla Roadster Body
  const isFlashingShield =
    eng.invulnerableTimer > 0 && Math.floor(now / 75) % 2 === 0;

  // Carbon lower side-skirt & rear diffuser base
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  traceRoundRect(ctx, -20, -11, 40, 24, 8);
  ctx.fill();

  // Isometric 3D side quarter panel (lower-right shaded pearl white flank)
  ctx.fillStyle = isFlashingShield ? '#bae6fd' : '#cbd5e1';
  ctx.beginPath();
  traceRoundRect(ctx, -19, -6, 38, 17, 7);
  ctx.fill();

  // Sculpted Pearl White upper aerodynamic body shell
  const bodyGrad = ctx.createLinearGradient(-20, -12, 20, 8);
  if (isFlashingShield) {
    bodyGrad.addColorStop(0, '#e0f2fe');
    bodyGrad.addColorStop(0.5, '#7dd3fc');
    bodyGrad.addColorStop(1, '#38bdf8');
  } else {
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.65, '#f8fafc');
    bodyGrad.addColorStop(1, '#e2e8f0');
  }
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  traceRoundRect(ctx, -19, -12, 38, 20, 8);
  ctx.fill();
  ctx.stroke();

  // Wheel arches / dark turbine hover-hubs on visible flank
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.ellipse(-10, 9.5, 4.8, 2.8, 0, 0, Math.PI * 2);
  ctx.ellipse(10, 9.5, 4.8, 2.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Glass Dome Cockpit (swept panoramic dark canopy)
  const canopyGrad = ctx.createLinearGradient(-10, -9, 10, 5);
  canopyGrad.addColorStop(0, '#090d16');
  canopyGrad.addColorStop(0.6, '#1e293b');
  canopyGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = canopyGrad;
  ctx.beginPath();
  traceRoundRect(ctx, -10, -8.5, 21, 13.5, 5.5);
  ctx.fill();

  // Cockpit Specular Cyan/White Highlight Arc
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6, -6.5);
  ctx.lineTo(6, -6.5);
  ctx.stroke();

  // SpaceX Rear Cold-Gas Thruster Nozzle Housing
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-20.5, -5, 3, 7);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(-21, -3.5, 2, 4);

  // Glowing Red Back Taillights (signature full-width cyber crimson bar + twin blades)
  ctx.save();
  ctx.shadowColor = '#f43f5e';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  traceRoundRect(ctx, -19.5, -10.5, 3.2, 17, 2);
  ctx.fill();
  ctx.fillStyle = '#ffe4e6';
  ctx.fillRect(-19, -9.5, 1.5, 4.5);
  ctx.fillRect(-19, 1, 1.5, 4.5);
  ctx.restore();

  // Bright Front Headlights (twin white-cyan LED blades at nose +X)
  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(16.5, -10, 2.8, 4.2);
  ctx.fillRect(16.5, 2, 2.8, 4.2);
  ctx.restore();

  // Active Shield / Invulnerability Energy Ring
  if (eng.invulnerableTimer > 0) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, -1, 25, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Full 2.5D Isometric Scene Renderer
 */
export function renderRoadsterScene(
  ctx: CanvasRenderingContext2D,
  eng: RoadsterEngineState,
  canvasWidth: number,
  canvasHeight: number,
  now: number,
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  // 1. Deep Cyber-Space Horizon Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, 0, canvasHeight);
  bgGrad.addColorStop(0, '#04060b');
  bgGrad.addColorStop(0.5, '#090d18');
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Subtle ambient cyber-grid perspective lines in background void
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.04)';
  ctx.lineWidth = 1;
  const gridStep = 48;
  for (let gx = 0; gx < canvasWidth; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, canvasHeight);
    ctx.stroke();
  }
  for (let gy = 0; gy < canvasHeight; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(canvasWidth, gy);
    ctx.stroke();
  }

  const { tileWidth: tileW, tileHeight: tileH } = computeResponsiveTileSize(
    canvasWidth,
    canvasHeight,
  );

  // Apply dynamic camera shake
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

  const minRow = Math.max(0, Math.floor(eng.cameraRow) - 4);
  const maxRow = Math.ceil(eng.cameraRow) + 15;
  const playerRoundedRow = Math.round(eng.renderRow);

  // 2. Render Isometric Lanes Back-to-Front (from maxRow down to minRow)
  for (let r = maxRow; r >= minRow; r--) {
    const lane = eng.lanes.get(r);
    if (!lane) continue;

    const isCheckpointRow = r > 0 && r % CHECKPOINT_INTERVAL === 0;

    // 2A. Draw Tiles across Columns 0..GRID_COLS-1
    for (let c = 0; c < GRID_COLS; c++) {
      if (lane.type === 'plaza' || lane.type === 'hazard') {
        const isAlt = (r + c) % 2 === 0;
        const isHazard = lane.type === 'hazard';
        const topColor = isCheckpointRow
          ? isAlt
            ? '#0f293a'
            : '#0c2231'
          : isHazard
            ? isAlt
              ? '#231320'
              : '#1a0f1a'
            : isAlt
              ? '#161f33'
              : '#111829';
        const borderColor = isCheckpointRow
          ? 'rgba(45, 212, 191, 0.35)'
          : isHazard
            ? 'rgba(251, 146, 60, 0.25)'
            : 'rgba(148, 163, 184, 0.12)';
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          '#090d16',
          '#0d1322',
          borderColor,
          7,
        );
      } else if (lane.type === 'highway') {
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          '#0d121d',
          '#060911',
          '#090d18',
          'rgba(56, 189, 248, 0.08)',
          6,
        );
        // Pulsing cyan/green dashed isometric lane markers
        const { isoX: cx, isoY: cy } = projectGridTile(
          r,
          c,
          tileW,
          tileH,
          offset,
          0,
        );
        const pulseAlpha = 0.45 + Math.sin(now / 240 + c * 0.6) * 0.25;
        ctx.strokeStyle =
          r % 2 === 0
            ? `rgba(34, 211, 238, ${pulseAlpha})`
            : `rgba(16, 185, 129, ${pulseAlpha})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - tileW * 0.16, cy - tileH * 0.16);
        ctx.lineTo(cx + tileW * 0.16, cy + tileH * 0.16);
        ctx.stroke();
      } else if (lane.type === 'hyperloop') {
        const isWarning = lane.warningTimer >= 2.3 && !lane.trainActive;
        const flashOn = isWarning && Math.floor(now / 95) % 2 === 0;
        const topColor = flashOn
          ? '#3b0a1e'
          : isWarning
            ? '#270918'
            : '#150d24';
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          '#090511',
          '#11081d',
          isWarning
            ? 'rgba(244, 63, 94, 0.65)'
            : 'rgba(244, 63, 94, 0.28)',
          6,
        );

        // Vivid glowing red magnetic/laser track rails along the lane
        const pLeft = projectGridTile(r, c - 0.5, tileW, tileH, offset, 1);
        const pRight = projectGridTile(r, c + 0.5, tileW, tileH, offset, 1);
        ctx.strokeStyle = isWarning ? '#fb7185' : '#e11d48';
        ctx.lineWidth = isWarning ? 2.4 : 1.7;
        ctx.beginPath();
        ctx.moveTo(pLeft.isoX - tileW * 0.12, pLeft.isoY + tileH * 0.12);
        ctx.lineTo(pRight.isoX - tileW * 0.12, pRight.isoY + tileH * 0.12);
        ctx.moveTo(pLeft.isoX + tileW * 0.12, pLeft.isoY - tileH * 0.12);
        ctx.lineTo(pRight.isoX + tileW * 0.12, pRight.isoY - tileH * 0.12);
        ctx.stroke();
      } else if (lane.type === 'canal') {
        const wave = Math.sin(now / 320 + c * 0.8 + r) * 0.5 + 0.5;
        const topColor = wave > 0.5 ? '#1e1b4b' : '#2e1065';
        drawIsoTile(
          ctx,
          r,
          c,
          tileW,
          tileH,
          offset,
          topColor,
          '#0f0c29',
          '#17133a',
          'rgba(99, 102, 241, 0.22)',
          4,
        );
        // Indigo/cyan energy current ripple
        const { isoX: cx, isoY: cy } = projectGridTile(
          r,
          c,
          tileW,
          tileH,
          offset,
          0,
        );
        ctx.strokeStyle = 'rgba(129, 140, 248, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - tileW * 0.18, cy - tileH * 0.18);
        ctx.lineTo(cx + tileW * 0.12, cy + tileH * 0.12);
        ctx.stroke();
      }
    }

    // 2B. Draw Collectible Data Chips & Golden Shields on this lane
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
          ctx.strokeStyle = '#99f6e4';
          ctx.lineWidth = 1.5;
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

    // 2C. Draw 3D Isometric Barriers (Cyber-Trees, Energy Gates, Hazard Blocks)
    const barriers: LaneBarrier[] =
      lane.barriers && lane.barriers.length > 0
        ? lane.barriers
        : lane.trees.map((col) => ({ col, kind: 'tree', height: 26 }));

    for (const b of barriers) {
      if (b.kind === 'tree') {
        // Pedestal base
        drawIsoPrism(ctx, r, b.col + 0.15, 0.7, 0.7, 8, 0, tileW, tileH, offset, {
          top: '#1e293b',
          left: '#0f172a',
          right: '#334155',
        });
        // Glowing emerald/cyan crystal spire canopy
        drawIsoPrism(
          ctx,
          r,
          b.col + 0.22,
          0.56,
          0.56,
          b.height,
          8,
          tileW,
          tileH,
          offset,
          {
            top: '#34d399',
            left: '#059669',
            right: '#10b981',
            stroke: '#a7f3d0',
            glow: '#10b981',
          },
        );
      } else if (b.kind === 'gate') {
        // Pulsing orange/red energy gate blockade
        drawIsoPrism(
          ctx,
          r,
          b.col + 0.1,
          0.8,
          0.45,
          b.height,
          0,
          tileW,
          tileH,
          offset,
          {
            top: '#fb923c',
            left: '#c2410c',
            right: '#ea580c',
            stroke: '#fed7aa',
            glow: '#f97316',
          },
        );
      } else {
        // 3D Isometric Hazard Blockade
        drawIsoPrism(
          ctx,
          r,
          b.col + 0.1,
          0.8,
          0.75,
          18,
          0,
          tileW,
          tileH,
          offset,
          {
            top: '#f43f5e',
            left: '#9f1239',
            right: '#e11d48',
            stroke: '#fda4af',
          },
        );
      }
    }

    // 2D. Draw Lane Obstacles (Canal Digital Crates, Highway Autonomous Vehicles, Hyperloop Trains)
    if (lane.type === 'canal') {
      for (const obs of lane.obstacles) {
        const renderBargeAt = (colX: number) => {
          const clampedStart = Math.max(-0.5, colX);
          const clampedEnd = Math.min(GRID_COLS - 0.5, colX + obs.width);
          const visibleWidth = clampedEnd - clampedStart;
          if (visibleWidth <= 0.15) return;

          drawIsoPrism(
            ctx,
            r,
            clampedStart,
            visibleWidth,
            0.78,
            8,
            0,
            tileW,
            tileH,
            offset,
            {
              top: '#1e293b',
              left: '#0f172a',
              right: '#334155',
              stroke: '#38bdf8',
              glow: '#0ea5e9',
            },
          );
        };
        renderBargeAt(obs.x);
        if (obs.x + obs.width > GRID_COLS) {
          renderBargeAt(obs.x - GRID_COLS);
        }
      }
    } else if (lane.type === 'highway') {
      // Sort vehicles by x so lower col draws first (Painter's algorithm)
      const sortedObs = [...lane.obstacles].sort((a, b) => a.x - b.x);
      for (const obs of sortedObs) {
        const renderVehicleAt = (colX: number) => {
          const clampedStart = Math.max(-0.5, colX);
          const clampedEnd = Math.min(GRID_COLS - 0.5, colX + obs.width);
          const visibleWidth = clampedEnd - clampedStart;
          if (visibleWidth <= 0.15) return;

          if (obs.kind === 'semi') {
            // Neon White Cyber-Truck / Autonomous Semi
            drawIsoPrism(
              ctx,
              r,
              clampedStart,
              visibleWidth,
              0.74,
              20,
              0,
              tileW,
              tileH,
              offset,
              {
                top: '#f8fafc',
                left: '#94a3b8',
                right: '#cbd5e1',
                stroke: '#38bdf8',
                glow: '#38bdf8',
              },
            );
          } else if (obs.kind === 'coupe') {
            // Luminescent Magenta Hovercar
            drawIsoPrism(
              ctx,
              r,
              clampedStart,
              visibleWidth,
              0.68,
              13,
              3,
              tileW,
              tileH,
              offset,
              {
                top: '#f0abfc',
                left: '#a21caf',
                right: '#d946ef',
                stroke: '#fae8ff',
                glow: '#d946ef',
              },
            );
          } else {
            // Flying Cyan Transport Shuttle
            drawIsoPrism(
              ctx,
              r,
              clampedStart,
              visibleWidth,
              0.68,
              14,
              7,
              tileW,
              tileH,
              offset,
              {
                top: '#7dd3fc',
                left: '#0369a1',
                right: '#0ea5e9',
                stroke: '#e0f2fe',
                glow: '#38bdf8',
              },
            );
          }
        };
        renderVehicleAt(obs.x);
        if (obs.x + obs.width > GRID_COLS) {
          renderVehicleAt(obs.x - GRID_COLS);
        }
      }
    } else if (lane.type === 'hyperloop') {
      const isWarning = lane.warningTimer >= 2.3 && !lane.trainActive;
      if (isWarning) {
        const centerWarning = projectGridTile(r, 4, tileW, tileH, offset, 14);
        ctx.save();
        ctx.font = '800 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle =
          Math.floor(now / 90) % 2 === 0 ? '#fda4af' : '#f43f5e';
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 10;
        ctx.fillText('▲ HYPERLOOP WARNING ▲', centerWarning.isoX, centerWarning.isoY);
        ctx.restore();
      }

      if (lane.trainActive) {
        // Ultra-high-speed Hyperloop Plasma Train spanning the track
        drawIsoPrism(ctx, r, 0, GRID_COLS - 0.5, 0.72, 22, 2, tileW, tileH, offset, {
          top: '#ffffff',
          left: '#e11d48',
          right: '#38bdf8',
          stroke: '#fda4af',
          glow: '#f43f5e',
        });
      }
    }

    // 2E. Draw Player Roadster & Thruster Particles at its depth layer
    if (r === playerRoundedRow) {
      // Render thruster & spark particles in isometric coordinates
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
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      drawHoveringWhiteRoadster(ctx, eng, tileW, tileH, offset, now);
    }
  }

  // 3. Draw Floating Score / Callout Texts on top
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
