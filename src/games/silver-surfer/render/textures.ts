// Canvas-built PBR textures + asset sprite loading. Ported idea from Neon Dash src/render/textures.js (MIT):
// 5-lane California freeway (albedo, roughness, bump), reflective building facades, wispy clouds, smoke, signs.
import * as THREE from 'three';
import { LANE_COUNT, LANE_WIDTH, SIGN_TEXTS, STARBASE_SIGN_TEXTS } from '../logic/constants';

export const ASSET_BASE = '/assets/silversurfer/slices/';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function finish(c: HTMLCanvasElement, repeat = false, anisotropy = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function finishData(c: HTMLCanvasElement, repeat = false, anisotropy = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeSeeded(seed0: number): () => number {
  let seed = seed0 >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Fast direct-buffer asphalt mineral speckle fill (zero per-grain fillRect/string overhead). */
function fillImageGrain(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed0: number,
  pixelFn: (x: number, y: number, r0: number, r1: number) => [number, number, number],
): void {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  let s = seed0 >>> 0;
  let idx = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const r0 = s / 4294967296;
      s = (s * 1664525 + 1013904223) >>> 0;
      const r1 = s / 4294967296;
      const [r, gr, b] = pixelFn(x, y, r0, r1);
      d[idx] = r;
      d[idx + 1] = gr;
      d[idx + 2] = b;
      d[idx + 3] = 255;
      idx += 4;
    }
  }
  g.putImageData(img, 0, 0);
}

/** Metres of road covered by one vertical repeat of the road texture (one dash period). */
export const ROAD_PERIOD = 12;
export const ROAD_SHOULDER = 0.9;
export const ROAD_TEX_WIDTH_M = LANE_COUNT * LANE_WIDTH + ROAD_SHOULDER * 2;

function buildRoadTexture(night: boolean, compact = false, ultra = false): THREE.CanvasTexture {
  const W = ultra ? 2048 : compact ? 512 : 1024;
  const H = ultra ? 1024 : compact ? 256 : 512;
  const sc = W / 1024;
  const [c, g] = canvas(W, H);
  const pxPerM = W / ROAD_TEX_WIDTH_M;
  const xl = ROAD_SHOULDER * pxPerM;
  const xr = (ROAD_SHOULDER + LANE_COUNT * LANE_WIDTH) * pxPerM;

  // Base road + shoulder fill + mineral aggregate grain in a single direct pixel pass.
  const baseR = night ? 18 : 44;
  const baseG = night ? 25 : 41;
  const baseB = night ? 38 : 47;
  const shR = night ? 14 : 53;
  const shG = night ? 21 : 48;
  const shB = night ? 34 : 56;
  fillImageGrain(g, W, H, night ? 9123 : 4821, (x, _y, r0, r1) => {
    const isShoulder = x < xl || x >= xr;
    let br = isShoulder ? shR : baseR;
    let bg = isShoulder ? shG : baseG;
    let bb = isShoulder ? shB : baseB;
    const speckleChance = ultra ? 0.28 : 0.24;
    if (r0 < speckleChance) {
      if (r1 < 0.45) {
        const delta = Math.round(((night ? 14 : 26) + r1 * 18) * (ultra ? 0.56 : 0.46));
        br += delta;
        bg += delta;
        bb += delta;
      } else if (r1 < 0.85) {
        const delta = Math.round(((night ? 6 : 10) + r1 * 8) * (ultra ? 1.15 : 1));
        br = Math.max(0, br - delta);
        bg = Math.max(0, bg - delta);
        bb = Math.max(0, bb - delta);
      } else {
        br += night ? 10 : 18;
        bg += night ? 14 : 18;
        bb += night ? 18 : 20;
      }
    }
    return [br, bg, bb];
  });

  // Subtle longitudinal tar seal seams along lane joints.
  g.strokeStyle = night ? 'rgba(6,9,16,0.44)' : 'rgba(18,15,20,0.36)';
  g.lineWidth = 2.2 * sc;
  for (let l = 1; l < LANE_COUNT; l++) {
    const jx = (ROAD_SHOULDER + LANE_WIDTH * l) * pxPerM + (l % 2 === 0 ? 4 * sc : -4 * sc);
    g.beginPath();
    g.moveTo(jx, 0);
    g.bezierCurveTo(jx + 5 * sc, H * 0.33, jx - 4 * sc, H * 0.66, jx, H);
    g.stroke();
  }

  if (ultra) {
    // Crisp transverse expansion micro-seams in 4K so high-speed road rush stays hyper-tactile
    g.strokeStyle = night ? 'rgba(6,10,18,0.28)' : 'rgba(16,13,18,0.22)';
    g.lineWidth = 1.6;
    for (const yRatio of [0.22, 0.71]) {
      const sy = Math.round(H * yRatio);
      g.beginPath();
      g.moveTo(xl, sy);
      g.bezierCurveTo(W * 0.35, sy + 2.5, W * 0.68, sy - 2, xr, sy);
      g.stroke();
    }
  }

  // Worn tyre tracks with subtle oil sheen in each lane.
  for (let l = 0; l < LANE_COUNT; l++) {
    const cx = (ROAD_SHOULDER + LANE_WIDTH * (l + 0.5)) * pxPerM;
    for (const dx of [-0.69 * pxPerM, 0.69 * pxPerM]) {
      const grd = g.createLinearGradient(cx + dx - 0.34 * pxPerM, 0, cx + dx + 0.34 * pxPerM, 0);
      const col = night ? '4,8,16' : '15,12,18';
      grd.addColorStop(0, `rgba(${col},0)`);
      grd.addColorStop(0.5, `rgba(${col},0.28)`);
      grd.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grd;
      g.fillRect(cx + dx - 0.34 * pxPerM, 0, 0.68 * pxPerM, H);
    }
  }

  // Shoulder rumble strip indentations.
  const stepY = 26 * sc;
  const barH = 10 * sc;
  g.fillStyle = night ? 'rgba(4,6,12,0.55)' : 'rgba(18,14,18,0.42)';
  for (let y = barH; y < H; y += stepY) {
    g.fillRect(xl * 0.28, y, xl * 0.44, barH);
    g.fillRect(xr + (W - xr) * 0.28, y, (W - xr) * 0.44, barH);
  }

  // Crisp highway paint: solid yellow left edge, solid white right edge, dashed dividers + cat's-eye studs.
  const line = 0.13 * pxPerM;
  g.fillStyle = night ? '#d0b440' : '#f5c528';
  g.fillRect(xl - line / 2, 0, line, H);
  g.fillStyle = night ? '#d8e4f5' : '#f3efe6';
  g.fillRect(xr - line / 2, 0, line, H);

  const dash = (4.4 / ROAD_PERIOD) * H;
  const stud = 6 * sc;
  for (let l = 1; l < LANE_COUNT; l++) {
    const x = (ROAD_SHOULDER + LANE_WIDTH * l) * pxPerM;
    g.fillStyle = night ? '#d8e4f5' : '#f3efe6';
    g.fillRect(x - line / 2, 0, line, dash);
    const studY = dash + (H - dash) * 0.5 - stud * 0.5;
    if (ultra) {
      g.fillStyle = night ? '#273142' : '#4a4642';
      g.fillRect(x - stud * 0.68, studY - 1.5, stud * 1.36, stud + 3);
    }
    g.fillStyle = night ? '#fff3c4' : '#f8f5ea';
    g.fillRect(x - stud * 0.5, studY, stud, stud);
  }
  const t = finish(c, true, ultra ? 16 : compact ? 2 : 8);
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

/** Roughness map for the freeway: polished worn tyre tracks (#52) reflect low sunset/moon highlights. */
export function makeRoadRoughnessTexture(night = false, compact = false, ultra = false): THREE.CanvasTexture {
  const W = ultra ? 1024 : compact ? 256 : 512;
  const H = ultra ? 512 : compact ? 128 : 256;
  const [c, g] = canvas(W, H);
  const pxPerM = W / ROAD_TEX_WIDTH_M;

  fillImageGrain(g, W, H, night ? 7711 : 3399, (_x, _y, r0, r1) => {
    const v = r0 < 0.28 ? 185 + Math.floor(r1 * 55) : 220;
    return [v, v, v];
  });

  // Soft matte-burnished tyre tracks in daylight; deeper wet sheen at night so neon/moon highlights shimmer.
  const trackGray = night ? (ultra ? '62,62,62' : '82,82,82') : ultra ? '136,136,136' : '154,154,154';
  const trackAlpha = night ? (ultra ? 0.68 : 0.58) : ultra ? 0.48 : 0.42;
  for (let l = 0; l < LANE_COUNT; l++) {
    const cx = (ROAD_SHOULDER + LANE_WIDTH * (l + 0.5)) * pxPerM;
    for (const dx of [-0.69 * pxPerM, 0.69 * pxPerM]) {
      const bw = 0.62 * pxPerM;
      const grd = g.createLinearGradient(cx + dx - bw, 0, cx + dx + bw, 0);
      grd.addColorStop(0, `rgba(${trackGray},0)`);
      grd.addColorStop(0.5, `rgba(${trackGray},${trackAlpha})`);
      grd.addColorStop(1, `rgba(${trackGray},0)`);
      g.fillStyle = grd;
      g.fillRect(cx + dx - bw, 0, bw * 2, H);
    }
  }

  // Painted lines slightly glossier (~0.45)
  const xl = ROAD_SHOULDER * pxPerM;
  const xr = (ROAD_SHOULDER + LANE_COUNT * LANE_WIDTH) * pxPerM;
  const line = 0.14 * pxPerM;
  g.fillStyle = '#737373';
  g.fillRect(xl - line / 2, 0, line, H);
  g.fillRect(xr - line / 2, 0, line, H);
  const dash = (4.4 / ROAD_PERIOD) * H;
  for (let l = 1; l < LANE_COUNT; l++) {
    const x = (ROAD_SHOULDER + LANE_WIDTH * l) * pxPerM;
    g.fillRect(x - line / 2, 0, line, dash);
  }

  const t = finishData(c, true, ultra ? 16 : compact ? 2 : 8);
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

/** Fine bump texture for asphalt mineral aggregate and shoulder rumble ridges. */
export function makeRoadBumpTexture(compact = false, ultra = false): THREE.CanvasTexture {
  const W = compact ? 256 : ultra ? 1024 : 512;
  const H = compact ? 128 : ultra ? 512 : 256;
  const sc = W / 512;
  const [c, g] = canvas(W, H);
  const pxPerM = W / ROAD_TEX_WIDTH_M;

  fillImageGrain(g, W, H, 6412, (_x, _y, r0, r1) => {
    const v = r0 < 0.24 ? 90 + Math.floor(r1 * 85) : 128;
    return [v, v, v];
  });
  const xl = ROAD_SHOULDER * pxPerM;
  const xr = (ROAD_SHOULDER + LANE_COUNT * LANE_WIDTH) * pxPerM;
  g.fillStyle = '#383838';
  const stepY = compact ? 7 : Math.round(13 * sc);
  const barH = compact ? 3 : Math.round(5 * sc);
  for (let y = barH; y < H; y += stepY) {
    g.fillRect(xl * 0.28, y, xl * 0.44, barH);
    g.fillRect(xr + (W - xr) * 0.28, y, (W - xr) * 0.44, barH);
  }
  const t = finishData(c, true, compact ? 2 : ultra ? 16 : 8);
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

/** Straight 5-lane freeway: speckled asphalt, solid yellow left edge, solid white right edge, 4 dashed dividers. */
export function makeRoadTexture(compact = false, ultra = false): THREE.CanvasTexture {
  return buildRoadTexture(false, compact, ultra);
}

/** Night-mode 5-lane freeway matching 05_environment_night.png. */
export function makeNightRoadTexture(compact = false, ultra = false): THREE.CanvasTexture {
  return buildRoadTexture(true, compact, ultra);
}

function buildGroundTexture(night: boolean, compact = false): THREE.CanvasTexture {
  const S = compact ? 128 : 256;
  const [c, g] = canvas(S, S);
  const br = night ? 20 : 183;
  const bg = night ? 28 : 142;
  const bb = night ? 46 : 102;
  fillImageGrain(g, S, S, night ? 881 : 517, (_x, _y, r0, r1) => {
    if (r0 > 0.22) return [br, bg, bb];
    if (night) {
      return r1 < 0.5 ? [14, 21, 36] : [26, 36, 58];
    }
    return r1 < 0.34 ? [155, 126, 84] : r1 < 0.68 ? [204, 160, 118] : [138, 110, 84];
  });
  return finish(c, true, compact ? 2 : 8);
}

/** Dusty roadside verge (tan / olive). */
export function makeGroundTexture(compact = false): THREE.CanvasTexture {
  return buildGroundTexture(false, compact);
}

/** Night-mode moonlit roadside verge. */
export function makeNightGroundTexture(compact = false): THREE.CanvasTexture {
  return buildGroundTexture(true, compact);
}

export interface WindowFacadeVariant {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  metalness: THREE.CanvasTexture;
}

function buildFacadeVariant(variant: number, compact = false): WindowFacadeVariant {
  const S = compact ? 128 : 256;
  const aniso = compact ? 2 : 8;
  const scale = compact ? 0.5 : 1;
  const [c, g] = canvas(S, S);
  const [ce, ge] = canvas(S, S);
  const [cr, gr] = canvas(S, S);
  const [cm, gm] = canvas(S, S);

  // Masonry base: bright neutral white for tinting, unlit emissive, rough matte concrete, 0 metalness
  g.fillStyle = '#f4f0eb';
  g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000000';
  ge.fillRect(0, 0, S, S);
  gr.fillStyle = '#e2e2e2';
  gr.fillRect(0, 0, S, S);
  gm.fillStyle = '#000000';
  gm.fillRect(0, 0, S, S);

  const rnd = makeSeeded((variant + 1) * 977);
  // Subtle concrete panel grain
  const grainCount = compact ? 120 : 600;
  for (let i = 0; i < grainCount; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.04)';
    g.fillRect(rnd() * S, rnd() * S, 4 * scale, 4 * scale);
  }

  const paintWindow = (px: number, py: number, w: number, h: number, lit: boolean, warmTint: boolean) => {
    // Deep recessed sill & frame
    g.fillStyle = 'rgba(18,14,22,0.38)';
    g.fillRect(px - 2 * scale, py - 2 * scale, w + 4 * scale, h + 5 * scale);
    // Glass pane: glossy dark reflection if unlit, warm interior glow if lit
    const paneGrd = g.createLinearGradient(px, py, px, py + h);
    if (lit) {
      paneGrd.addColorStop(0, warmTint ? '#ffe7aa' : '#ffd588');
      paneGrd.addColorStop(1, warmTint ? '#f5b868' : '#e69f54');
    } else {
      paneGrd.addColorStop(0, '#3e4a62');
      paneGrd.addColorStop(1, '#262d3d');
    }
    g.fillStyle = paneGrd;
    g.fillRect(px, py, w, h);

    // Subtle vertical mullion highlight
    if (w > 22 * scale) {
      g.fillStyle = 'rgba(20,22,30,0.35)';
      g.fillRect(px + w * 0.5 - scale, py, 2 * scale, h);
    }

    if (lit) {
      ge.fillStyle = warmTint ? '#ffd070' : '#ffab4c';
      ge.fillRect(px, py, w, h);
    }

    // Glass PBR masks: smooth & reflective
    gr.fillStyle = '#181818';
    gr.fillRect(px, py, w, h);
    gm.fillStyle = '#a0a0a0';
    gm.fillRect(px, py, w, h);
  };

  if (variant % 4 === 0) {
    // Architectural grid with precast spandrel ledges
    const cols = 3;
    const rows = 4;
    const cw = S / cols;
    const ch = S / rows;
    for (let y = 0; y < rows; y++) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(0, y * ch + ch - 4 * scale, S, 4 * scale);
      for (let x = 0; x < cols; x++) {
        paintWindow(x * cw + cw * 0.2, y * ch + ch * 0.2, cw * 0.6, ch * 0.54, rnd() < 0.46, rnd() < 0.5);
      }
    }
  } else if (variant % 4 === 1) {
    // Tall mid-rise loft vertical glass bays
    const cols = 4;
    const rows = 3;
    const cw = S / cols;
    const ch = S / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        paintWindow(x * cw + cw * 0.2, y * ch + ch * 0.14, cw * 0.6, ch * 0.72, rnd() < 0.42, rnd() < 0.55);
      }
    }
  } else if (variant % 4 === 2) {
    // Horizontal office curtain-wall glass bands with mullions
    const rows = 5;
    const ch = S / rows;
    for (let y = 0; y < rows; y++) {
      const py = y * ch + ch * 0.24;
      const h = ch * 0.5;
      for (let seg = 0; seg < 4; seg++) {
        paintWindow(seg * (S / 4) + 6 * scale, py, S / 4 - 10 * scale, h, rnd() < 0.52, rnd() < 0.45);
      }
      g.fillStyle = 'rgba(20,12,20,0.16)';
      g.fillRect(0, py + h + 2 * scale, S, 3 * scale);
    }
  } else {
    // Paired apartment windows with subtle floor spandrel bands
    const cols = 4;
    const rows = 4;
    const cw = S / cols;
    const ch = S / rows;
    for (let y = 0; y < rows; y++) {
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(0, y * ch + ch * 0.86, S, 3 * scale);
      for (let x = 0; x < cols; x++) {
        paintWindow(x * cw + cw * 0.18, y * ch + ch * 0.18, cw * 0.64, ch * 0.52, rnd() < 0.44, rnd() < 0.5);
      }
    }
  }

  return {
    map: finish(c, true, aniso),
    emissive: finish(ce, true, aniso),
    roughness: finishData(cr, true, aniso),
    metalness: finishData(cm, true, aniso),
  };
}

/** Architectural window facade textures with PBR roughness & metalness maps. */
export function makeBuildingWindowVariants(compact = false): WindowFacadeVariant[] {
  const indices = compact ? [0, 1] : [0, 1, 2, 3];
  return indices.map((v) => buildFacadeVariant(v, compact));
}

/** Building facade helper (legacy signature): returns variant 0 [colour map, emissive map]. */
export function makeWindowTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const v = buildFacadeVariant(0);
  return [v.map, v.emissive];
}

/** Skyline tower facade texture with warm horizon atmospheric mist and lit upper windows. */
export function makeSkylineTowerTexture(night: boolean): THREE.CanvasTexture {
  const W = 128;
  const H = 256;
  const [c, g] = canvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  if (night) {
    grd.addColorStop(0, '#182444');
    grd.addColorStop(0.65, '#131d3a');
    grd.addColorStop(1, '#1e2c52');
  } else {
    grd.addColorStop(0, '#b96966');
    grd.addColorStop(0.55, '#d6826b');
    grd.addColorStop(1, '#efa57d');
  }
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);

  const rnd = makeSeeded(night ? 4099 : 2027);
  for (let row = 1; row < 18; row++) {
    const y = (row / 19) * H;
    const fade = 1 - row / 21;
    g.fillStyle = night ? `rgba(12,18,36,${0.25 * fade})` : `rgba(110,48,52,${0.14 * fade})`;
    g.fillRect(0, y, W, 2);
    for (let col = 0; col < 5; col++) {
      if (rnd() < (night ? 0.34 : 0.24) * fade) {
        const wx = 12 + col * 22;
        g.fillStyle = night ? `rgba(255,214,132,${0.88 * fade})` : `rgba(255,224,158,${0.55 * fade})`;
        g.fillRect(wx, y + 4, 10, 6);
      }
    }
  }
  return finish(c, false);
}

/** Soft layered atmospheric cloud sprite texture (replaces low-poly icosahedrons). */
export function makeCloudTexture(compact = false): THREE.CanvasTexture {
  const W = compact ? 256 : 512;
  const H = compact ? 128 : 256;
  const sc = W / 512;
  const [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);

  const puffs: Array<[number, number, number, number]> = [
    [256, 136, 130, 0.42],
    [170, 148, 96, 0.38],
    [342, 146, 102, 0.38],
    [215, 112, 86, 0.42],
    [298, 114, 82, 0.42],
    [118, 162, 66, 0.3],
    [396, 160, 68, 0.3],
  ];
  for (const [x0, y0, r0, alpha] of puffs) {
    const x = x0 * sc;
    const y = y0 * sc;
    const r = r0 * sc;
    const grd = g.createRadialGradient(x, y - r * 0.16, r * 0.1, x, y, r);
    grd.addColorStop(0, `rgba(255,252,248,${alpha})`);
    grd.addColorStop(0.55, `rgba(255,244,238,${alpha * 0.55})`);
    grd.addColorStop(1, 'rgba(255,240,234,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c, false, compact ? 2 : 8);
}

/** Soft radial smoke/vapor particle texture for cold-gas thrusters & tyre dust. */
export function makeSmokeTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, g] = canvas(S, S);
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,0.92)');
  grd.addColorStop(0.38, 'rgba(240,248,255,0.52)');
  grd.addColorStop(0.75, 'rgba(220,235,255,0.16)');
  grd.addColorStop(1, 'rgba(220,235,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return finish(c, false);
}

function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, size: number, dir: 'up' | 'down'): void {
  g.save();
  g.translate(x, y);
  if (dir === 'down') g.rotate(Math.PI);
  g.fillStyle = '#ffffff';
  g.beginPath();
  const s = size;
  g.moveTo(0, -s * 0.5);
  g.lineTo(s * 0.42, -s * 0.05);
  g.lineTo(s * 0.14, -s * 0.05);
  g.lineTo(s * 0.14, s * 0.5);
  g.lineTo(-s * 0.14, s * 0.5);
  g.lineTo(-s * 0.14, -s * 0.05);
  g.lineTo(-s * 0.42, -s * 0.05);
  g.closePath();
  g.fill();
  g.restore();
}

function renderSignCanvas(
  spec: { line1: string; line2: string; arrow: 'up' | 'down' | null },
  bg: string,
  accent?: string,
  compact = false,
): THREE.CanvasTexture {
  const W = 1024;
  const H = 400;
  const CW = compact ? 512 : W;
  const CH = compact ? 200 : H;
  const [c, g] = canvas(CW, CH);
  if (compact) g.scale(0.5, 0.5);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  if (accent) {
    g.fillStyle = accent;
    g.fillRect(26, 26, W - 52, 16);
  }
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (text: string, max: number, px: number) => {
    let size = px;
    g.font = `700 ${size}px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif`;
    while (g.measureText(text).width > max && size > 40) {
      size -= 4;
      g.font = `700 ${size}px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif`;
    }
    return size;
  };
  fit(spec.line1, W - 150, 102);
  g.fillText(spec.line1, W / 2, H * 0.30);
  const s2 = fit(spec.line2, W - (spec.arrow ? 280 : 150), 90);
  const w2 = g.measureText(spec.line2).width;
  const shift = spec.arrow ? -s2 * 0.45 : 0;
  g.fillText(spec.line2, W / 2 + shift, H * 0.63);
  if (spec.arrow) drawArrow(g, W / 2 + shift + w2 / 2 + s2 * 0.75, H * 0.63, s2 * 1.0, spec.arrow);

  // Crisp high-contrast bottom clearance micro-stripe centered near the bottom edge
  const stripeH = 34;
  const stripeY = H - 58;
  g.fillStyle = '#11141c';
  g.fillRect(40, stripeY, W - 80, stripeH);
  g.fillStyle = '#f59e0b';
  g.fillRect(40, stripeY, W - 80, 4);
  g.fillRect(W / 2 - 178, stripeY + 4, 356, stripeH - 4);
  g.fillStyle = '#141413';
  g.font = '800 22px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';
  g.fillText('CLEARANCE 7.8M', W / 2, stripeY + stripeH / 2 + 2);

  g.strokeStyle = '#f4f4ee';
  g.lineWidth = 12;
  g.beginPath();
  g.roundRect(14, 14, W - 28, H - 28, 26);
  g.stroke();
  return finish(c, false, compact ? 2 : 8);
}

/** Green overhead freeway sign, text verbatim, arrow drawn in code. */
export function makeSignTexture(index: number, compact = false): THREE.CanvasTexture {
  return renderSignCanvas(SIGN_TEXTS[index], '#1d6b3c', undefined, compact);
}

/** Spaceport editorial carbon overhead gantry sign for Starbase Highway 4. */
export function makeStarbaseSignTexture(index: number, compact = false): THREE.CanvasTexture {
  return renderSignCanvas(STARBASE_SIGN_TEXTS[index % STARBASE_SIGN_TEXTS.length], '#181c26', '#D95338', compact);
}

/** Soft neutral dark contact drop shadow under cars (no blue tint). */
export function makeShadowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grd.addColorStop(0, 'rgba(6,8,12,0.82)');
  grd.addColorStop(0.55, 'rgba(8,10,14,0.48)');
  grd.addColorStop(1, 'rgba(8,10,14,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return finish(c);
}

/** High-contrast open launch-ramp surface texture with bold upward yellow chevrons and hazard rails. */
export function makeRampChevronTexture(compact = false): THREE.CanvasTexture {
  const W = compact ? 256 : 512;
  const H = compact ? 512 : 1024;
  const sc = W / 512;
  const [c, g] = canvas(W, H);
  // Textured non-slip dark steel deck (direct pixel pass)
  fillImageGrain(g, W, H, 4242, (_x, _y, r0, r1) => {
    if (r0 > 0.25) return [27, 30, 36];
    const v = 24 + Math.floor(r1 * 24);
    return [v, v + 2, v + 6];
  });

  // Hazard yellow-and-black striped side edge curbs
  const edgeW = Math.round(42 * sc);
  g.fillStyle = '#facc15';
  g.fillRect(0, 0, edgeW, H);
  g.fillRect(W - edgeW, 0, edgeW, H);
  g.fillStyle = '#121318';
  const step = 64 * sc;
  for (let y = -edgeW; y < H + edgeW; y += step) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(edgeW, y + 32 * sc);
    g.lineTo(edgeW, y + 60 * sc);
    g.lineTo(0, y + 28 * sc);
    g.closePath();
    g.fill();

    g.beginPath();
    g.moveTo(W - edgeW, y + 32 * sc);
    g.lineTo(W, y);
    g.lineTo(W, y + 28 * sc);
    g.lineTo(W - edgeW, y + 60 * sc);
    g.closePath();
    g.fill();
  }

  // Bold repeating upward drive-on chevrons pointing toward y = 0 (-Z / top of ramp)
  for (let i = 0; i < 6; i++) {
    const cy = (96 + i * 145) * sc;
    g.strokeStyle = i % 2 === 0 ? '#ffd028' : '#ffb418';
    g.lineWidth = 34 * sc;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(96 * sc, cy + 56 * sc);
    g.lineTo(W / 2, cy - 30 * sc);
    g.lineTo(W - 96 * sc, cy + 56 * sc);
    g.stroke();
  }

  // High-contrast entry label near the bottom entrance
  g.fillStyle = '#ffe066';
  g.font = `900 ${Math.round(54 * sc)}px "Plus Jakarta Sans", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('RAMP ▲', W / 2, H - 54 * sc);

  return finish(c, false, compact ? 2 : 8);
}

/** Additive glow (sun halo, thruster glow, 2x disc glow). */
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return finish(c);
}

export interface Cropped {
  tex: THREE.CanvasTexture;
  aspect: number; // height / width of the cropped image
}

/**
 * Load a cut-out PNG, crop it to its opaque bounding box (drops the empty margins and the
 * 1 px light fringe), optionally keep only the top `keepTop` fraction of the crop.
 */
export function loadCropped(file: string, opts: { keepTop?: number; erodeWhite?: boolean } = {}): Promise<Cropped> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const [c, g] = canvas(img.width, img.height);
      g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, img.width, img.height);
      const d = data.data;
      let minX = img.width, minY = img.height, maxX = 0, maxY = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const i = (y * img.width + x) * 4;
          const a = d[i + 3];
          if (opts.erodeWhite && a > 0 && d[i] > 238 && d[i + 1] > 238 && d[i + 2] > 238) {
            d[i + 3] = 0;
            continue;
          }
          if (a > 40) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      g.putImageData(data, 0, 0);
      if (maxX <= minX || maxY <= minY) {
        minX = 0; minY = 0; maxX = img.width - 1; maxY = img.height - 1;
      }
      const cw = maxX - minX + 1;
      const chFull = maxY - minY + 1;
      const ch = Math.round(chFull * (opts.keepTop ?? 1));
      const [out, og] = canvas(cw, ch);
      og.drawImage(c, minX, minY, cw, ch, 0, 0, cw, ch);
      const tex = finish(out);
      resolve({ tex, aspect: ch / cw });
    };
    img.onerror = () => reject(new Error(`Failed to load ${file}`));
    img.src = ASSET_BASE + file;
  });
}

/** Flat gold disc with a centered crisp white lightning bolt. */
export function makeBoltDiscTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  const cx = S / 2;
  const cy = S / 2;
  const r = S * 0.47;

  const grad = g.createRadialGradient(cx - 24, cy - 28, 18, cx, cy, r);
  grad.addColorStop(0, '#ffe875');
  grad.addColorStop(0.65, '#ffbf24');
  grad.addColorStop(1, '#de8d08');

  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();

  g.lineWidth = 10;
  g.strokeStyle = '#fff3aa';
  g.stroke();

  g.save();
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(130, 70, 0, 0.45)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  g.beginPath();
  g.moveTo(cx + 16, cy - 84);
  g.lineTo(cx - 46, cy + 8);
  g.lineTo(cx + 2, cy + 8);
  g.lineTo(cx - 18, cy + 84);
  g.lineTo(cx + 48, cy - 10);
  g.lineTo(cx - 2, cy - 10);
  g.closePath();
  g.fill();
  g.restore();

  return finish(c, false);
}

/** Floating purple 2x multiplier disc artwork. */
export function make2xDiscTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  const cx = S / 2;
  const cy = S / 2;

  // Fill full canvas before masking so edge texels never interpolate against transparent black
  const grad = g.createRadialGradient(cx - 18, cy - 22, 14, cx, cy, S * 0.49);
  grad.addColorStop(0, '#e3b5ff');
  grad.addColorStop(0.55, '#9333ea');
  grad.addColorStop(0.88, '#6b21a8');
  grad.addColorStop(1, '#581c87');

  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  g.beginPath();
  g.arc(cx, cy, S * 0.415, 0, Math.PI * 2);
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(245, 218, 255, 0.92)';
  g.stroke();

  g.save();
  g.font = '900 110px "Inter", system-ui, -apple-system, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = '#3b0764';
  g.strokeText('2x', cx, cy + 5);
  g.fillStyle = '#ffffff';
  g.fillText('2x', cx, cy + 5);
  g.restore();

  // Smooth circular radial vignette alpha edge so translucent medallion has no square edge artifacts
  g.save();
  g.globalCompositeOperation = 'destination-in';
  const mask = g.createRadialGradient(cx, cy, S * 0.34, cx, cy, S * 0.485);
  mask.addColorStop(0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.72, 'rgba(255,255,255,0.88)');
  mask.addColorStop(0.92, 'rgba(255,255,255,0.32)');
  mask.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = mask;
  g.fillRect(0, 0, S, S);
  g.restore();

  return finish(c, false);
}

/** Diagonal safety/taxi stripe texture for rear bumpers & taxi trim. */
export function makeChevronTexture(c1 = '#1f232a', c2 = '#f3b724'): THREE.CanvasTexture {
  const W = 128;
  const H = 32;
  const [c, g] = canvas(W, H);
  g.fillStyle = c1;
  g.fillRect(0, 0, W, H);
  g.fillStyle = c2;
  for (let x = -H; x < W + H; x += 24) {
    g.beginPath();
    g.moveTo(x, H);
    g.lineTo(x + 12, H);
    g.lineTo(x + 28, 0);
    g.lineTo(x + 16, 0);
    g.closePath();
    g.fill();
  }
  return finish(c, true);
}

const BILLBOARD_SPECS = [
  { bg1: '#f06449', bg2: '#f7a25a', title: 'SKYWAY GT', sub: 'TRAFFIC IS BELOW YOU' },
  { bg1: '#233b5d', bg2: '#3b6796', title: 'GOLDEN HOUR', sub: 'KEEP HOLDING SPACE' },
  { bg1: '#1d6b5e', bg2: '#39a385', title: 'TURBO AIR', sub: 'ZERO EMISSIONS • MAX ALTITUDE' },
  { bg1: '#8c2f63', bg2: '#d95b7a', title: 'SUNSET BLVD', sub: 'EXIT TO THE CLOUDS' },
];

/** Roadside golden-hour highway billboard graphic. */
export function makeBillboardTexture(variant: number, compact = false): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const CW = compact ? 256 : W;
  const CH = compact ? 128 : H;
  const [c, g] = canvas(CW, CH);
  if (compact) g.scale(0.5, 0.5);
  const spec = BILLBOARD_SPECS[Math.abs(variant) % BILLBOARD_SPECS.length];
  const grd = g.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, spec.bg1);
  grd.addColorStop(1, spec.bg2);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#fff3d8';
  g.lineWidth = 10;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.beginPath();
  g.arc(W * 0.84, H * 0.28, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 54px "Plus Jakarta Sans", Arial, sans-serif';
  g.fillText(spec.title, W / 2, H * 0.42);
  g.fillStyle = '#fff1c9';
  g.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
  g.fillText(spec.sub, W / 2, H * 0.72);
  return finish(c, false, compact ? 2 : 8);
}

const STARBASE_BILLBOARD_SPECS = [
  { bg1: '#141720', bg2: '#232838', title: 'STARBASE TX', sub: 'ORBITAL LAUNCH COMPLEX • BOCA CHICA' },
  { bg1: '#1b1d28', bg2: '#3b2434', title: 'MECHAZILLA', sub: 'CHOPSTICK CATCH CORRIDOR' },
  { bg1: '#181818', bg2: '#3a221c', title: 'ROADSTER 2026', sub: 'SPACEX COLD-GAS THRUSTERS' },
  { bg1: '#161b2a', bg2: '#263452', title: 'WATCH THE SKY', sub: 'STARSHIP BELLYFLOP RE-ENTRY' },
];

/** Illuminated Starbase corridor roadside billboard graphic. */
export function makeStarbaseBillboardTexture(variant: number, compact = false): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const CW = compact ? 256 : W;
  const CH = compact ? 128 : H;
  const [c, g] = canvas(CW, CH);
  if (compact) g.scale(0.5, 0.5);
  const spec = STARBASE_BILLBOARD_SPECS[Math.abs(variant) % STARBASE_BILLBOARD_SPECS.length];
  const grd = g.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, spec.bg1);
  grd.addColorStop(1, spec.bg2);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#D95338';
  g.fillRect(14, 14, W - 28, 10);
  g.strokeStyle = '#e5e7eb';
  g.lineWidth = 6;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = '#faf9f5';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 50px "Plus Jakarta Sans", Arial, sans-serif';
  g.fillText(spec.title, W / 2, H * 0.44);
  g.fillStyle = '#93c5fd';
  g.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  g.fillText(spec.sub, W / 2, H * 0.72);
  return finish(c, false, compact ? 2 : 8);
}

/** Boca Chica Gulf coastal tidal flats & spaceport gravel earth for the Starbase biome. */
export function makeStarbaseGroundTexture(night = false, compact = false): THREE.CanvasTexture {
  const S = compact ? 128 : 256;
  const [c, g] = canvas(S, S);
  const br = night ? 20 : 122;
  const bg = night ? 26 : 107;
  const bb = night ? 38 : 72;
  fillImageGrain(g, S, S, night ? 992 : 661, (_x, _y, r0, r1) => {
    if (r0 > 0.28) return [br, bg, bb];
    if (night) {
      return r1 < 0.5 ? [14, 18, 28] : [28, 36, 52];
    }
    return r1 < 0.36 ? [104, 88, 56] : r1 < 0.72 ? [142, 122, 82] : [92, 84, 52];
  });
  return finish(c, true, compact ? 2 : 8);
}

/** Electric lavender-violet & warm amber pad launch/landing glow sprite texture. */
export function makeRaptorGlowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,238,255,0.95)');
  grd.addColorStop(0.28, 'rgba(216,162,255,0.68)');
  grd.addColorStop(0.58, 'rgba(249,138,56,0.28)');
  grd.addColorStop(1, 'rgba(249,138,56,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return finish(c);
}

/** Soft crimson-red LED lightbar halo sprite for zero-postprocess mobile glow. */
export function makeTailGlowTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 64;
  const [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(1, 0.25);
  const grd = g.createRadialGradient(0, 0, 8, 0, 0, W * 0.48);
  grd.addColorStop(0, 'rgba(255,48,48,0.92)');
  grd.addColorStop(0.38, 'rgba(255,32,36,0.52)');
  grd.addColorStop(0.72, 'rgba(255,20,30,0.16)');
  grd.addColorStop(1, 'rgba(255,20,30,0)');
  g.fillStyle = grd;
  g.fillRect(-W / 2, -(H * 4) / 2, W, H * 4);
  g.restore();
  return finish(c, false);
}

/** Twin softly feathered warm-white conic headlight beams for night/dusk asphalt illumination. */
export function makeHeadlightBeamTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  for (const bx of [S * 0.38, S * 0.62]) {
    g.save();
    g.translate(bx, S * 0.68);
    g.scale(0.32, 0.92);
    const r = S * 0.66;
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grd.addColorStop(0, 'rgba(240,246,255,0.34)');
    grd.addColorStop(0.45, 'rgba(225,238,255,0.14)');
    grd.addColorStop(1, 'rgba(210,230,255,0)');
    g.fillStyle = grd;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.restore();
  }
  g.save();
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, S, 0, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.14, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade;
  g.fillRect(0, 0, S, S);
  g.restore();
  return finish(c, false);
}
