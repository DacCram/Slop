// Canvas-built textures + asset sprite loading. Ported idea from Neon Dash src/render/textures.js (MIT):
// neon panels -> 5-lane freeway, sunset building windows, green overhead signs (arrows drawn in code).
import * as THREE from 'three';
import { LANE_COUNT, LANE_WIDTH, SIGN_TEXTS } from '../logic/constants';

export const ASSET_BASE = '/assets/silversurfer/slices/';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function finish(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Metres of road covered by one vertical repeat of the road texture (one dash period). */
export const ROAD_PERIOD = 12;
export const ROAD_SHOULDER = 0.9;
export const ROAD_TEX_WIDTH_M = LANE_COUNT * LANE_WIDTH + ROAD_SHOULDER * 2;

/** Straight 5-lane freeway: solid yellow left edge, solid white right edge, 4 dashed dividers. */
export function makeRoadTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const [c, g] = canvas(W, H);
  const pxPerM = W / ROAD_TEX_WIDTH_M;
  g.fillStyle = '#3b3a40';
  g.fillRect(0, 0, W, H);
  // Asphalt grain.
  for (let i = 0; i < 9000; i++) {
    const v = 50 + Math.random() * 22;
    g.fillStyle = `rgba(${v},${v - 2},${v + 4},0.5)`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // Slightly darker wheel tracks in each lane.
  for (let l = 0; l < LANE_COUNT; l++) {
    const cx = (ROAD_SHOULDER + LANE_WIDTH * (l + 0.5)) * pxPerM;
    g.fillStyle = 'rgba(20,18,24,0.16)';
    g.fillRect(cx - 0.95 * pxPerM, 0, 0.45 * pxPerM, H);
    g.fillRect(cx + 0.5 * pxPerM, 0, 0.45 * pxPerM, H);
  }
  const line = 0.16 * pxPerM;
  const xl = ROAD_SHOULDER * pxPerM;
  const xr = (ROAD_SHOULDER + LANE_COUNT * LANE_WIDTH) * pxPerM;
  g.fillStyle = '#f2c230';
  g.fillRect(xl - line / 2, 0, line, H);
  g.fillStyle = '#f4f1ea';
  g.fillRect(xr - line / 2, 0, line, H);
  // Dashes: 4.5 m painted, 7.5 m gap per 12 m period.
  const dash = (4.5 / ROAD_PERIOD) * H;
  for (let l = 1; l < LANE_COUNT; l++) {
    const x = (ROAD_SHOULDER + LANE_WIDTH * l) * pxPerM;
    g.fillRect(x - line / 2, 0, line, dash);
  }
  const t = finish(c, true);
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

/** Dusty roadside verge (tan / olive). */
export function makeGroundTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#b98f66';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const r = Math.random();
    g.fillStyle = r < 0.33 ? 'rgba(140,120,70,0.35)' : r < 0.66 ? 'rgba(214,170,128,0.35)' : 'rgba(120,96,74,0.3)';
    g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  return finish(c, true);
}

/** Building facade: one 4x4 block of square windows; returns [colour map, emissive map]. */
export function makeWindowTextures(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const S = 128;
  const [c, g] = canvas(S, S);
  const [ce, ge] = canvas(S, S);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000000';
  ge.fillRect(0, 0, S, S);
  const cell = S / 4;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const lit = Math.random() < 0.45;
      const px = x * cell + cell * 0.25;
      const py = y * cell + cell * 0.22;
      const s = cell * 0.5;
      g.fillStyle = lit ? '#ffd88a' : '#4a3a48';
      g.fillRect(px, py, s, s);
      if (lit) {
        ge.fillStyle = '#ffc860';
        ge.fillRect(px, py, s, s);
      }
    }
  }
  return [finish(c, true), finish(ce, true)];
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

/** Green overhead freeway sign, text verbatim, arrow drawn in code. */
export function makeSignTexture(index: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 400;
  const [c, g] = canvas(W, H);
  const spec = SIGN_TEXTS[index];
  g.fillStyle = '#1d6b3c';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#f4f4ee';
  g.lineWidth = 12;
  g.beginPath();
  g.roundRect(14, 14, W - 28, H - 28, 26);
  g.stroke();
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
  fit(spec.line1, W - 120, 118);
  g.fillText(spec.line1, W / 2, H * 0.33);
  const s2 = fit(spec.line2, W - (spec.arrow ? 260 : 120), 104);
  const w2 = g.measureText(spec.line2).width;
  const shift = spec.arrow ? -s2 * 0.45 : 0;
  g.fillText(spec.line2, W / 2 + shift, H * 0.7);
  if (spec.arrow) drawArrow(g, W / 2 + shift + w2 / 2 + s2 * 0.75, H * 0.7, s2 * 1.05, spec.arrow);
  return finish(c);
}

/** Soft round shadow blob. */
export function makeShadowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(20,10,20,0.62)');
  grd.addColorStop(0.6, 'rgba(20,10,20,0.35)');
  grd.addColorStop(1, 'rgba(20,10,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return finish(c);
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
          // Treat near-white low-saturation pixels at the edge of the cut-out as background.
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
