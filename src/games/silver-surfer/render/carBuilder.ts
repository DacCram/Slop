// Authentic, high-detail 3D car builders for the 2026 Tesla Roadster and full Tesla fleet.
// Every passenger vehicle features conformed painted pillars, roof cant-rails, recessed dark tinted
// side windows, black B/C dividers, door handles, mirrors, sculpted wheel arches, and model-accurate
// front/rear lighting so every car reads cleanly from all 360-degree angles.
//
// Local car frame: +X right, +Y up, -Z = FRONT (direction of travel), +Z = REAR (toward camera).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

let mobileQuality = false;

/** Configure geometry density & shader weight for mobile vs desktop hardware. */
export function setCarBuilderQuality(mobile: boolean): void {
  mobileQuality = mobile;
}

/** Whether mobile quality tier is currently active. */
export function isCarBuilderMobile(): boolean {
  return mobileQuality;
}

function withFullQuality<T>(fn: () => T): T {
  const prev = mobileQuality;
  mobileQuality = false;
  try {
    return fn();
  } finally {
    mobileQuality = prev;
  }
}

// ----------------------------------------------------------------------------- loft & surface math

/** One cross-section keyframe. hw/tw: half width at the beltline / roof. yb/ym/yt: bottom, beltline, top. */
export interface SectionKey {
  z: number;
  hw: number;
  yb: number;
  ym: number;
  yt: number;
  tw: number;
}

interface LoftOpts {
  /** Superellipse exponent below the beltline (higher = boxier). */
  nb?: number;
  /** Superellipse exponent above the beltline. */
  nt?: number;
  sections?: number;
  points?: number;
  /** Angular range for open bands (radians, profile angle: -PI/2 = bottom centre, 0 = right beltline). */
  theta0?: number;
  theta1?: number;
  closed?: boolean;
  /** Uniform outward offset (metres) along the section normal-ish direction (for overlay bands). */
  inflate?: number;
  caps?: boolean;
  z0?: number;
  z1?: number;
  /** Semicircular wheel-well cutouts recessed inward along ±X so tires sit inside true arches. */
  wheelWells?: Array<{ z: number; y: number; r: number }>;
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

const KEYS: Array<keyof Omit<SectionKey, 'z'>> = ['hw', 'yb', 'ym', 'yt', 'tw'];

export function sampleKeys(keys: SectionKey[], z: number): SectionKey {
  if (z <= keys[0].z) return { ...keys[0], z };
  const last = keys[keys.length - 1];
  if (z >= last.z) return { ...last, z };
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1].z) i++;
  const a = keys[Math.max(0, i - 1)];
  const b = keys[i];
  const c = keys[i + 1];
  const d = keys[Math.min(keys.length - 1, i + 2)];
  const t = (z - b.z) / Math.max(1e-6, c.z - b.z);
  const out = { z } as SectionKey;
  for (const k of KEYS) out[k] = catmull(a[k], b[k], c[k], d[k], t);
  out.hw = Math.max(0.02, out.hw);
  out.tw = Math.max(0.02, Math.min(out.tw, out.hw * 1.05));
  out.ym = Math.max(out.yb + 0.01, out.ym);
  out.yt = Math.max(out.ym + 0.01, out.yt);
  return out;
}

const spow = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);

function profilePoint(s: SectionKey, theta: number, nb: number, nt: number, inflate: number): [number, number] {
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  let x: number;
  let y: number;
  if (sn < 0) {
    x = s.hw * spow(c, 2 / nb);
    y = s.ym + (s.ym - s.yb) * spow(sn, 2 / nb);
  } else {
    const w = s.hw + (s.tw - s.hw) * Math.pow(sn, 0.85);
    x = w * spow(c, 2 / nt);
    y = s.ym + (s.yt - s.ym) * spow(sn, 2 / nt);
  }
  if (inflate) {
    x += Math.sign(x || c) * inflate * Math.abs(c);
    y += inflate * sn;
  }
  return [x, y];
}

/** Exact +X surface coordinate of a lofted body at (z, y). */
export function surfaceXAt(keys: SectionKey[], z: number, y: number, nb: number, nt: number): number {
  const s = sampleKeys(keys, z);
  if (y >= s.ym) {
    const denom = Math.max(1e-4, s.yt - s.ym);
    const u = Math.max(0, Math.min(1, (y - s.ym) / denom));
    const sn = Math.pow(u, nt / 2);
    const c = Math.sqrt(Math.max(0, 1 - sn * sn));
    const w = s.hw + (s.tw - s.hw) * Math.pow(sn, 0.85);
    return w * Math.pow(c, 2 / nt);
  }
  const denom = Math.max(1e-4, s.ym - s.yb);
  const u = Math.max(0, Math.min(1, (s.ym - y) / denom));
  const sn = Math.pow(u, nb / 2);
  const c = Math.sqrt(Math.max(0, 1 - sn * sn));
  return s.hw * Math.pow(c, 2 / nb);
}

/** Build a smooth lofted body from keyframed superellipse sections. */
export function loftGeometry(keys: SectionKey[], opts: LoftOpts = {}): THREE.BufferGeometry {
  const nb = opts.nb ?? 4;
  const nt = opts.nt ?? 2.6;
  const rawS = opts.sections ?? 44;
  const closed = opts.closed ?? true;
  const rawP = opts.points ?? 40;
  const S = mobileQuality ? Math.max(22, Math.round(rawS * 0.62)) : rawS;
  const P = mobileQuality ? Math.max(20, Math.round(rawP * 0.68)) : rawP;
  const th0 = closed ? -Math.PI / 2 : opts.theta0 ?? -Math.PI / 2;
  const th1 = closed ? Math.PI * 1.5 : opts.theta1 ?? Math.PI * 1.5;
  const inflate = opts.inflate ?? 0;
  const z0 = opts.z0 ?? keys[0].z;
  const z1 = opts.z1 ?? keys[keys.length - 1].z;
  const ring = closed ? P : P + 1;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sects: SectionKey[] = [];
  const wells = opts.wheelWells;
  for (let i = 0; i <= S; i++) {
    const t = wells ? i / S : 0.5 - 0.5 * Math.cos((i / S) * Math.PI);
    const z = z0 + (z1 - z0) * t;
    const s = sampleKeys(keys, z);
    sects.push(s);
    for (let j = 0; j < ring; j++) {
      const th = th0 + ((th1 - th0) * j) / P;
      let [x, y] = profilePoint(s, th, nb, nt, inflate);
      if (wells && y < s.ym - 0.05 && Math.abs(x) > s.hw * 0.72) {
        for (const w of wells) {
          const dz = z - w.z;
          const wellTop = Math.min(w.y + w.r * 0.86, s.ym - 0.06);
          const dy = Math.max(0, y - w.y);
          const dist = Math.hypot(dz, dy);
          if (Math.abs(dz) < w.r && y < wellTop && dist < w.r) {
            const u = Math.max(0, Math.min(1, (w.r - dist) / 0.14));
            const blend = u * u * (3 - 2 * u);
            const maxX = s.hw * 0.85;
            if (Math.abs(x) > maxX) {
              x = Math.sign(x) * (Math.abs(x) + (maxX - Math.abs(x)) * blend);
            }
          }
        }
      }
      pos.push(x, y, z);
      uv.push(j / P, t);
    }
  }
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < P; j++) {
      const a = i * ring + j;
      const b = i * ring + ((j + 1) % ring);
      const c = (i + 1) * ring + j;
      const d = (i + 1) * ring + ((j + 1) % ring);
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  if (closed && (opts.caps ?? true)) {
    for (const end of [0, S]) {
      const s = sects[end];
      const base = pos.length / 3;
      let cy = 0;
      for (let j = 0; j < P; j++) cy += pos[(end * ring + j) * 3 + 1];
      cy /= P;
      pos.push(0, cy, s.z);
      uv.push(0.5, end === 0 ? 0 : 1);
      for (let j = 0; j < P; j++) {
        const k = (end * ring + j) * 3;
        pos.push(pos[k], pos[k + 1], pos[k + 2]);
        uv.push(j / P, end === 0 ? 0 : 1);
      }
      for (let j = 0; j < P; j++) {
        const a = base + 1 + j;
        const b = base + 1 + ((j + 1) % P);
        if (end === 0) idx.push(base, a, b);
        else idx.push(base, b, a);
      }
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  ensureOutward(geo);
  return geo;
}

/**
 * Watertight 3D shell band that hugs `keys` with variable angular span (theta0(u)..theta1(u))
 * and real solid thickness (outerInf - innerInf). Used for painted A/C pillars, roof cant-rails,
 * black B/C window dividers, window beltline trim, and lower carbon rockers.
 */
export function buildSolidBand(
  keys: SectionKey[],
  nb: number,
  nt: number,
  z0: number,
  z1: number,
  theta0Fn: (u: number) => number,
  theta1Fn: (u: number) => number,
  innerInf: number,
  outerInf: number,
  rawSections = 28,
  rawArcPts = 7,
  side: 1 | -1 = 1,
): THREE.BufferGeometry {
  const sections = mobileQuality ? Math.max(8, Math.round(rawSections * 0.48)) : rawSections;
  const arcPts = mobileQuality ? Math.max(3, Math.round(rawArcPts * 0.55)) : rawArcPts;
  const ring = (arcPts + 1) * 2; // closed cross-section loop: outer [0..arcPts], inner reverse [0..arcPts]
  const pos: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= sections; i++) {
    const u = i / sections;
    const z = z0 + (z1 - z0) * u;
    const s = sampleKeys(keys, z);
    const thA = theta0Fn(u);
    const thB = theta1Fn(u);
    for (let j = 0; j <= arcPts; j++) {
      const th = thA + ((thB - thA) * j) / arcPts;
      const [px, py] = profilePoint(s, th, nb, nt, outerInf);
      pos.push(side * px, py, z);
    }
    for (let j = arcPts; j >= 0; j--) {
      const th = thA + ((thB - thA) * j) / arcPts;
      const [px, py] = profilePoint(s, th, nb, nt, innerInf);
      pos.push(side * px, py, z);
    }
  }

  for (let i = 0; i < sections; i++) {
    for (let j = 0; j < ring; j++) {
      const jn = (j + 1) % ring;
      const a = i * ring + j;
      const b = i * ring + jn;
      const c = (i + 1) * ring + j;
      const d = (i + 1) * ring + jn;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  // End caps
  for (const end of [0, sections]) {
    const base = pos.length / 3;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < ring; j++) {
      const k = (end * ring + j) * 3;
      cx += pos[k];
      cy += pos[k + 1];
      cz += pos[k + 2];
    }
    pos.push(cx / ring, cy / ring, cz / ring);
    for (let j = 0; j < ring; j++) {
      const k = (end * ring + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
    }
    for (let j = 0; j < ring; j++) {
      const a = base + 1 + j;
      const b = base + 1 + ((j + 1) % ring);
      const frontFlip = (end === 0) !== (side > 0);
      if (frontFlip) idx.push(base, a, b);
      else idx.push(base, b, a);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Flip winding if the computed normals point inward (checked on the right-most vertex). */
function ensureOutward(geo: THREE.BufferGeometry): void {
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = geo.getAttribute('normal') as THREE.BufferAttribute;
  let best = 0;
  for (let i = 1; i < p.count; i++) if (p.getX(i) > p.getX(best)) best = i;
  if (n.getX(best) >= 0) return;
  const index = geo.getIndex()!;
  const arr = index.array as Uint16Array | Uint32Array;
  for (let i = 0; i < arr.length; i += 3) {
    const t = arr[i + 1];
    arr[i + 1] = arr[i + 2];
    arr[i + 2] = t;
  }
  index.needsUpdate = true;
  geo.computeVertexNormals();
}

// ----------------------------------------------------------------------------- materials & geometry pooling

const matCache = new Map<string, THREE.Material>();

function cachedMat<T extends THREE.Material>(key: string, make: () => T): T {
  const hit = matCache.get(key);
  if (hit) return hit as T;
  const mat = make();
  mat.userData.shared = true;
  matCache.set(key, mat);
  return mat;
}

export function paintMat(color: THREE.ColorRepresentation, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.Material {
  const hex = new THREE.Color(color).getHexString();
  const metalness = opts.metalness ?? 0.35;
  const roughness = opts.roughness ?? 0.28;
  const clearcoat = opts.clearcoat ?? 1;
  const envMapIntensity = opts.envMapIntensity ?? (mobileQuality ? 1.05 : 1.35);
  const key = `p:${mobileQuality ? 'm' : 'd'}:${hex}:${metalness}:${roughness}:${clearcoat}:${envMapIntensity}`;
  return cachedMat(key, () =>
    mobileQuality
      ? new THREE.MeshStandardMaterial({
          color,
          metalness,
          roughness: Math.max(0.18, roughness * 0.9),
          envMapIntensity,
        })
      : new THREE.MeshPhysicalMaterial({
          color,
          metalness,
          roughness,
          clearcoat,
          clearcoatRoughness: 0.05,
          envMapIntensity,
          ...opts,
        }),
  );
}

export function glassMat(tint = '#1e3044'): THREE.Material {
  const hex = new THREE.Color(tint).getHexString();
  const key = `g:${mobileQuality ? 'm' : 'd'}:${hex}`;
  return cachedMat(key, () =>
    mobileQuality
      ? new THREE.MeshStandardMaterial({
          color: tint,
          metalness: 0.36,
          roughness: 0.08,
          envMapIntensity: 1.75,
        })
      : new THREE.MeshPhysicalMaterial({
          color: tint,
          metalness: 0.28,
          roughness: 0.03,
          clearcoat: 1,
          clearcoatRoughness: 0.02,
          envMapIntensity: 2.3,
        }),
  );
}

export function trimMat(color = '#0e1015', roughness = 0.42): THREE.MeshStandardMaterial {
  const hex = new THREE.Color(color).getHexString();
  return cachedMat(`t:${hex}:${roughness}`, () => new THREE.MeshStandardMaterial({ color, metalness: 0.24, roughness, envMapIntensity: 0.9 }));
}

/** Unlit HDR emissive (values > 1 bloom in the post chain). */
export function lightMat(r: number, g: number, b: number): THREE.MeshBasicMaterial {
  return cachedMat(`l:${r.toFixed(2)}:${g.toFixed(2)}:${b.toFixed(2)}`, () =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace) }),
  );
}

const sharedMats = {
  tire: null as THREE.MeshStandardMaterial | null,
  disc: null as THREE.MeshStandardMaterial | null,
  chrome: null as THREE.MeshStandardMaterial | null,
  whiteSidewall: null as THREE.MeshStandardMaterial | null,
};

function tireMaterial(): THREE.MeshStandardMaterial {
  if (!sharedMats.tire) {
    sharedMats.tire = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.88, metalness: 0 });
    sharedMats.tire.userData.shared = true;
  }
  return sharedMats.tire;
}

function discMaterial(): THREE.MeshStandardMaterial {
  if (!sharedMats.disc) {
    sharedMats.disc = new THREE.MeshStandardMaterial({ color: '#4a4d54', roughness: 0.35, metalness: 0.9 });
    sharedMats.disc.userData.shared = true;
  }
  return sharedMats.disc;
}

function chromeMaterial(): THREE.MeshStandardMaterial {
  if (!sharedMats.chrome) {
    sharedMats.chrome = new THREE.MeshStandardMaterial({ color: '#dfe4ec', metalness: 0.96, roughness: 0.14, envMapIntensity: 1.6 });
    sharedMats.chrome.userData.shared = true;
  }
  return sharedMats.chrome;
}

// ----------------------------------------------------------------------------- shared parts

export function roundedBox(w: number, h: number, d: number, mat: THREE.Material, r = 0.03, x = 0, y = 0, z = 0): THREE.Mesh {
  let geo: THREE.BufferGeometry;
  if (mobileQuality && Math.max(w, h, d) < 0.32) {
    geo = new THREE.BoxGeometry(w, h, d);
  } else {
    const rr = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
    const segs = mobileQuality ? 1 : 3;
    geo = new RoundedBoxGeometry(w, h, d, segs, Math.max(0.001, rr));
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

const tireGeoCache = new Map<string, THREE.BufferGeometry>();

function tireGeometry(radius: number, width: number): THREE.BufferGeometry {
  const segs = mobileQuality ? 18 : 40;
  const key = `${segs}:${radius.toFixed(3)}:${width.toFixed(3)}`;
  const hit = tireGeoCache.get(key);
  if (hit) return hit;
  const hw = width / 2;
  const inner = radius * 0.72;
  const pts = [
    new THREE.Vector2(inner, -hw * 0.92),
    new THREE.Vector2(radius * 0.9, -hw),
    new THREE.Vector2(radius * 0.975, -hw * 0.86),
    new THREE.Vector2(radius, -hw * 0.5),
    new THREE.Vector2(radius, hw * 0.5),
    new THREE.Vector2(radius * 0.975, hw * 0.86),
    new THREE.Vector2(radius * 0.9, hw),
    new THREE.Vector2(inner, hw * 0.92),
  ];
  const g = new THREE.LatheGeometry(pts, segs);
  g.rotateZ(Math.PI / 2);
  g.userData.shared = true;
  tireGeoCache.set(key, g);
  return g;
}

export interface WheelOpts {
  radius: number;
  width: number;
  rim: THREE.Material;
  spokes?: THREE.Material;
  spokeCount?: number;
  spokeWidth?: number;
  innerDish?: THREE.Material;
  aero?: boolean;
  caliper?: THREE.Material;
}

/** A wheel assembly with axle along X; outer face points +X (mirror with scale.x = -1 for the left side). */
export function buildWheel(o: WheelOpts): THREE.Group {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.add(new THREE.Mesh(tireGeometry(o.radius, o.width), tireMaterial()));
  const rimR = o.radius * 0.72;
  const radialSegs = mobileQuality ? 20 : 32;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, o.width * 0.88, radialSegs, 1, true).rotateZ(Math.PI / 2), o.rim);
  spin.add(barrel);

  // Outer rim lip ring for crisp tire-to-wheel separation
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.98, 0.011, mobileQuality ? 5 : 8, radialSegs).rotateY(Math.PI / 2), o.rim);
  lip.position.x = o.width * 0.43;
  spin.add(lip);

  const dishMat = o.innerDish ?? (o.aero ? o.rim : trimMat('#101216', 0.45));
  const dish = new THREE.Mesh(new THREE.CircleGeometry(rimR * 0.98, radialSegs).rotateY(Math.PI / 2), dishMat);
  dish.position.x = o.aero ? o.width * 0.34 : o.width * 0.24;
  spin.add(dish);

  if (!o.aero) {
    const n = o.spokeCount ?? 6;
    const spokeMat = o.spokes ?? o.rim;
    const sw = (o.spokeWidth ?? 1) * 0.085;
    const shape = new THREE.Shape();
    shape.moveTo(-rimR * sw * 1.15, 0);
    shape.lineTo(-rimR * sw * 0.75, rimR * 0.96);
    shape.lineTo(rimR * sw * 0.75, rimR * 0.96);
    shape.lineTo(rimR * sw * 1.15, 0);
    shape.closePath();
    const sg = new THREE.ExtrudeGeometry(shape, { depth: o.width * 0.14, bevelEnabled: !mobileQuality, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
    sg.rotateY(Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Mesh(sg, spokeMat);
      sp.position.x = o.width * 0.36;
      sp.rotation.x = (i / n) * Math.PI * 2;
      spin.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.21, rimR * 0.23, o.width * 0.22, mobileQuality ? 10 : 18).rotateZ(Math.PI / 2), spokeMat);
    hub.position.x = o.width * 0.4;
    spin.add(hub);
    if (!mobileQuality) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.03, 28).rotateZ(Math.PI / 2), discMaterial());
      disc.position.x = o.width * 0.12;
      g.add(disc);
    }
    if (o.caliper) {
      const cal = roundedBox(0.06, rimR * 0.48, rimR * 0.3, o.caliper, 0.02, o.width * 0.19, rimR * 0.42, -rimR * 0.22);
      g.add(cal);
    }
  } else {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.62, 0.013, mobileQuality ? 4 : 6, radialSegs).rotateY(Math.PI / 2), trimMat('#262930', 0.35));
    ring.position.x = o.width * 0.35;
    spin.add(ring);
    const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.2, o.width * 0.1, mobileQuality ? 10 : 18).rotateZ(Math.PI / 2), trimMat('#20232a', 0.25));
    centerCap.position.x = o.width * 0.37;
    spin.add(centerCap);
  }
  const mergedSpin = mergeStaticGroup(spin);
  mergedSpin.name = 'spin';
  g.add(mergedSpin);
  return g;
}

/** Swap triangle winding on non-indexed geometry after negative-determinant mirroring. */
function flipNonIndexedWinding(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  for (const name of Object.keys(geo.attributes)) {
    const attr = geo.getAttribute(name) as THREE.BufferAttribute;
    const itemSize = attr.itemSize;
    const arr = attr.array as Float32Array;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = (i + 1) * itemSize;
      const b = (i + 2) * itemSize;
      for (let k = 0; k < itemSize; k++) {
        const tmp = arr[a + k];
        arr[a + k] = arr[b + k];
        arr[b + k] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
}

/** Merge static child meshes by material & shadow state to cut draw calls ~10x while preserving winding. */
export function mergeStaticGroup(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  interface Bucket {
    mat: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    hasUv: boolean;
    hasColor: boolean;
    geos: THREE.BufferGeometry[];
  }
  const buckets = new Map<string, Bucket>();
  const directKeep: THREE.Mesh[] = [];
  const matIds = new WeakMap<THREE.Material, number>();
  let nextMatId = 1;
  const getMatId = (m: THREE.Material): number => {
    let id = matIds.get(m);
    if (!id) {
      id = nextMatId++;
      matIds.set(m, id);
    }
    return id;
  };

  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (Array.isArray(m.material)) {
      directKeep.push(m);
      return;
    }
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const det = m.matrixWorld.determinant();
    g.applyMatrix4(m.matrixWorld);
    if (det < 0) flipNonIndexedWinding(g);
    const hasUv = Boolean(g.getAttribute('uv'));
    const hasColor = Boolean(g.getAttribute('color'));
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'color') {
        g.deleteAttribute(attrName);
      }
    }
    const key = `${getMatId(m.material)}:${hasUv ? 1 : 0}:${hasColor ? 1 : 0}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { mat: m.material, castShadow: m.castShadow, receiveShadow: m.receiveShadow, hasUv, hasColor, geos: [] };
      buckets.set(key, b);
    }
    b.geos.push(g);
  });

  if (buckets.size === 0 && directKeep.length === 0) return root;
  const mergedRoot = new THREE.Group();
  let failed = false;
  for (const b of buckets.values()) {
    const mergedGeo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (b.geos.length > 1) {
      for (const temp of b.geos) temp.dispose();
    }
    if (!mergedGeo) {
      failed = true;
      break;
    }
    const mesh = new THREE.Mesh(mergedGeo, b.mat);
    mesh.castShadow = b.castShadow;
    mesh.receiveShadow = b.receiveShadow;
    mergedRoot.add(mesh);
  }
  if (failed) {
    mergedRoot.traverse((o) => {
      const mm = o as THREE.Mesh;
      if (mm.isMesh && mm.geometry && !mm.geometry.userData?.shared) mm.geometry.dispose();
    });
    return root;
  }
  for (const km of directKeep) {
    const g = km.geometry.clone();
    const det = km.matrixWorld.determinant();
    g.applyMatrix4(km.matrixWorld);
    if (det < 0 && g.index) {
      const idx = g.index.array as Uint16Array | Uint32Array;
      for (let i = 0; i < idx.length; i += 3) {
        const tmp = idx[i + 1];
        idx[i + 1] = idx[i + 2];
        idx[i + 2] = tmp;
      }
    }
    const clone = new THREE.Mesh(g, km.material);
    clone.castShadow = km.castShadow;
    clone.receiveShadow = km.receiveShadow;
    mergedRoot.add(clone);
  }
  root.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh && mm.geometry && !mm.geometry.userData?.shared) {
      mm.geometry.dispose();
    }
  });
  return mergedRoot;
}

export function addWheelSet(
  parent: THREE.Object3D,
  positions: Array<[number, number, number]>,
  o: WheelOpts,
  out?: THREE.Group[],
): void {
  const proto = buildWheel(o);
  for (const [x, y, z] of positions) {
    const w = proto.clone();
    w.position.set(x, y, z);
    if (x < 0) w.scale.x = -1;
    parent.add(w);
    out?.push(w);
  }
}

function addWheelArches(
  parent: THREE.Object3D,
  positions: Array<[number, number, number]>,
  radius: number,
  width: number,
  mat: THREE.Material,
  cladding = false,
): void {
  const archRadius = radius + (cladding ? 0.018 : 0.014);
  const flareThickness = cladding ? 0.032 : 0.018;
  const archShape = new THREE.Shape();
  archShape.absarc(0, 0, archRadius + flareThickness, 0.2, Math.PI - 0.2, false);
  archShape.absarc(0, 0, archRadius, Math.PI - 0.2, 0.2, true);
  archShape.closePath();
  const flareGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: cladding ? 0.028 : 0.018,
    bevelEnabled: true,
    bevelSize: 0.004,
    bevelThickness: 0.004,
    bevelSegments: 1,
    curveSegments: 20,
  });
  flareGeo.rotateY(-Math.PI / 2);

  for (const [x, y, z] of positions) {
    const sx = x < 0 ? -1 : 1;
    const outerX = Math.abs(x) + width * 0.44;
    const flare = new THREE.Mesh(flareGeo, mat);
    flare.position.set(sx * outerX + (cladding ? 0.014 : 0.009), y - 0.004, z);
    parent.add(flare);
  }
}

function markShadows(obj: THREE.Object3D): void {
  obj.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      const basic = (m.material as THREE.Material).type === 'MeshBasicMaterial';
      m.castShadow = !basic;
      m.receiveShadow = !basic;
    }
  });
}

function plateTexture(text: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  if (!g) return null;
  const grd = g.createLinearGradient(0, 0, 0, 96);
  grd.addColorStop(0, '#f2f4f7');
  grd.addColorStop(1, '#ccd2dc');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = '#7e8694';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 90);
  g.fillStyle = '#38404d';
  g.font = '800 58px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Crisp sculpted front hood Tesla 'T' crest. */
function addTeslaBadge(parent: THREE.Object3D, y: number, z: number, tiltX = -0.15, scale = 1, mat = chromeMaterial()): void {
  const g = new THREE.Group();
  const topBar = roundedBox(0.095 * scale, 0.012 * scale, 0.014 * scale, mat, 0.003, 0, 0.032 * scale, 0);
  const stem = roundedBox(0.014 * scale, 0.068 * scale, 0.014 * scale, mat, 0.003, 0, -0.004 * scale, 0);
  g.add(topBar, stem);
  g.position.set(0, y, z);
  g.rotation.x = tiltX;
  parent.add(g);
}

/** Add side-view mirrors positioned flush outside cabin/beltline shoulder. */
function addSideMirrors(
  parent: THREE.Object3D,
  z: number,
  y: number,
  cabinKeys: SectionKey[],
  bodyKeys: SectionKey[],
  paint: THREE.Material,
  stalkMat: THREE.Material,
  scale = 1,
  bodyNb = 9.2,
  bodyNt = 5.8,
  cabNb = 5.6,
  cabNt = 4.4,
): void {
  const surfX = Math.max(surfaceXAt(bodyKeys, z, y, bodyNb, bodyNt), surfaceXAt(cabinKeys, z, y, cabNb, cabNt));
  const glassMirror = trimMat('#1c2430', 0.12);
  for (const sx of [-1, 1] as const) {
    const m = new THREE.Group();
    const stalk = roundedBox(0.11 * scale, 0.032 * scale, 0.055 * scale, stalkMat, 0.01, sx * 0.045 * scale, 0, 0);
    stalk.rotation.z = sx * 0.18;
    const cap = roundedBox(0.155 * scale, 0.08 * scale, 0.115 * scale, paint, 0.025, sx * 0.11 * scale, 0.025 * scale, 0.02 * scale);
    const lens = roundedBox(0.125 * scale, 0.06 * scale, 0.02, glassMirror, 0.01, sx * 0.11 * scale, 0.025 * scale, 0.072 * scale);
    m.add(stalk, cap, lens);
    m.position.set(sx * (surfX - 0.01), y, z);
    parent.add(m);
  }
}

/** Conformed flush door handles + vertical door panel gap along both sides of the car. */
function addDoorDetails(
  parent: THREE.Object3D,
  bodyKeys: SectionKey[],
  nb: number,
  nt: number,
  handleZs: number[],
  handleY: number,
  handleMat: THREE.Material,
): void {
  for (const hz of handleZs) {
    const hx = surfaceXAt(bodyKeys, hz, handleY, nb, nt);
    for (const sx of [-1, 1] as const) {
      parent.add(roundedBox(0.02, 0.026, 0.14, handleMat, 0.008, sx * (hx + 0.003), handleY, hz));
    }
  }
}

// ----------------------------------------------------------------------------- framed greenhouse system

interface GreenhouseOpts {
  cabin: SectionKey[];
  nb?: number;
  nt?: number;
  glassTint?: string;
  zAStart: number; // windshield cowl Z (where painted A-pillar starts)
  zATop: number; // roof corner Z (top of A-pillar)
  zCStart: number; // where side glass starts tapering into C-pillar
  zCEnd: number; // rear base of C-pillar
  bPillarZ?: number; // vertical B-pillar divider Z
  cDividerZ?: number; // third-pane rear quarter divider (SUVs)
  sideGlassCeilTheta?: number; // top theta of side window aperture (default 0.88)
  solidRearHatch?: boolean; // true on Cybercab (no rear glass window)
}

/**
 * Adds a glossy glass cabin core surrounded by conformed body-colored A-pillars, curved roof
 * cant-rails, sculpted C-pillars, black window dividers (B/C pillars), and satin beltline trim
 * so side windows look sharply recessed and framed from every viewing angle.
 */
function addFramedGreenhouse(
  parent: THREE.Object3D,
  bodyMat: THREE.Material,
  o: GreenhouseOpts,
  high = true,
): void {
  const nb = o.nb ?? 3.6;
  const nt = o.nt ?? 2.7;
  const ceilTh = o.sideGlassCeilTheta ?? 0.72;
  const railOuterTh = 1.04; // wide planted Tesla windshield & panoramic center glass!
  const bMat = trimMat('#0b0c10', 0.25);
  const sillMat = trimMat('#16181e', 0.45);
  const gMat = glassMat(o.glassTint ?? '#1e3044');

  // 1. Inner tinted glass canopy loft (windshield + side windows + panoramic roof + rear glass).
  parent.add(
    new THREE.Mesh(
      loftGeometry(o.cabin, { nb, nt, sections: high ? 32 : 20, points: high ? 30 : 20 }),
      gMat,
    ),
  );

  // 2. Left & Right sculpted painted A-pillar -> roof arch -> C-pillar sail panels.
  const zMin = o.zAStart;
  const zMax = o.zCEnd;
  const span = Math.max(0.2, zMax - zMin);
  const uATop = (o.zATop - zMin) / span;
  const uCStart = (o.zCStart - zMin) / span;

  const archTh0 = (u: number): number => {
    if (u < uATop) {
      const k = u / Math.max(1e-4, uATop);
      return 0.14 + (ceilTh - 0.14) * Math.pow(k, 0.72);
    }
    if (u <= uCStart) {
      return ceilTh;
    }
    const k = (u - uCStart) / Math.max(1e-4, 1 - uCStart);
    return ceilTh * Math.pow(1 - k, 1.3);
  };
  const archTh1 = (u: number): number => {
    if (u < uATop) {
      const k = u / Math.max(1e-4, uATop);
      return 0.34 + (railOuterTh - 0.34) * Math.pow(k, 0.74);
    }
    if (o.solidRearHatch && u > uCStart + 0.12) {
      return Math.PI * 0.5;
    }
    return railOuterTh;
  };

  for (const side of [-1, 1] as const) {
    parent.add(
      new THREE.Mesh(
        buildSolidBand(o.cabin, nb, nt, zMin, zMax, archTh0, archTh1, -0.008, 0.022, high ? 30 : 18, 6, side),
        bodyMat,
      ),
    );
    // Thin satin-black lower window trim line along side window bottom edge
    const sillZ0 = o.zAStart + 0.16;
    const sillZ1 = o.zCStart + 0.06;
    parent.add(
      new THREE.Mesh(
        buildSolidBand(o.cabin, nb, nt, sillZ0, sillZ1, () => -0.01, () => 0.035, -0.004, 0.012, 16, 2, side),
        sillMat,
      ),
    );
  }

  // Solid painted hatch center on Cybercab / opaque rear decks
  if (o.solidRearHatch) {
    parent.add(
      new THREE.Mesh(
        buildSolidBand(
          o.cabin,
          nb,
          nt,
          o.zCStart + 0.1,
          o.zCEnd,
          () => railOuterTh - 0.02,
          () => Math.PI - railOuterTh + 0.02,
          -0.005,
          0.022,
          14,
          6,
          1,
        ),
        bodyMat,
      ),
    );
  }

  // 3. Gloss-black B-pillar divider (creates unmistakable front/rear side windows!)
  if (o.bPillarZ !== undefined) {
    for (const side of [-1, 1] as const) {
      parent.add(
        new THREE.Mesh(
          buildSolidBand(o.cabin, nb, nt, o.bPillarZ - 0.058, o.bPillarZ + 0.058, () => 0.04, () => ceilTh + 0.02, -0.006, 0.015, 3, 5, side),
          bMat,
        ),
      );
    }
  }

  // 4. Optional C-quarter window divider for 3-pane SUVs (Model X / Model Y)
  if (o.cDividerZ !== undefined) {
    for (const side of [-1, 1] as const) {
      parent.add(
        new THREE.Mesh(
          buildSolidBand(o.cabin, nb, nt, o.cDividerZ - 0.042, o.cDividerZ + 0.042, () => 0.04, () => ceilTh + 0.02, -0.006, 0.015, 3, 5, side),
          bMat,
        ),
      );
    }
  }
}

// ----------------------------------------------------------------------------- 2026 Roadster (matches photos 1, 2, 5)

export interface RoadsterParts {
  root: THREE.Group;
  wheels: THREE.Group[];
  frontWheels: THREE.Group[];
  tailBar: THREE.Mesh;
  nozzleMat: THREE.MeshStandardMaterial;
  bodyMat: THREE.MeshPhysicalMaterial;
}

const ROADSTER_BODY: SectionKey[] = [
  { z: -2.14, hw: 0.72, yb: 0.33, ym: 0.36, yt: 0.4, tw: 0.62 },
  { z: -2.02, hw: 0.9, yb: 0.24, ym: 0.38, yt: 0.48, tw: 0.76 },
  { z: -1.65, hw: 0.96, yb: 0.17, ym: 0.56, yt: 0.67, tw: 0.83 },
  { z: -1.25, hw: 0.99, yb: 0.17, ym: 0.69, yt: 0.785, tw: 0.85 },
  { z: -0.78, hw: 0.95, yb: 0.17, ym: 0.64, yt: 0.75, tw: 0.77 },
  { z: -0.15, hw: 0.94, yb: 0.17, ym: 0.66, yt: 0.78, tw: 0.75 },
  { z: 0.55, hw: 0.97, yb: 0.17, ym: 0.7, yt: 0.83, tw: 0.8 },
  { z: 1.18, hw: 1.01, yb: 0.18, ym: 0.75, yt: 0.89, tw: 0.86 },
  { z: 1.78, hw: 0.98, yb: 0.32, ym: 0.72, yt: 0.83, tw: 0.86 },
  { z: 2.04, hw: 0.94, yb: 0.44, ym: 0.67, yt: 0.77, tw: 0.85 },
  { z: 2.1, hw: 0.9, yb: 0.48, ym: 0.64, yt: 0.73, tw: 0.82 },
];

const ROADSTER_CANOPY: SectionKey[] = [
  { z: -1.12, hw: 0.7, yb: 0.56, ym: 0.64, yt: 0.68, tw: 0.6 },
  { z: -0.74, hw: 0.72, yb: 0.59, ym: 0.73, yt: 0.85, tw: 0.59 },
  { z: -0.18, hw: 0.71, yb: 0.61, ym: 0.77, yt: 1.01, tw: 0.57 },
  { z: 0.35, hw: 0.7, yb: 0.63, ym: 0.78, yt: 1.02, tw: 0.57 },
  { z: 0.92, hw: 0.72, yb: 0.65, ym: 0.79, yt: 0.92, tw: 0.61 },
  { z: 1.38, hw: 0.76, yb: 0.67, ym: 0.78, yt: 0.84, tw: 0.68 },
  { z: 1.62, hw: 0.78, yb: 0.68, ym: 0.75, yt: 0.79, tw: 0.7 },
];

/**
 * 2026 Tesla Roadster (matches Photos 1, 2, 5):
 * Sharp low white wedge, overhanging nose splitter, vertical black front-fender aero vent with amber indicator,
 * sweeping dark glass with framed white roof arch + C-pillar + black B-pillar, rising carbon rocker & rear cheeks,
 * 5-spoke gloss-black star wheels on white concave dishes, wide overhanging white-endplate wing, full-width red
 * lightbar, sculpted silver RDSTR plate recess, 4 gold upper nozzles, 4 lower fan ducts & twin outer steel pipes.
 */
export function buildRoadster2026(
  paint: THREE.ColorRepresentation = '#eef0f3',
  opts: { thrusterNozzles?: boolean; detail?: 'high' | 'low' } = {},
): RoadsterParts {
  return withFullQuality(() => {
    const root = new THREE.Group();
  const high = (opts.detail ?? 'high') === 'high';
  const body = new THREE.MeshPhysicalMaterial({
    color: paint,
    metalness: 0.16,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.4,
  });
  const black = trimMat('#0d0e12', 0.42);
  const carbon = trimMat('#16181e', 0.36);
  const silverBumper = paintMat('#bcc2cc', { metalness: 0.55, roughness: 0.28, clearcoat: 0.7 });

  // Sculpted pearl-white body with smooth high-density wheel arch cutouts so 5-spoke wheels are crisp
  root.add(
    new THREE.Mesh(
      loftGeometry(ROADSTER_BODY, {
        nb: 5.0,
        nt: 2.9,
        sections: high ? 96 : 48,
        points: high ? 48 : 28,
        wheelWells: [
          { z: -1.28, y: 0.335, r: 0.375 },
          { z: 1.24, y: 0.355, r: 0.395 },
        ],
      }),
      body,
    ),
  );

  // Framed glass canopy with white roof rails, A-pillar frame, sweeping C-pillars & black B-pillar
  addFramedGreenhouse(
    root,
    body,
    {
      cabin: ROADSTER_CANOPY,
      nb: 3.4,
      nt: 2.9,
      glassTint: '#1f3247',
      zAStart: -1.04,
      zATop: -0.22,
      zCStart: 0.64,
      zCEnd: 1.56,
      bPillarZ: 0.16,
      sideGlassCeilTheta: 0.72,
    },
    high,
  );

  // Thin black cowl vent & proud dark lower intake cavity + contoured tapered chin splitter (fits flush under wedge nose)
  root.add(roundedBox(1.24, 0.04, 0.26, black, 0.012, 0, 0.63, -1.16));
  root.add(roundedBox(1.48, 0.18, 0.22, black, 0.02, 0, 0.26, -2.04));
  const splShape = new THREE.Shape();
  splShape.moveTo(-0.68, -2.14);
  splShape.lineTo(0.68, -2.14);
  splShape.lineTo(0.86, -1.94);
  splShape.lineTo(0.86, -1.82);
  splShape.lineTo(-0.86, -1.82);
  splShape.lineTo(-0.86, -1.94);
  splShape.closePath();
  const splGeo = new THREE.ExtrudeGeometry(splShape, { depth: 0.032, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
  splGeo.rotateX(Math.PI / 2);
  const splitter = new THREE.Mesh(splGeo, carbon);
  splitter.position.y = 0.18;
  root.add(splitter);
  // Crisp overhanging front LED nose blade + proud hood headlamp slits (Photo 1 wedge nose!)
  root.add(roundedBox(1.46, 0.028, 0.055, lightMat(3.8, 4.0, 4.4), 0.008, 0, 0.375, -2.145));
  for (const sx of [-1, 1] as const) {
    const slit = roundedBox(0.24, 0.024, 0.15, lightMat(3.4, 3.6, 4.0), 0.006, sx * 0.63, 0.56, -1.89);
    slit.rotation.set(0.24, sx * 0.16, -sx * 0.12);
    root.add(slit);
  }
  addTeslaBadge(root, 0.46, -2.04, -0.35, 0.8);

  // Rising black carbon lower rocker skirt (stops cleanly in front of rear wheel well at z=0.80)
  const rockerShape = new THREE.Shape();
  rockerShape.moveTo(-0.88, 0.16);
  rockerShape.lineTo(0.65, 0.16);
  rockerShape.quadraticCurveTo(0.76, 0.22, 0.79, 0.4);
  rockerShape.lineTo(0.76, 0.43);
  rockerShape.quadraticCurveTo(0.7, 0.27, 0.6, 0.24);
  rockerShape.lineTo(-0.88, 0.24);
  rockerShape.closePath();
  const rockerGeo = new THREE.ExtrudeGeometry(rockerShape, { depth: 0.035, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  rockerGeo.rotateY(-Math.PI / 2);
  for (const sx of [-1, 1] as const) {
    const m = new THREE.Mesh(rockerGeo, carbon);
    m.position.x = sx * 0.935 + 0.0175;
    root.add(m);
  }

  // Flush sculpted black aero intake channel behind each front wheel + tiny orange indicator (Photo 1)
  for (const sx of [-1, 1] as const) {
    const vx = surfaceXAt(ROADSTER_BODY, -0.82, 0.4, 5.0, 2.9);
    const vent = roundedBox(0.035, 0.36, 0.16, carbon, 0.01, sx * (vx - 0.006), 0.36, -0.82);
    vent.rotation.z = sx * 0.08;
    root.add(vent);
    root.add(roundedBox(0.045, 0.02, 0.14, black, 0.005, sx * (vx + 0.004), 0.54, -0.82));
    root.add(roundedBox(0.02, 0.015, 0.06, lightMat(2.8, 1.25, 0.15), 0.004, sx * (vx + 0.012), 0.54, -0.85));
  }

  // Rear fascia (Photos 2 & 5): black upper deck recess, full-width crisp crimson LED strip,
  // diagonal red corner markers, sculpted metallic-silver RDSTR trapezoid, and full dark carbon diffuser bay!
  root.add(roundedBox(1.84, 0.06, 0.14, black, 0.015, 0, 0.72, 2.04));
  const tailBar = roundedBox(1.82, 0.036, 0.045, lightMat(2.5, 0.08, 0.1), 0.01, 0, 0.675, 2.11);
  root.add(tailBar);
  root.add(roundedBox(1.78, 0.016, 0.03, lightMat(1.1, 0.04, 0.06), 0.006, 0, 0.642, 2.115));

  // Full matte-carbon rear lower surround & outer cheeks (zero accidental white lower corners beside thrusters!)
  root.add(roundedBox(1.86, 0.44, 0.22, carbon, 0.025, 0, 0.38, 1.99));
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(1.64, 0.19);
  cheekShape.lineTo(2.09, 0.21);
  cheekShape.lineTo(2.11, 0.63);
  cheekShape.lineTo(1.74, 0.59);
  cheekShape.closePath();
  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, { depth: 0.22, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
  cheekGeo.rotateY(-Math.PI / 2);
  for (const sx of [-1, 1] as const) {
    const cheek = new THREE.Mesh(cheekGeo, carbon);
    cheek.position.x = sx * 0.84 + 0.11;
    root.add(cheek);
    const sideMarker = roundedBox(0.03, 0.022, 0.22, lightMat(2.6, 0.08, 0.1), 0.006, sx * 0.955, 0.54, 1.88);
    sideMarker.rotation.x = -0.34;
    root.add(sideMarker);
  }

  // Sculpted satin silver trapezoidal center rear bumper + RDSTR license plate (Photos 2 & 5)
  const trapShape = new THREE.Shape();
  trapShape.moveTo(-0.76, 0.635);
  trapShape.lineTo(0.76, 0.635);
  trapShape.lineTo(0.62, 0.44);
  trapShape.lineTo(-0.62, 0.44);
  trapShape.closePath();
  const trapGeo = new THREE.ExtrudeGeometry(trapShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
  const silverPanel = new THREE.Mesh(trapGeo, silverBumper);
  silverPanel.position.set(0, 0, 2.065);
  root.add(silverPanel);
  root.add(roundedBox(0.46, 0.165, 0.04, black, 0.015, 0, 0.53, 2.115));
  const ptex = plateTexture('RDSTR');
  const plateMat = ptex ? new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.35, metalness: 0.25 }) : trimMat('#d4dae2', 0.35);
  root.add(roundedBox(0.39, 0.135, 0.025, plateMat, 0.01, 0, 0.53, 2.134));

  // Exposed dark carbon thruster bay below the silver bumper (Photos 2 & 5)
  root.add(roundedBox(1.48, 0.29, 0.14, black, 0.025, 0, 0.29, 2.02));

  const nozzleMat = new THREE.MeshStandardMaterial({
    color: '#c98a3a',
    emissive: '#3a1a02',
    emissiveIntensity: 0.4,
    metalness: 0.95,
    roughness: 0.2,
    envMapIntensity: 1.5,
  });
  const boreMat = new THREE.MeshStandardMaterial({ color: '#040507', roughness: 0.95 });
  const fanHousingMat = trimMat('#2a2e38', 0.42);
  const nozzleGeo = new THREE.LatheGeometry(
    [new THREE.Vector2(0.052, 0), new THREE.Vector2(0.075, 0.02), new THREE.Vector2(0.082, 0.1), new THREE.Vector2(0.072, 0.145), new THREE.Vector2(0.06, 0.145)],
    24,
  ).rotateX(Math.PI / 2);
  const boreGeo = new THREE.CircleGeometry(0.058, 20);
  const fanRingGeo = new THREE.TorusGeometry(0.075, 0.018, 8, 24);
  const exXs = [-0.39, -0.13, 0.13, 0.39];

  if (opts.thrusterNozzles !== false) {
    for (const ex of exXs) {
      const n = new THREE.Mesh(nozzleGeo, nozzleMat);
      n.position.set(ex, 0.37, 2.02);
      root.add(n);
      const b = new THREE.Mesh(boreGeo, boreMat);
      b.position.set(ex, 0.37, 2.12);
      root.add(b);
      if (high) {
        const f = new THREE.Mesh(fanRingGeo, fanHousingMat);
        f.position.set(ex, 0.22, 2.08);
        root.add(f);
        const fb = new THREE.Mesh(boreGeo, boreMat);
        fb.position.set(ex, 0.22, 2.07);
        fb.scale.setScalar(1.25);
        root.add(fb);
        const hub = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.04, 12).rotateX(Math.PI / 2), chromeMaterial());
        hub.position.set(ex, 0.22, 2.085);
        root.add(hub);
      }
    }
    // Outer twin vertical brushed-steel thruster pipes pointing downward (Photos 2 & 5)
    const pipeGeo = new THREE.CylinderGeometry(0.048, 0.054, 0.24, 18);
    const tipGeo = new THREE.CylinderGeometry(0.056, 0.062, 0.05, 18);
    const pipeChrome = chromeMaterial();
    for (const sx of [-1, 1] as const) {
      const p = new THREE.Mesh(pipeGeo, pipeChrome);
      p.position.set(sx * 0.72, 0.23, 2.02);
      p.rotation.x = 0.08;
      root.add(p);
      const tip = new THREE.Mesh(tipGeo, pipeChrome);
      tip.position.set(sx * 0.72, 0.12, 2.03);
      tip.rotation.x = 0.08;
      root.add(tip);
    }
  }

  // Vertical diffuser strakes separating lower fan ducts
  if (high) {
    for (const fx of [-0.54, -0.26, 0, 0.26, 0.54]) {
      root.add(roundedBox(0.022, 0.14, 0.22, black, 0.006, fx, 0.18, 1.98));
    }
  }

  // Wide swept-back rear wing overhanging tail + tall backward-angled pearl-white outer endplates (Photos 1, 2, 5)
  const foil = new THREE.Shape();
  foil.moveTo(0, 0);
  foil.bezierCurveTo(0.08, 0.055, 0.34, 0.065, 0.54, 0.012);
  foil.lineTo(0.54, -0.006);
  foil.bezierCurveTo(0.34, 0.018, 0.08, 0.0, 0, -0.014);
  foil.closePath();
  const foilGeo = new THREE.ExtrudeGeometry(foil, { depth: 2.02, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 16 });
  foilGeo.translate(0, 0, -1.01);
  foilGeo.rotateY(-Math.PI / 2);
  const wing = new THREE.Mesh(foilGeo, body);
  wing.position.set(0, 1.03, 1.76);
  wing.rotation.x = -0.14;
  root.add(wing);

  const epShape = new THREE.Shape();
  epShape.moveTo(-0.04, -0.15);
  epShape.lineTo(0.54, -0.1);
  epShape.lineTo(0.64, 0.13);
  epShape.lineTo(0.06, 0.09);
  epShape.closePath();
  const epGeo = new THREE.ExtrudeGeometry(epShape, { depth: 0.028, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.009, bevelSegments: 2 });
  epGeo.rotateY(-Math.PI / 2);

  for (const sx of [-1, 1] as const) {
    const ep = new THREE.Mesh(epGeo, body);
    ep.position.set(sx * 1.03 + 0.014, 1.01, 1.75);
    ep.rotation.z = sx * -0.08;
    root.add(ep);
    const epInner = new THREE.Mesh(epGeo, carbon);
    epInner.scale.set(0.5, 0.88, 0.9);
    epInner.position.set(sx * 1.014 + 0.007, 1.01, 1.76);
    epInner.rotation.z = sx * -0.08;
    root.add(epInner);

    // Swan-neck struts anchoring rear wing to deck
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.42, 0.72, 1.78),
      new THREE.Vector3(sx * 0.42, 0.94, 1.92),
      new THREE.Vector3(sx * 0.42, 1.13, 1.94),
      new THREE.Vector3(sx * 0.42, 1.07, 1.86),
    ]);
    root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.024, 8, false), black));
  }

  // Iconic Photo 1 Roadster wheels: 5 gloss-black star spokes over bright pearl-white concave dish + red calipers!
  const wheels: THREE.Group[] = [];
  const wheelRimMat = trimMat('#1b1d22', 0.35);
  const whiteDishMat = paintMat('#f0f2f5', { metalness: 0.1, roughness: 0.18, clearcoat: 1 });
  const spokeMat = paintMat('#0c0d11', { metalness: 0.4, roughness: 0.16, clearcoat: 1 });
  const caliper = new THREE.MeshStandardMaterial({ color: '#c4121d', roughness: 0.35, metalness: 0.35 });
  const rPositions: Array<[number, number, number]> = [
    [-0.82, 0.335, -1.28], [0.82, 0.335, -1.28], [-0.84, 0.355, 1.24], [0.84, 0.355, 1.24],
  ];
  root.remove(tailBar);
  addWheelArches(root, rPositions.slice(0, 2), 0.335, 0.25, carbon, false);
  addWheelArches(root, rPositions.slice(2, 4), 0.355, 0.29, carbon, false);
  const mergedRoot = mergeStaticGroup(root);
  mergedRoot.add(tailBar);
  addWheelSet(mergedRoot, rPositions.slice(0, 2), { radius: 0.335, width: 0.25, rim: wheelRimMat, innerDish: whiteDishMat, spokes: spokeMat, spokeCount: 5, spokeWidth: 1.55, caliper }, wheels);
  addWheelSet(mergedRoot, rPositions.slice(2, 4), { radius: 0.355, width: 0.29, rim: wheelRimMat, innerDish: whiteDishMat, spokes: spokeMat, spokeCount: 5, spokeWidth: 1.55, caliper }, wheels);

    markShadows(mergedRoot);
    return { root: mergedRoot, wheels, frontWheels: wheels.slice(0, 2), tailBar, nozzleMat, bodyMat: body };
  });
}

// ----------------------------------------------------------------------------- Tesla fleet sedans & crossovers

type SedanModelKind = 'model3' | 'models' | 'modely' | 'modelx' | 'cybercab';

interface SedanSpec {
  kind: SedanModelKind;
  body: SectionKey[];
  cabin: SectionKey[];
  bodyNb?: number;
  bodyNt?: number;
  cabNb?: number;
  cabNt?: number;
  zAStart: number;
  zATop: number;
  zCStart: number;
  zCEnd: number;
  bPillarZ: number;
  cDividerZ?: number;
  wheelZ: [number, number];
  wheelR: number;
  wheelX: number;
  tailY: number;
  tailW: number;
  rearZ: number;
  suvCladding?: boolean;
  mirrors?: boolean;
  lightBarRear?: boolean;
  frontBar?: boolean;
}

const scaleKeys = (k: SectionKey[], sz: number, sy = 1, sw = 1): SectionKey[] =>
  k.map((s) => ({ z: s.z * sz, hw: s.hw * sw, tw: s.tw * sw, yb: s.yb * sy, ym: s.ym * sy, yt: s.yt * sy }));

const MODEL3_BODY: SectionKey[] = [
  { z: -2.32, hw: 0.71, yb: 0.26, ym: 0.42, yt: 0.49, tw: 0.60 },
  { z: -2.14, hw: 0.90, yb: 0.20, ym: 0.55, yt: 0.67, tw: 0.78 },
  { z: -1.42, hw: 0.96, yb: 0.19, ym: 0.76, yt: 0.85, tw: 0.85 },
  { z: -0.78, hw: 0.95, yb: 0.19, ym: 0.78, yt: 0.89, tw: 0.84 },
  { z: 0.28, hw: 0.96, yb: 0.19, ym: 0.82, yt: 0.93, tw: 0.85 },
  { z: 1.44, hw: 0.96, yb: 0.21, ym: 0.86, yt: 0.96, tw: 0.85 },
  { z: 1.98, hw: 0.91, yb: 0.25, ym: 0.81, yt: 0.90, tw: 0.82 },
  { z: 2.24, hw: 0.84, yb: 0.29, ym: 0.73, yt: 0.83, tw: 0.76 },
  { z: 2.32, hw: 0.76, yb: 0.32, ym: 0.66, yt: 0.77, tw: 0.68 },
];
const MODEL3_CABIN: SectionKey[] = [
  { z: -0.92, hw: 0.80, yb: 0.78, ym: 0.84, yt: 0.88, tw: 0.71 },
  { z: -0.58, hw: 0.80, yb: 0.82, ym: 0.96, yt: 1.15, tw: 0.69 },
  { z: -0.22, hw: 0.79, yb: 0.84, ym: 1.03, yt: 1.41, tw: 0.68 },
  { z: 0.18, hw: 0.79, yb: 0.85, ym: 1.04, yt: 1.43, tw: 0.68 },
  { z: 0.60, hw: 0.79, yb: 0.86, ym: 1.03, yt: 1.42, tw: 0.68 },
  { z: 1.06, hw: 0.79, yb: 0.87, ym: 1.00, yt: 1.24, tw: 0.69 },
  { z: 1.52, hw: 0.80, yb: 0.86, ym: 0.93, yt: 1.02, tw: 0.72 },
  { z: 1.78, hw: 0.80, yb: 0.84, ym: 0.88, yt: 0.91, tw: 0.74 },
];

const MODELS_BODY: SectionKey[] = [
  { z: -2.46, hw: 0.73, yb: 0.24, ym: 0.40, yt: 0.47, tw: 0.62 },
  { z: -2.28, hw: 0.93, yb: 0.18, ym: 0.53, yt: 0.64, tw: 0.81 },
  { z: -1.52, hw: 0.99, yb: 0.18, ym: 0.73, yt: 0.81, tw: 0.87 },
  { z: -0.82, hw: 0.98, yb: 0.18, ym: 0.76, yt: 0.85, tw: 0.86 },
  { z: 0.30, hw: 0.99, yb: 0.18, ym: 0.79, yt: 0.89, tw: 0.87 },
  { z: 1.52, hw: 1.01, yb: 0.20, ym: 0.84, yt: 0.93, tw: 0.88 },
  { z: 2.12, hw: 0.94, yb: 0.24, ym: 0.78, yt: 0.87, tw: 0.84 },
  { z: 2.38, hw: 0.87, yb: 0.27, ym: 0.71, yt: 0.79, tw: 0.78 },
  { z: 2.46, hw: 0.79, yb: 0.30, ym: 0.64, yt: 0.73, tw: 0.71 },
];
const MODELS_CABIN: SectionKey[] = [
  { z: -0.84, hw: 0.83, yb: 0.76, ym: 0.82, yt: 0.85, tw: 0.73 },
  { z: -0.46, hw: 0.83, yb: 0.79, ym: 0.94, yt: 1.12, tw: 0.71 },
  { z: -0.06, hw: 0.82, yb: 0.81, ym: 1.00, yt: 1.35, tw: 0.70 },
  { z: 0.34, hw: 0.82, yb: 0.82, ym: 1.01, yt: 1.37, tw: 0.70 },
  { z: 0.76, hw: 0.82, yb: 0.83, ym: 1.00, yt: 1.36, tw: 0.70 },
  { z: 1.24, hw: 0.82, yb: 0.84, ym: 0.96, yt: 1.18, tw: 0.72 },
  { z: 1.72, hw: 0.83, yb: 0.83, ym: 0.90, yt: 0.97, tw: 0.75 },
  { z: 1.94, hw: 0.83, yb: 0.81, ym: 0.86, yt: 0.88, tw: 0.77 },
];

const MODELY_BODY: SectionKey[] = [
  { z: -2.34, hw: 0.73, yb: 0.28, ym: 0.50, yt: 0.58, tw: 0.62 },
  { z: -2.18, hw: 0.92, yb: 0.22, ym: 0.66, yt: 0.79, tw: 0.81 },
  { z: -1.45, hw: 0.99, yb: 0.21, ym: 0.87, yt: 0.97, tw: 0.88 },
  { z: -0.62, hw: 0.99, yb: 0.21, ym: 0.91, yt: 1.03, tw: 0.88 },
  { z: 0.54, hw: 0.99, yb: 0.21, ym: 0.95, yt: 1.07, tw: 0.88 },
  { z: 1.56, hw: 0.98, yb: 0.23, ym: 0.97, yt: 1.09, tw: 0.88 },
  { z: 2.16, hw: 0.92, yb: 0.29, ym: 0.92, yt: 1.04, tw: 0.84 },
  { z: 2.34, hw: 0.81, yb: 0.35, ym: 0.83, yt: 0.95, tw: 0.74 },
];
const MODELY_CABIN: SectionKey[] = [
  { z: -1.00, hw: 0.84, yb: 0.92, ym: 0.99, yt: 1.03, tw: 0.74 },
  { z: -0.62, hw: 0.84, yb: 0.96, ym: 1.14, yt: 1.36, tw: 0.72 },
  { z: -0.18, hw: 0.84, yb: 0.99, ym: 1.24, yt: 1.64, tw: 0.71 },
  { z: 0.32, hw: 0.83, yb: 1.01, ym: 1.26, yt: 1.66, tw: 0.71 },
  { z: 0.82, hw: 0.83, yb: 1.02, ym: 1.25, yt: 1.64, tw: 0.71 },
  { z: 1.38, hw: 0.83, yb: 1.02, ym: 1.19, yt: 1.42, tw: 0.73 },
  { z: 1.84, hw: 0.83, yb: 0.99, ym: 1.10, yt: 1.19, tw: 0.75 },
  { z: 2.06, hw: 0.84, yb: 0.96, ym: 1.02, yt: 1.04, tw: 0.77 },
];

const MODELX_BODY: SectionKey[] = [
  { z: -2.48, hw: 0.74, yb: 0.29, ym: 0.54, yt: 0.63, tw: 0.64 },
  { z: -2.30, hw: 0.94, yb: 0.22, ym: 0.71, yt: 0.84, tw: 0.83 },
  { z: -1.52, hw: 1.02, yb: 0.22, ym: 0.93, yt: 1.04, tw: 0.91 },
  { z: -0.64, hw: 1.02, yb: 0.22, ym: 0.98, yt: 1.11, tw: 0.91 },
  { z: 0.56, hw: 1.02, yb: 0.22, ym: 1.02, yt: 1.15, tw: 0.91 },
  { z: 1.64, hw: 1.01, yb: 0.24, ym: 1.04, yt: 1.17, tw: 0.91 },
  { z: 2.26, hw: 0.95, yb: 0.30, ym: 0.99, yt: 1.11, tw: 0.87 },
  { z: 2.48, hw: 0.84, yb: 0.37, ym: 0.89, yt: 1.02, tw: 0.77 },
];
const MODELX_CABIN: SectionKey[] = [
  { z: -1.20, hw: 0.87, yb: 0.98, ym: 1.06, yt: 1.10, tw: 0.77 },
  { z: -0.74, hw: 0.87, yb: 1.03, ym: 1.24, yt: 1.46, tw: 0.75 },
  { z: -0.24, hw: 0.87, yb: 1.06, ym: 1.33, yt: 1.70, tw: 0.74 },
  { z: 0.34, hw: 0.86, yb: 1.08, ym: 1.35, yt: 1.72, tw: 0.74 },
  { z: 0.94, hw: 0.86, yb: 1.09, ym: 1.34, yt: 1.71, tw: 0.74 },
  { z: 1.50, hw: 0.86, yb: 1.09, ym: 1.28, yt: 1.49, tw: 0.76 },
  { z: 1.98, hw: 0.86, yb: 1.06, ym: 1.17, yt: 1.25, tw: 0.78 },
  { z: 2.18, hw: 0.86, yb: 1.03, ym: 1.09, yt: 1.11, tw: 0.80 },
];

const SPEC_MODEL3: SedanSpec = {
  kind: 'model3',
  body: MODEL3_BODY,
  cabin: MODEL3_CABIN,
  bodyNb: 6.2,
  bodyNt: 3.6,
  cabNb: 4.4,
  cabNt: 3.5,
  zAStart: -0.88,
  zATop: -0.18,
  zCStart: 0.96,
  zCEnd: 1.72,
  bPillarZ: 0.14,
  wheelZ: [-1.42, 1.44],
  wheelR: 0.34,
  wheelX: 0.82,
  tailY: 0.76,
  tailW: 1.48,
  rearZ: 2.32,
  mirrors: true,
};

const SPEC_MODELS: SedanSpec = {
  kind: 'models',
  body: MODELS_BODY,
  cabin: MODELS_CABIN,
  bodyNb: 6.2,
  bodyNt: 3.6,
  cabNb: 4.4,
  cabNt: 3.5,
  zAStart: -0.82,
  zATop: -0.04,
  zCStart: 1.14,
  zCEnd: 1.88,
  bPillarZ: 0.22,
  wheelZ: [-1.5, 1.5],
  wheelR: 0.35,
  wheelX: 0.86,
  tailY: 0.72,
  tailW: 1.58,
  rearZ: 2.46,
  mirrors: true,
};

const SPEC_MODELY: SedanSpec = {
  kind: 'modely',
  body: MODELY_BODY,
  cabin: MODELY_CABIN,
  bodyNb: 6.0,
  bodyNt: 3.5,
  cabNb: 4.4,
  cabNt: 3.4,
  zAStart: -0.96,
  zATop: -0.16,
  zCStart: 1.24,
  zCEnd: 2.00,
  bPillarZ: 0.10,
  cDividerZ: 0.94,
  wheelZ: [-1.43, 1.46],
  wheelR: 0.37,
  wheelX: 0.84,
  tailY: 0.92,
  tailW: 1.56,
  rearZ: 2.34,
  suvCladding: true,
  mirrors: true,
  lightBarRear: true,
  frontBar: true,
};

const SPEC_MODELX: SedanSpec = {
  kind: 'modelx',
  body: MODELX_BODY,
  cabin: MODELX_CABIN,
  bodyNb: 6.0,
  bodyNt: 3.5,
  cabNb: 4.4,
  cabNt: 3.4,
  zAStart: -1.14,
  zATop: -0.20,
  zCStart: 1.36,
  zCEnd: 2.12,
  bPillarZ: 0.14,
  cDividerZ: 1.04,
  wheelZ: [-1.54, 1.54],
  wheelR: 0.39,
  wheelX: 0.88,
  tailY: 0.98,
  tailW: 1.62,
  rearZ: 2.48,
  suvCladding: true,
  mirrors: true,
};

/** Tesla fleet paints (matches lineup photo: Ultra Red, Stealth Grey, Pearl White, Diamond Black, Deep Blue, Quicksilver). */
export const FLEET_PAINTS = ['#9e0f17', '#4b4f56', '#e9ebee', '#121318', '#1b3a7a', '#a9adb3', '#e9ebee', '#4b4f56'];

function buildSedan(spec: SedanSpec, paint: THREE.ColorRepresentation, len: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const sz = len / (spec.rearZ * 2);
  const sw = width / 2 / 0.98;
  const bNb = spec.bodyNb ?? 9.2;
  const bNt = spec.bodyNt ?? 5.8;
  const cNb = spec.cabNb ?? 5.6;
  const cNt = spec.cabNt ?? 4.4;
  const body = scaleKeys(spec.body, sz, 1, sw);
  const cabin = scaleKeys(spec.cabin, sz, 1, sw).map((k) => ({ ...k, tw: Math.min(k.hw * 0.92, k.tw) }));
  const paintM = paintMat(paint);
  const trim = trimMat('#111318', 0.55);
  const blackGloss = trimMat('#0a0b0e', 0.25);

  // Sharp stamped-metal body with smooth wheel-well recesses strictly below upper fender curve
  g.add(
    new THREE.Mesh(
      loftGeometry(body, {
        nb: bNb,
        nt: bNt,
        sections: 96,
        points: 34,
        wheelWells: [
          { z: spec.wheelZ[0] * sz, y: spec.wheelR, r: spec.wheelR + 0.05 },
          { z: spec.wheelZ[1] * sz, y: spec.wheelR, r: spec.wheelR + 0.05 },
        ],
      }),
      paintM,
    ),
  );

  // Framed greenhouse: recessed glass + painted A/C pillars & roof rails + black B/C dividers + sill trim
  addFramedGreenhouse(g, paintM, {
    cabin,
    nb: cNb,
    nt: cNt,
    glassTint: '#203349',
    zAStart: spec.zAStart * sz,
    zATop: spec.zATop * sz,
    zCStart: spec.zCStart * sz,
    zCEnd: spec.zCEnd * sz,
    bPillarZ: spec.bPillarZ * sz,
    cDividerZ: spec.cDividerZ !== undefined ? spec.cDividerZ * sz : undefined,
    sideGlassCeilTheta: 0.72,
    solidRearHatch: spec.kind === 'cybercab',
  });

  // Lower rocker trim molding + horizontal side rocker sill blades (strictly between wheel wells)
  g.add(
    new THREE.Mesh(
      loftGeometry(body, {
        nb: Math.max(6.2, bNb - 1.5),
        nt: bNt,
        sections: 22,
        points: 14,
        closed: false,
        theta0: Math.PI + 0.72,
        theta1: Math.PI * 2 - 0.72,
        inflate: 0.007,
        z0: body[1].z,
        z1: body[body.length - 2].z,
      }),
      trim,
    ),
  );
  const skirtSpan = Math.max(1.2, (spec.wheelZ[1] - spec.wheelZ[0]) * sz - spec.wheelR * 2.25);
  const skirtCenterZ = ((spec.wheelZ[0] + spec.wheelZ[1]) * 0.5) * sz;
  for (const sx of [-1, 1] as const) {
    const skirtX = surfaceXAt(body, skirtCenterZ, spec.wheelR * 0.68, bNb, bNt);
    g.add(roundedBox(0.05, 0.06, skirtSpan, trim, 0.012, sx * (skirtX - 0.01), spec.wheelR * 0.64, skirtCenterZ));
  }

  // Side mirrors + flush handles
  if (spec.mirrors) {
    const mirrorY = spec.kind === 'modelx' ? 1.07 : spec.kind === 'modely' ? 1.01 : 0.85;
    addSideMirrors(g, spec.zAStart * sz + 0.14, mirrorY, cabin, body, paintM, blackGloss, spec.kind === 'modelx' ? 1.06 : 0.94, bNb, bNt, cNb, cNt);
  }
  if (spec.kind === 'modelx') {
    addDoorDetails(g, body, bNb, bNt, [spec.bPillarZ * sz - 0.13, spec.bPillarZ * sz + 0.13], 0.94, chromeMaterial());
  } else if (spec.kind !== 'cybercab') {
    addDoorDetails(g, body, bNb, bNt, [spec.bPillarZ * sz - 0.08, spec.zCStart * sz - 0.22], spec.kind === 'modely' ? 0.89 : 0.74, blackGloss);
  }

  // Model-specific FRONT fascia with flush sculpted headlights & tucked chin splitter
  const fz = -spec.rearZ * sz;
  const whiteLed = lightMat(3.4, 3.6, 3.9);
  const badgeY = spec.kind === 'modelx' ? 0.79 : spec.kind === 'modely' ? 0.71 : 0.56;
  addTeslaBadge(g, badgeY, fz + 0.04, -0.3, 0.95);
  g.add(roundedBox(1.36 * sw, 0.036, 0.14, blackGloss, 0.012, 0, spec.kind === 'modelx' || spec.kind === 'modely' ? 0.24 : 0.20, fz + 0.14));

  if (spec.kind === 'model3') {
    for (const sx of [-1, 1] as const) {
      const lamp = roundedBox(0.32, 0.032, 0.12, whiteLed, 0.01, sx * 0.52 * sw, 0.55, fz + 0.09);
      lamp.rotation.y = sx * -0.28;
      lamp.rotation.z = sx * 0.05;
      g.add(lamp);
    }
    g.add(roundedBox(1.06 * sw, 0.075, 0.11, trim, 0.02, 0, 0.29, fz + 0.06));
  } else if (spec.kind === 'models') {
    for (const sx of [-1, 1] as const) {
      const lamp = roundedBox(0.32, 0.04, 0.13, whiteLed, 0.01, sx * 0.54 * sw, 0.53, fz + 0.10);
      lamp.rotation.y = sx * -0.26;
      const intake = roundedBox(0.16 * sw, 0.18, 0.10, blackGloss, 0.02, sx * 0.64 * sw, 0.35, fz + 0.10);
      intake.rotation.y = sx * -0.22;
      g.add(lamp, intake);
    }
    g.add(roundedBox(1.08 * sw, 0.12, 0.10, blackGloss, 0.02, 0, 0.29, fz + 0.05));
    g.add(roundedBox(0.44 * sw, 0.02, 0.04, blackGloss, 0.005, 0, 0.54, fz + 0.02));
  } else if (spec.kind === 'modelx') {
    g.add(roundedBox(0.76 * sw, 0.038, 0.06, blackGloss, 0.01, 0, 0.76, fz + 0.03));
    for (const sx of [-1, 1] as const) {
      const lamp = roundedBox(0.32, 0.038, 0.13, whiteLed, 0.01, sx * 0.54 * sw, 0.75, fz + 0.10);
      lamp.rotation.y = sx * -0.26;
      const scoop = roundedBox(0.15 * sw, 0.22, 0.10, blackGloss, 0.02, sx * 0.65 * sw, 0.48, fz + 0.10);
      scoop.rotation.y = sx * -0.22;
      g.add(lamp, scoop);
    }
    g.add(roundedBox(1.10 * sw, 0.14, 0.10, trim, 0.02, 0, 0.41, fz + 0.06));
  } else if (spec.kind === 'modely') {
    g.add(roundedBox(1.40 * sw, 0.048, 0.07, blackGloss, 0.012, 0, 0.68, fz + 0.03));
    g.add(roundedBox(1.36 * sw, 0.034, 0.065, whiteLed, 0.01, 0, 0.68, fz + 0.016));
    for (const sx of [-1, 1] as const) {
      g.add(roundedBox(0.16, 0.056, 0.08, blackGloss, 0.014, sx * 0.57 * sw, 0.5, fz + 0.07));
    }
    g.add(roundedBox(1.10 * sw, 0.13, 0.10, trim, 0.02, 0, 0.37, fz + 0.06));
  } else {
    g.add(roundedBox(1.38 * sw, 0.048, 0.07, blackGloss, 0.012, 0, 0.47, fz + 0.035));
    g.add(roundedBox(1.34 * sw, 0.036, 0.065, whiteLed, 0.01, 0, 0.47, fz + 0.022));
    g.add(roundedBox(1.28 * sw, 0.045, 0.12, blackGloss, 0.012, 0, 0.25, fz + 0.06));
  }

  // Rear fascia: flush taillights + plate + sculpted rear diffuser with vertical fins
  const rz = spec.rearZ * sz;
  const red = lightMat(4.2, 0.14, 0.15);
  if (spec.lightBarRear) {
    g.add(roundedBox(spec.tailW * sw + 0.06, 0.076, 0.06, blackGloss, 0.014, 0, spec.tailY, rz - 0.015));
    g.add(roundedBox(spec.tailW * sw - 0.04, 0.036, 0.05, red, 0.01, 0, spec.tailY, rz + 0.008));
  } else if (spec.kind === 'models' || spec.kind === 'modelx') {
    g.add(roundedBox(1.36 * sw, 0.042, 0.05, blackGloss, 0.01, 0, spec.tailY, rz - 0.01));
    for (const sx of [-1, 1] as const) {
      g.add(roundedBox(0.36 * sw, 0.068, 0.05, red, 0.016, sx * 0.55 * sw, spec.tailY, rz - 0.005));
    }
    if (spec.kind === 'models') {
      g.add(roundedBox(1.30 * sw, 0.024, 0.08, blackGloss, 0.008, 0, spec.tailY + 0.075, rz - 0.055));
    }
  } else {
    for (const sx of [-1, 1] as const) {
      g.add(roundedBox(0.34 * sw, 0.15, 0.05, blackGloss, 0.012, sx * 0.58 * sw, spec.tailY - 0.025, rz - 0.025));
      g.add(roundedBox(0.32 * sw, 0.044, 0.05, red, 0.012, sx * 0.54 * sw, spec.tailY + 0.02, rz - 0.012));
      g.add(roundedBox(0.07 * sw, 0.125, 0.05, red, 0.012, sx * 0.68 * sw, spec.tailY - 0.03, rz - 0.024));
      g.add(roundedBox(0.2 * sw, 0.038, 0.05, red, 0.01, sx * 0.58 * sw, spec.tailY - 0.082, rz - 0.012));
    }
  }
  const ptex = plateTexture('TSLA');
  const plateMat = ptex ? new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.4, metalness: 0.2 }) : trimMat('#d4dae2');
  g.add(roundedBox(0.36, 0.12, 0.03, plateMat, 0.008, 0, spec.kind === 'modelx' || spec.kind === 'modely' ? 0.68 : 0.56, rz + 0.005));
  g.add(roundedBox(1.42 * sw, 0.16, 0.08, trim, 0.02, 0, 0.34, rz - 0.02));
  for (const fx of [-0.42, -0.14, 0.14, 0.42]) {
    g.add(roundedBox(0.022, 0.1, 0.1, blackGloss, 0.005, fx * sw, 0.28, rz - 0.01));
  }

  // Multi-spoke Tesla alloy wheels + crisp fender arches
  const isCab = spec.kind === 'cybercab';
  const rim = isCab
    ? paintMat('#cbb07a', { metalness: 0.75, roughness: 0.25 })
    : new THREE.MeshStandardMaterial({ color: '#262930', metalness: 0.78, roughness: 0.28 });
  const spoke = new THREE.MeshStandardMaterial({ color: '#333842', metalness: 0.8, roughness: 0.25 });
  const wPositions: Array<[number, number, number]> = [
    [-spec.wheelX * sw, spec.wheelR, spec.wheelZ[0] * sz],
    [spec.wheelX * sw, spec.wheelR, spec.wheelZ[0] * sz],
    [-spec.wheelX * sw, spec.wheelR, spec.wheelZ[1] * sz],
    [spec.wheelX * sw, spec.wheelR, spec.wheelZ[1] * sz],
  ];
  addWheelSet(g, wPositions, {
    radius: spec.wheelR,
    width: 0.26,
    rim,
    spokes: spoke,
    spokeCount: 10,
    spokeWidth: 0.72,
    aero: isCab,
    caliper: spec.kind === 'models' ? new THREE.MeshStandardMaterial({ color: '#c4121d', roughness: 0.35 }) : undefined,
  });
  addWheelArches(g, wPositions, spec.wheelR, 0.26, spec.suvCladding ? trim : paintM, Boolean(spec.suvCladding));

  markShadows(g);
  return g;
}

/** Tesla Cybertruck: sharp faceted stainless origami exoskeleton, angular framed side glass, ribbed bed & lightbars. */
function buildCybertruck(paint: THREE.ColorRepresentation, d: number, w: number, h: number): THREE.Group {
  const g = new THREE.Group();
  const hd = d / 2;
  const hw = w / 2;
  const steel = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.5, clearcoat: 0.15 });
  const glass = glassMat('#1d2f44');
  const clad = trimMat('#16171b', 0.78);
  const blackGloss = trimMat('#0b0c10', 0.3);

  // Main sharp origami stainless exoskeleton shell
  const bodyW = w - 0.1;
  const shape = new THREE.Shape();
  shape.moveTo(-hd, 0.42);
  shape.lineTo(-hd + 0.03, 1.0);
  shape.lineTo(-0.34, h);
  shape.lineTo(hd, 1.32);
  shape.lineTo(hd, 0.48);
  shape.lineTo(hd - 0.34, 0.34);
  shape.lineTo(-hd + 0.34, 0.34);
  shape.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: bodyW, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.014, bevelSegments: 1 });
  bodyGeo.translate(0, 0, -bodyW / 2);
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.computeVertexNormals();
  g.add(new THREE.Mesh(bodyGeo, steel));

  // Direct side-profile ExtrudeGeometry for dead-flat raked front windshield + bold stainless A-pillars!
  const wsShape = new THREE.Shape();
  wsShape.moveTo(-hd + 0.06, 1.02);
  wsShape.lineTo(-0.34, h + 0.018);
  wsShape.lineTo(-0.34, h - 0.035);
  wsShape.lineTo(-hd + 0.06, 0.96);
  wsShape.closePath();
  const wsW = bodyW - 0.26;
  const wsGeo = new THREE.ExtrudeGeometry(wsShape, { depth: wsW, bevelEnabled: false });
  wsGeo.translate(0, 0, -wsW / 2);
  wsGeo.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(wsGeo, glass));

  // Direct side-profile ExtrudeGeometry for sloped dark vault tonneau cover (inside proud stainless sail rails!)
  const bedShape = new THREE.Shape();
  bedShape.moveTo(-0.3, h + 0.004);
  bedShape.lineTo(hd - 0.04, 1.335);
  bedShape.lineTo(hd - 0.04, 1.26);
  bedShape.lineTo(-0.3, h - 0.06);
  bedShape.closePath();
  const bedW = bodyW - 0.26;
  const bedGeo = new THREE.ExtrudeGeometry(bedShape, { depth: bedW, bevelEnabled: false });
  bedGeo.translate(0, 0, -bedW / 2);
  bedGeo.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(bedGeo, clad));

  // Sloped ribbed tonneau slats hugging exact bed deck
  const bedSlopeX = -Math.atan2(h - 1.335, hd - 0.04 + 0.3);
  for (let r = 0; r < 6; r++) {
    const fz = 0.1 + r * 0.42;
    const fy = h + 0.006 - ((fz + 0.3) / (hd - 0.04 + 0.3)) * (h + 0.004 - 1.335);
    const rib = roundedBox(bedW - 0.04, 0.016, 0.06, blackGloss, 0.004, 0, fy, fz);
    rib.rotation.x = bedSlopeX;
    g.add(rib);
  }

  // True Angular Side Windows (trapezoidal glass framed cleanly inside stainless doors + full-height black B-pillar!)
  const winShape = new THREE.Shape();
  winShape.moveTo(-1.38, 1.08);
  winShape.lineTo(-0.34, h - 0.13);
  winShape.lineTo(0.86, 1.54);
  winShape.lineTo(0.86, 1.14);
  winShape.closePath();
  const sideGlassGeo = new THREE.ExtrudeGeometry(winShape, { depth: 0.025, bevelEnabled: false });
  sideGlassGeo.rotateY(-Math.PI / 2);
  for (const sx of [-1, 1] as const) {
    const sg = new THREE.Mesh(sideGlassGeo, glass);
    sg.position.x = sx * (bodyW / 2 + 0.012) + 0.0125;
    g.add(sg);
    g.add(roundedBox(0.034, 0.62, 0.1, blackGloss, 0.004, sx * (bodyW / 2 + 0.018), 1.4, -0.24));
    g.add(roundedBox(0.16, 0.09, 0.13, clad, 0.012, sx * (hw + 0.04), 1.07, -1.26));
  }

  // Flat-top hexagonal/trapezoidal black wheel arch flares + lower rocker ONLY BETWEEN wheels (never crossing tires!)
  const ctArch = new THREE.Shape();
  ctArch.moveTo(-0.62, -0.05);
  ctArch.lineTo(-0.46, 0.54);
  ctArch.lineTo(0.46, 0.54);
  ctArch.lineTo(0.62, -0.05);
  ctArch.lineTo(0.48, -0.05);
  ctArch.lineTo(0.36, 0.42);
  ctArch.lineTo(-0.36, 0.42);
  ctArch.lineTo(-0.48, -0.05);
  ctArch.closePath();
  const ctArchGeo = new THREE.ExtrudeGeometry(ctArch, { depth: 0.065, bevelEnabled: false });
  ctArchGeo.rotateY(-Math.PI / 2);
  for (const sx of [-1, 1] as const) {
    g.add(roundedBox(0.06, 0.16, 1.98, clad, 0.01, sx * (hw - 0.02), 0.42, 0));
    for (const wz of [-d * 0.32, d * 0.31]) {
      const a = new THREE.Mesh(ctArchGeo, clad);
      a.position.set(sx * (bodyW / 2 + 0.025) + 0.03, 0.45, wz);
      g.add(a);
    }
  }

  // Iconic Full-Width Front White LED Light Bar (Photo 1 center) + lower bumper headlights & skid bumper
  g.add(roundedBox(w - 0.06, 0.055, 0.05, lightMat(4.6, 4.8, 5.2), 0.008, 0, 1.0, -hd - 0.015));
  g.add(roundedBox(w * 0.94, 0.24, 0.14, clad, 0.015, 0, 0.49, -hd + 0.01));
  for (const sx of [-1, 1] as const) {
    g.add(roundedBox(0.24, 0.04, 0.05, lightMat(2.8, 2.9, 3.1), 0.008, sx * (hw * 0.68), 0.62, -hd));
  }

  // Proud Full-Width Rear Red LED Tailgate Bar + black step bumper
  g.add(roundedBox(w - 0.06, 0.055, 0.05, lightMat(3.4, 0.1, 0.12), 0.01, 0, 1.26, hd + 0.025));
  g.add(roundedBox(w * 0.94, 0.22, 0.12, clad, 0.015, 0, 0.49, hd + 0.01));

  // Chunky off-road tires with geometric black 7-spoke Cyber wheel covers
  const rim = new THREE.MeshStandardMaterial({ color: '#1b1d22', metalness: 0.45, roughness: 0.65 });
  const spoke = new THREE.MeshStandardMaterial({ color: '#272a30', metalness: 0.5, roughness: 0.55 });
  addWheelSet(
    g,
    [[-w * 0.42, 0.44, -d * 0.32], [w * 0.42, 0.44, -d * 0.32], [-w * 0.42, 0.44, d * 0.31], [w * 0.42, 0.44, d * 0.31]],
    { radius: 0.44, width: 0.32, rim, spokes: spoke, spokeCount: 7, spokeWidth: 1.5, aero: false },
  );
  markShadows(g);
  return g;
}

/** Tesla Cybercab: metallic champagne gold autonomous 2-seat wedge coupe (mirrorless, angular Kammback rear). */
function buildCybercab(d: number, w: number): THREE.Group {
  const keys: SectionKey[] = [
    { z: -2.20, hw: 0.72, yb: 0.24, ym: 0.41, yt: 0.47, tw: 0.60 },
    { z: -2.00, hw: 0.91, yb: 0.19, ym: 0.53, yt: 0.64, tw: 0.79 },
    { z: -1.35, hw: 0.96, yb: 0.18, ym: 0.70, yt: 0.82, tw: 0.85 },
    { z: 0.18, hw: 0.96, yb: 0.18, ym: 0.74, yt: 0.89, tw: 0.85 },
    { z: 1.44, hw: 0.95, yb: 0.21, ym: 0.76, yt: 0.88, tw: 0.84 },
    { z: 2.04, hw: 0.87, yb: 0.27, ym: 0.70, yt: 0.81, tw: 0.78 },
    { z: 2.20, hw: 0.77, yb: 0.32, ym: 0.63, yt: 0.74, tw: 0.69 },
  ];
  const cabin: SectionKey[] = [
    { z: -0.94, hw: 0.80, yb: 0.75, ym: 0.81, yt: 0.85, tw: 0.71 },
    { z: -0.50, hw: 0.79, yb: 0.79, ym: 0.95, yt: 1.18, tw: 0.69 },
    { z: -0.06, hw: 0.78, yb: 0.82, ym: 1.01, yt: 1.35, tw: 0.68 },
    { z: 0.42, hw: 0.78, yb: 0.83, ym: 1.01, yt: 1.36, tw: 0.68 },
    { z: 0.92, hw: 0.78, yb: 0.84, ym: 0.98, yt: 1.24, tw: 0.69 },
    { z: 1.54, hw: 0.79, yb: 0.83, ym: 0.91, yt: 1.00, tw: 0.71 },
    { z: 2.02, hw: 0.80, yb: 0.80, ym: 0.85, yt: 0.87, tw: 0.73 },
  ];
  return buildSedan(
    {
      kind: 'cybercab',
      body: keys,
      cabin,
      bodyNb: 6.6,
      bodyNt: 3.8,
      cabNb: 4.6,
      cabNt: 3.6,
      zAStart: -0.88,
      zATop: -0.06,
      zCStart: 0.94,
      zCEnd: 1.94,
      bPillarZ: 0.32,
      wheelZ: [-1.35, 1.35],
      wheelR: 0.33,
      wheelX: 0.82,
      tailY: 0.74,
      tailW: 1.56,
      rearZ: 2.2,
      mirrors: false,
      lightBarRear: true,
      frontBar: true,
    },
    '#ceb277',
    d,
    w,
  );
}

/**
 * Tesla Semi (matches reference Semi photo):
 * Liquid silver bullet cab with full wheel-well clearance, broad upper wind fairing flush to trailer,
 * flush wraparound windshield + upward-swept side glass, bright vertical L-shaped corner LED headlamps,
 * black aero skirts, aluminum-ribbed trailer, mudflaps, and anchored rear DOT/ICC underride bumper.
 */
function buildSemi(paint: THREE.ColorRepresentation, d: number, w: number, h: number, trailerPaint: THREE.ColorRepresentation): THREE.Group {
  const g = new THREE.Group();
  const cabEndRel = 3.85;
  const front = -d / 2;
  const hw = w / 2;
  const cabKeys: SectionKey[] = [
    { z: front, hw: 0.88, yb: 0.40, ym: 0.76, yt: 0.96, tw: 0.72 },
    { z: front + 0.24, hw: 1.12, yb: 0.38, ym: 1.04, yt: 1.46, tw: 0.94 },
    { z: front + 1.00, hw: 1.22, yb: 0.38, ym: 1.40, yt: 2.48, tw: 1.04 },
    { z: front + 1.98, hw: 1.24, yb: 0.40, ym: 1.58, yt: 3.24, tw: 1.14 },
    { z: front + 2.98, hw: 1.24, yb: 0.42, ym: 1.65, yt: h, tw: 1.18 },
    { z: front + cabEndRel, hw: 1.24, yb: 0.44, ym: 1.65, yt: h, tw: 1.18 },
  ];
  const cabNb = 6.4;
  const cabNt = 3.4;
  const cabMat = paintMat(paint, { metalness: 0.68, roughness: 0.2, clearcoat: 1 });
  const skirtMat = trimMat('#0d0f13', 0.28);
  const darkMetal = trimMat('#262b34', 0.45);
  const railMat = paintMat('#cfd6df', { metalness: 0.8, roughness: 0.28 });
  const glass = glassMat('#182a3e');
  const whiteLed = lightMat(3.8, 4.0, 4.4);

  // Sculpted wide-shouldered bullet cab with true steer & drive wheel-well clearances
  g.add(
    new THREE.Mesh(
      loftGeometry(cabKeys, {
        nb: cabNb,
        nt: cabNt,
        sections: 64,
        points: 34,
        wheelWells: [
          { z: front + 1.05, y: 0.5, r: 0.56 },
          { z: front + 3.05, y: 0.5, r: 0.56 },
        ],
      }),
      cabMat,
    ),
  );

  // Flush wraparound dark front cockpit windshield
  g.add(
    new THREE.Mesh(
      buildSolidBand(cabKeys, cabNb, cabNt, front + 0.42, front + 1.52, () => 0.14, () => Math.PI - 0.14, -0.004, 0.018, 18, 14, 1),
      glass,
    ),
  );

  // Upward-swept trapezoidal side windows + camera pods + door seam
  const sideWinZ0 = front + 1.04;
  const sideWinZ1 = front + 2.55;
  for (const side of [-1, 1] as const) {
    g.add(
      new THREE.Mesh(
        buildSolidBand(
          cabKeys,
          cabNb,
          cabNt,
          sideWinZ0,
          sideWinZ1,
          (u) => 0.02 + u * 0.24,
          () => 0.45,
          -0.004,
          0.016,
          14,
          6,
          side,
        ),
        glass,
      ),
    );
    const camX = surfaceXAt(cabKeys, front + 2.5, 2.22, cabNb, cabNt);
    g.add(roundedBox(0.12, 0.045, 0.085, skirtMat, 0.014, side * (camX + 0.03), 2.22, front + 2.5));
    const doorSeamX = surfaceXAt(cabKeys, front + 2.1, 1.15, cabNb, cabNt);
    g.add(roundedBox(0.015, 0.9, 0.015, darkMetal, 0.004, side * (doorSeamX + 0.005), 1.15, front + 2.56));
  }

  // Exact proud Tesla badge & bright L-shaped LED headlights sitting flush on the curved front cheeks
  const badgeTop = sampleKeys(cabKeys, front + 0.16).yt;
  addTeslaBadge(g, badgeTop + 0.012, front + 0.16, -0.62, 1.18);
  g.add(roundedBox(1.88, 0.13, 0.18, skirtMat, 0.015, 0, 0.44, front + 0.06));
  const ledX = surfaceXAt(cabKeys, front + 0.1, 0.78, cabNb, cabNt) - 0.04;
  for (const sx of [-1, 1] as const) {
    const vLed = roundedBox(0.048, 0.28, 0.085, whiteLed, 0.01, sx * ledX, 0.79, front + 0.09);
    vLed.rotation.set(0.34, sx * -0.42, sx * -0.06);
    const hLed = roundedBox(0.22, 0.048, 0.085, whiteLed, 0.01, sx * (ledX - 0.1), 0.64, front + 0.035);
    hLed.rotation.y = sx * -0.24;
    g.add(vLed, hLed);
  }
  for (const ax of [-0.22, 0, 0.22]) {
    g.add(roundedBox(0.065, 0.025, 0.04, lightMat(2.8, 1.5, 0.2), 0.008, ax, 2.46, front + 1.0));
  }

  // Matte-black continuous lower cab aero skirts strictly between wheels
  const tStart = front + cabEndRel - 0.04;
  const tLen = d / 2 - tStart;
  for (const sx of [-1, 1] as const) {
    g.add(roundedBox(0.06, 0.54, 0.88, skirtMat, 0.015, sx * 1.21, 0.50, front + 2.05));
    g.add(roundedBox(0.06, 0.70, tLen * 0.52, skirtMat, 0.015, sx * (hw - 0.03), 0.60, tStart + tLen * 0.3));
    // Tandem rear wheel mudflap
    g.add(roundedBox(0.34, 0.42, 0.04, skirtMat, 0.008, sx * 0.96, 0.36, d / 2 - 0.48));
  }
  g.add(roundedBox(w * 0.74, 0.95, 0.36, skirtMat, 0.03, 0, 1.4, front + cabEndRel));

  // Realistic crisp box trailer: aluminum top/bottom rub rails, vertical panel ribs, rear door latches, lights & DOT ICC bar
  const trailerMat = paintMat(trailerPaint, { metalness: 0.2, roughness: 0.34, clearcoat: 0.35, envMapIntensity: 1.15 });
  const boxH = h - 0.98;
  const boxCenterY = 0.98 + boxH / 2;
  const boxCenterZ = tStart + tLen / 2;
  g.add(roundedBox(w, boxH, tLen, trailerMat, 0.04, 0, boxCenterY, boxCenterZ));

  // Brushed-aluminum perimeter rails & vertical corrugated side seams
  for (const ry of [1.02, h - 0.04]) {
    g.add(roundedBox(w + 0.03, 0.075, tLen + 0.02, railMat, 0.01, 0, ry, boxCenterZ));
  }
  const ribCount = 5;
  for (let i = 1; i < ribCount; i++) {
    const rz = tStart + (i / ribCount) * tLen;
    for (const sx of [-1, 1] as const) {
      g.add(roundedBox(0.014, boxH - 0.14, 0.024, railMat, 0.003, sx * (hw + 0.004), boxCenterY, rz));
    }
  }
  // Rear twin door center seam, locking rods, hinges, clearance lights, taillight strip & ICC bumper
  for (const rx of [-0.14, 0.14]) {
    g.add(roundedBox(0.028, boxH - 0.18, 0.03, chromeMaterial(), 0.006, rx, boxCenterY, d / 2 + 0.015));
  }
  g.add(roundedBox(0.02, boxH - 0.2, 0.02, darkMetal, 0.004, 0, boxCenterY, d / 2 + 0.01));
  g.add(roundedBox(w * 0.92, 0.06, 0.05, lightMat(2.5, 0.09, 0.1), 0.015, 0, 1.14, d / 2 + 0.02));
  g.add(roundedBox(w * 0.88, 0.04, 0.03, lightMat(2.2, 0.1, 0.1), 0.01, 0, 0.62, d / 2 + 0.02));
  for (const sx of [-1, 1] as const) {
    g.add(roundedBox(0.14, 0.08, 0.04, lightMat(4.5, 2.0, 0.2), 0.015, sx * (hw - 0.14), h - 0.12, d / 2 + 0.02));
    // Vertical steel struts dropping cleanly from trailer sill to anchor the ICC underride bumper
    g.add(roundedBox(0.08, 0.42, 0.08, darkMetal, 0.01, sx * 0.62, 0.78, d / 2 - 0.05));
  }
  g.add(roundedBox(w * 0.86, 0.11, 0.10, darkMetal, 0.015, 0, 0.56, d / 2 - 0.03));
  g.add(roundedBox(w * 0.92, 0.12, 0.10, skirtMat, 0.015, 0, 0.98, d / 2 - 0.02));

  // Flush matte-black aero wheel covers
  const semiRim = cachedMat('semi-rim', () => new THREE.MeshStandardMaterial({ color: '#1a1c21', metalness: 0.45, roughness: 0.45 }));
  const wx = w * 0.435;
  addWheelSet(
    g,
    [
      [-wx, 0.5, front + 1.05], [wx, 0.5, front + 1.05],
      [-wx, 0.5, front + 3.05], [wx, 0.5, front + 3.05],
      [-wx, 0.5, d / 2 - 2.3], [wx, 0.5, d / 2 - 2.3],
      [-wx, 0.5, d / 2 - 1.2], [wx, 0.5, d / 2 - 1.2],
    ],
    { radius: 0.5, width: 0.28, rim: semiRim, aero: true },
  );
  markShadows(g);
  return g;
}

export type FleetModel = 'model3' | 'models' | 'modely' | 'modelx' | 'cybertruck' | 'cybercab' | 'semi' | 'roadster';

/** Build one fleet vehicle sized to the logic collision box (w, h, d), bottom at y = 0, rear facing +Z. */
export function buildFleetVehicle(model: FleetModel, variant: number, dim: { w: number; h: number; d: number }): THREE.Group {
  const paint = FLEET_PAINTS[Math.abs(variant) % FLEET_PAINTS.length];
  let built: THREE.Group;
  switch (model) {
    case 'model3':
      built = buildSedan(SPEC_MODEL3, paint, dim.d, dim.w);
      break;
    case 'models':
      built = buildSedan(SPEC_MODELS, paint, dim.d, dim.w);
      break;
    case 'modely': {
      const yPaints = ['#16181f', '#4b4f56', '#e9ebee', '#1b3a7a', '#9e0f17', '#16181f', '#a9adb3', '#16181f'];
      built = buildSedan(SPEC_MODELY, yPaints[Math.abs(variant) % yPaints.length], dim.d, dim.w);
      break;
    }
    case 'modelx':
      built = buildSedan(SPEC_MODELX, paint, dim.d, dim.w);
      break;
    case 'cybertruck': {
      const steel = ['#b9bec5', '#c2c6cc', '#aeb3ba', '#1d1e22', '#b9bec5', '#92979e', '#c0c4ca', '#262b34'];
      built = buildCybertruck(steel[Math.abs(variant) % steel.length], dim.d, dim.w, dim.h);
      break;
    }
    case 'cybercab':
      built = buildCybercab(dim.d, dim.w);
      break;
    case 'semi': {
      const cabs = ['#d8dde4', '#e9ebee', '#d8dde4', '#c6ccd4', '#1b3a7a', '#14161b', '#d8dde4', '#e9ebee'];
      const trailers = ['#eceff3', '#f2f4f7', '#e2e6ec', '#eceff3'];
      built = buildSemi(cabs[Math.abs(variant) % cabs.length], dim.d, dim.w, dim.h, trailers[Math.abs(variant) % trailers.length]);
      break;
    }
    case 'roadster':
    default: {
      const paints = ['#eef0f3', '#9e0f17', '#1b3a7a', '#121318', '#a9adb3', '#c98a3a', '#2d6b4f', '#eef0f3'];
      const r = buildRoadster2026(paints[Math.abs(variant) % paints.length], { detail: 'low' });
      r.root.scale.set(dim.w / 1.96, 1, dim.d / 4.24);
      const holder = new THREE.Group();
      holder.add(r.root);
      built = holder;
      break;
    }
  }
  return mergeStaticGroup(built);
}
