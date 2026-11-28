import * as THREE from 'three';
import { isCarBuilderMobile, lightMat, mergeStaticGroup, paintMat, trimMat } from './carBuilder';

export interface LaunchStarshipRig {
  root: THREE.Group;
  body: THREE.Group;
  plumeGroup: THREE.Group;
  sideFlare: THREE.Mesh;
}

export interface SuperHeavyBoosterRig {
  root: THREE.Group;
  body: THREE.Group;
  plume33: THREE.Group;
  plumeLand: THREE.Group;
  sideFlare: THREE.Mesh;
  cryoFrost: THREE.Mesh;
}

export interface StarshipUpperStageRig {
  root: THREE.Group;
  body: THREE.Group;
  fwdFlapL: THREE.Group;
  fwdFlapR: THREE.Group;
  aftFlapL: THREE.Group;
  aftFlapR: THREE.Group;
  landingLegs: THREE.Group;
  plumeGroup: THREE.Group;
  sideFlare: THREE.Mesh;
  bellyPlasma: THREE.Mesh;
}

export interface FullStackRig {
  root: THREE.Group;
  booster: SuperHeavyBoosterRig;
  ship: StarshipUpperStageRig;
  hotStageFlash: THREE.Mesh;
}

export interface MechazillaTowerRig {
  root: THREE.Group;
  carriage: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  /** Ship Quick Disconnect lattice arm at y = 33.5 m (`0` = engaged on stack, `+1.05` = retracted clear at liftoff). */
  qdArm: THREE.Group;
  beacon: THREE.Mesh;
  catchHeightY: number;
  padOffsetX: number;
}

const R_STARSHIP = 1.85; // ~9 m diameter at 1:2.43 scale

function plumeMat(r: number, g: number, b: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function plumeLatheDown(radius: number, length: number, segs: number, shockAmp = 0.14): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const envelope = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 0.85);
    const shock = 1 + shockAmp * Math.sin(t * Math.PI * 6) * (1 - t);
    pts.push(new THREE.Vector2(Math.max(0.01, radius * envelope * shock), -t * length));
  }
  return new THREE.LatheGeometry(pts, segs);
}

let tpsTileTexture: THREE.CanvasTexture | null = null;
function getTpsTileTexture(): THREE.CanvasTexture | null {
  if (tpsTileTexture) return tpsTileTexture;
  if (typeof document === 'undefined') return null;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#12151d';
  g.fillRect(0, 0, S, S);
  const dx = 16;
  const dy = 14;
  g.strokeStyle = '#202634';
  g.lineWidth = 1.25;
  for (let row = -1; row <= S / dy + 1; row++) {
    const cy = row * dy;
    const xOff = row % 2 === 0 ? 0 : dx * 0.5;
    for (let col = -1; col <= S / dx + 1; col++) {
      const cx = col * dx + xOff;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * 7.8;
        const py = cy + Math.sin(a) * 7.8;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 11);
  tex.colorSpace = THREE.SRGBColorSpace;
  tpsTileTexture = tex;
  return tex;
}

let cryoFrostTexture: THREE.CanvasTexture | null = null;
function getCryoFrostTexture(): THREE.CanvasTexture | null {
  if (cryoFrostTexture) return cryoFrostTexture;
  if (typeof document === 'undefined') return null;
  const W = 128;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(218, 238, 255, 0)');
  grad.addColorStop(0.08, 'rgba(222, 240, 255, 0.72)');
  grad.addColorStop(0.46, 'rgba(214, 236, 255, 0.88)');
  grad.addColorStop(0.52, 'rgba(195, 224, 250, 0.36)'); // intertank warm band
  grad.addColorStop(0.58, 'rgba(222, 240, 255, 0.86)');
  grad.addColorStop(0.92, 'rgba(218, 238, 255, 0.72)');
  grad.addColorStop(1, 'rgba(218, 238, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cryoFrostTexture = tex;
  return tex;
}

function makeShipTpsMat(mobile: boolean): THREE.Material {
  const tex = mobile ? null : getTpsTileTexture();
  if (!tex) return trimMat('#141720', 0.86);
  return new THREE.MeshStandardMaterial({
    map: tex,
    color: '#ffffff',
    roughness: 0.88,
    metalness: 0.08,
    envMapIntensity: 0.75,
  });
}

function ogiveRadius(rBase: number, t: number): number {
  return rBase * Math.pow(Math.max(0.004, Math.cos(Math.max(0, Math.min(1, t)) * Math.PI * 0.495)), 0.74);
}

function makeVerticalShipProfile(rScale: number, mobile: boolean): THREE.Vector2[] {
  const r = R_STARSHIP * rScale;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(r, 0.4),
    new THREE.Vector2(r, 12.6),
  ];
  const ogiveSteps = mobile ? 9 : 16;
  for (let i = 1; i <= ogiveSteps; i++) {
    const t = i / ogiveSteps;
    const y = 12.6 + t * 8.6;
    pts.push(new THREE.Vector2(Math.max(0.03, ogiveRadius(r, t)), y));
  }
  return pts;
}

function disableShadows(obj: THREE.Object3D): void {
  obj.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = false;
      c.receiveShadow = false;
    }
  });
}

function buildTrapezoidalFlap(
  pts: Array<[number, number]>,
  hingeLength: number,
  hingeOffset: [number, number, number],
  hingeTiltZ: number,
  stainless: THREE.Material,
  tpsMat: THREE.Material,
  darkMetal: THREE.Material,
  mobile: boolean,
): THREE.Group {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const content = new THREE.Group();
  const extrudeOpts = {
    depth: 0.045,
    bevelEnabled: !mobile,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
  };
  const leeGeo = new THREE.ExtrudeGeometry(shape, extrudeOpts);
  const leeMesh = new THREE.Mesh(leeGeo, stainless);
  leeMesh.position.z = 0.004;
  content.add(leeMesh);

  const windGeo = new THREE.ExtrudeGeometry(shape, extrudeOpts);
  const windMesh = new THREE.Mesh(windGeo, tpsMat);
  windMesh.position.z = -0.049;
  content.add(windMesh);

  const fairing = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.11, hingeLength, 4, mobile ? 6 : 10),
    darkMetal,
  );
  fairing.position.set(hingeOffset[0], hingeOffset[1], hingeOffset[2]);
  fairing.rotation.z = hingeTiltZ;
  content.add(fairing);

  return mergeStaticGroup(content);
}

/**
 * Horizontal Starship in Bellyflop aerobraking mode (in-highway surfable obstacle):
 * - Refined brushed stainless dorsal skin + subtle barrel weld seams & dorsal spine
 * - Matte-black hexagonal ceramic TPS heatshield belly
 * - Subtle illuminated silver-cyan dorsal guide strip (replaces cartoon cabin windows)
 * - Swept Block-2 forward & aft flaps with stainless top, TPS underside & hinge fairings
 * - Dark recessed 6-Raptor aft bay + warm underbelly compression plasma shimmer
 * Bottom rests at y = 0, nose points toward -Z, aft engine bay faces +Z camera.
 */
export function buildStarshipBellyflopMesh(): THREE.Group {
  const mobile = isCarBuilderMobile();
  const root = new THREE.Group();
  const body = new THREE.Group();
  const centerY = 1.08;
  body.position.set(0, centerY, 0);

  const rBody = 1.02;
  const stainless = paintMat('#cfd8e3', { metalness: 0.92, roughness: 0.21, clearcoat: 0.35, envMapIntensity: 1.55 });
  const stainlessSeam = paintMat('#8c96a4', { metalness: 0.88, roughness: 0.3, clearcoat: 0.22 });
  const tpsMat = makeShipTpsMat(mobile);
  const tpsFlapMat = trimMat('#141720', 0.86);
  const darkMetal = trimMat('#181c26', 0.48);
  const guideGlow = lightMat(0.95, 1.85, 2.35);
  const nozzleGlow = lightMat(1.15, 0.75, 2.4);

  const ogiveLen = 4.2;
  const ogiveStartZ = -1.45;
  const makeHullProfile = (rScale: number): THREE.Vector2[] => {
    const pts: THREE.Vector2[] = [];
    pts.push(new THREE.Vector2(rBody * rScale, -5.65));
    pts.push(new THREE.Vector2(rBody * rScale, -ogiveStartZ));
    const steps = mobile ? 9 : 16;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const y = -ogiveStartZ + t * ogiveLen;
      pts.push(new THREE.Vector2(Math.max(0.015, ogiveRadius(rBody * rScale, t)), y));
    }
    return pts;
  };

  const rSegs = mobile ? 14 : 26;
  const dorsalGeo = new THREE.LatheGeometry(makeHullProfile(1.0), rSegs, -Math.PI * 0.52, Math.PI * 1.04);
  dorsalGeo.rotateX(-Math.PI / 2);
  body.add(new THREE.Mesh(dorsalGeo, stainless));

  const bellyGeo = new THREE.LatheGeometry(makeHullProfile(1.022), rSegs, Math.PI * 0.5, Math.PI);
  bellyGeo.rotateX(-Math.PI / 2);
  body.add(new THREE.Mesh(bellyGeo, tpsMat));

  // Aft skirt & recessed dark thrust bulkhead
  const skirtOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(rBody * 1.02, rBody * 1.02, 0.42, mobile ? 16 : 28, 1, true).rotateX(Math.PI / 2),
    tpsFlapMat,
  );
  skirtOuter.position.set(0, 0, 5.44);
  body.add(skirtOuter);

  const thrustBulkhead = new THREE.Mesh(
    new THREE.CircleGeometry(rBody * 0.99, mobile ? 14 : 24),
    darkMetal,
  );
  thrustBulkhead.position.set(0, 0, 5.34);
  body.add(thrustBulkhead);

  // Subtle stainless orbital barrel weld seams & dorsal spine raceway
  for (const rz of [-1.2, 0.25, 1.7, 3.15, 4.6]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(rBody * 1.012, 0.015, 5, mobile ? 14 : 24, Math.PI),
      stainlessSeam,
    );
    ring.position.set(0, 0.01, rz);
    body.add(ring);
  }
  const dorsalSpine = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 6.9), stainlessSeam);
  dorsalSpine.position.set(0, rBody * 0.99, 1.95);
  body.add(dorsalSpine);

  // Subtle illuminated silver-cyan dorsal guide strip (replaces cartoon cabin windows)
  const guideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 6.4), guideGlow);
  guideStrip.position.set(0, rBody * 1.026, 1.85);
  body.add(guideStrip);
  for (let i = 0; i < 4; i++) {
    const zFront = -2.05 - i * 0.66;
    const zBack = zFront + 0.6;
    const tFront = Math.max(0, Math.min(1, (ogiveStartZ - zFront) / ogiveLen));
    const tBack = Math.max(0, Math.min(1, (ogiveStartZ - zBack) / ogiveLen));
    const rN = ogiveRadius(rBody, tFront);
    const rPrev = ogiveRadius(rBody, tBack);
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.024, 0.62), guideGlow);
    seg.position.set(0, (rN + rPrev) * 0.5 + 0.014, (zFront + zBack) * 0.5);
    seg.rotation.x = -Math.atan2(rPrev - rN, 0.6);
    body.add(seg);
  }

  // Block-2 leeward-angled swept forward flaps + swept aft flaps
  const makeHorizontalFlap = (
    zRootFront: number,
    zRootBack: number,
    xAttach: number,
    spanX: number,
    chordTipZ: number,
    side: -1 | 1,
    dihedral: number,
    yAttach: number,
    taperFront = 0.55,
  ) => {
    const rootLen = zRootBack - zRootFront;
    const embedX = -side * 0.44;
    const shape = new THREE.Shape();
    shape.moveTo(embedX, 0);
    shape.lineTo(embedX, -rootLen);
    shape.lineTo(side * spanX, -rootLen + chordTipZ * 0.14);
    shape.lineTo(side * spanX, -chordTipZ * taperFront);
    shape.closePath();

    const fg = new THREE.Group();
    fg.position.set(xAttach, yAttach, zRootFront);
    fg.rotation.z = side * dihedral;

    const topGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.052, bevelEnabled: false });
    topGeo.rotateX(-Math.PI / 2);
    const topMesh = new THREE.Mesh(topGeo, stainless);
    topMesh.position.y = 0.022;
    fg.add(topMesh);

    const botGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.048, bevelEnabled: false });
    botGeo.rotateX(-Math.PI / 2);
    const botMesh = new THREE.Mesh(botGeo, tpsFlapMat);
    botMesh.position.y = -0.024;
    fg.add(botMesh);

    const fairing = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.095, rootLen * 0.64, 4, 8).rotateX(Math.PI / 2),
      darkMetal,
    );
    fairing.position.set(side * 0.02, 0.02, rootLen * 0.54);
    fg.add(fairing);
    return fg;
  };

  for (const sx of [-1, 1] as const) {
    // Swept Block-2 leeward forward nose flaps
    body.add(makeHorizontalFlap(-4.05, -2.55, sx * 0.54, 0.94, 0.66, sx, 0.52, 0.22, 0.72));
    // Swept aft flaps
    body.add(makeHorizontalFlap(2.45, 5.45, sx * 0.9, 1.72, 1.32, sx, 0.42, 0.08, 0.55));
  }

  // Dark recessed 6-Raptor aft bay (3 inner Sea-Level Raptors + 3 outer RVac bells)
  const bellGeoSmall = new THREE.CylinderGeometry(0.13, 0.21, 0.34, mobile ? 10 : 14, 1, true).rotateX(Math.PI / 2);
  const bellGeoVac = new THREE.CylinderGeometry(0.22, 0.34, 0.4, mobile ? 10 : 16, 1, true).rotateX(Math.PI / 2);
  const bellMat = new THREE.MeshStandardMaterial({ color: '#3b4250', metalness: 0.88, roughness: 0.32, side: THREE.DoubleSide });
  const glowRingGeo = new THREE.TorusGeometry(0.135, 0.024, 6, 12);

  for (let i = 0; i < 3; i++) {
    const aSL = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const sx = Math.cos(aSL) * 0.27;
    const sy = Math.sin(aSL) * 0.27;
    const sl = new THREE.Mesh(bellGeoSmall, bellMat);
    sl.position.set(sx, sy, 5.47);
    const ring = new THREE.Mesh(glowRingGeo, nozzleGlow);
    ring.position.set(sx, sy, 5.6);
    body.add(sl, ring);

    const aVac = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const vx = Math.cos(aVac) * 0.56;
    const vy = Math.sin(aVac) * 0.56;
    const rvac = new THREE.Mesh(bellGeoVac, bellMat);
    rvac.position.set(vx, vy, 5.44);
    body.add(rvac);
  }

  // Warm atmospheric compression plasma shimmer hugging the windward belly
  const plasmaGeo = new THREE.LatheGeometry(makeHullProfile(1.06), mobile ? 10 : 18, Math.PI * 0.62, Math.PI * 0.76);
  plasmaGeo.rotateX(-Math.PI / 2);
  const plasma = new THREE.Mesh(plasmaGeo, plumeMat(1.85, 0.68, 0.22, 0.24));
  body.add(plasma);

  root.add(body);
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh) {
      const transparent = (m.material as THREE.Material).transparent;
      m.castShadow = !mobile && !transparent;
      m.receiveShadow = !mobile && !transparent;
    }
  });
  return mergeStaticGroup(root);
}

/**
 * SpaceX Super Heavy Booster (Stage 1, ~71 m scaled to y = 0..29.3 m at r = 1.85 m):
 * - Brushed stainless tank barrel (y = 0.5..27.6) with weld-seam rings + toggled cryoFrost wrap
 * - Twin dark-steel COPV chine raceways
 * - 4 Titanium Grid Fins at y = 25.8 m (90 deg apart, waffle lattice on desktop)
 * - 2 Structural Catch Pins at y = 24.7 m (+Z / -Z flanks) for Mechazilla chopsticks
 * - Vented Hot-Staging Ring (y = 27.6..29.3 m) with open blast vents
 * - Aft heatshield skirt + 33-Raptor cluster (20 outer + 13 inner bells)
 * - Dual plumes: plume33 (33-Raptor liftoff) & plumeLand (13->3 Raptor catch burn + sideFlare)
 */
export function buildSuperHeavyBoosterRig(mobile: boolean): SuperHeavyBoosterRig {
  const root = new THREE.Group();
  const bodyProto = new THREE.Group();

  const stainless = paintMat('#d4dde8', { metalness: 0.92, roughness: 0.21, clearcoat: 0.35, envMapIntensity: 1.55 });
  const stainlessSeam = paintMat('#909aa8', { metalness: 0.88, roughness: 0.29, clearcoat: 0.22 });
  const gunmetal = trimMat('#252b37', 0.42);
  const darkMetal = trimMat('#141821', 0.56);
  const bellMat = new THREE.MeshStandardMaterial({
    color: '#343b48',
    metalness: 0.88,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });

  const rSegs = mobile ? 14 : 26;
  // Main brushed stainless tank barrel (y = 0.5 .. 27.6)
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(R_STARSHIP, R_STARSHIP, 27.1, rSegs, 1, false), stainless);
  cyl.position.y = 14.05;
  bodyProto.add(cyl);

  // Subtle orbital weld-seam barrel rings every ~2.6 m
  const seamGeo = new THREE.TorusGeometry(R_STARSHIP + 0.008, 0.018, 4, rSegs).rotateX(Math.PI / 2);
  for (let y = 3.0; y <= 26.6; y += 2.6) {
    const seam = new THREE.Mesh(seamGeo, stainlessSeam);
    seam.position.y = y;
    bodyProto.add(seam);
  }

  // Twin vertical black/dark-steel COPV chine raceways on opposite +/-X flanks
  const chineGeo = new THREE.BoxGeometry(0.28, 22.0, 0.34);
  const chineCapGeo = new THREE.ConeGeometry(0.18, 0.65, 6);
  for (const sx of [-1, 1] as const) {
    const chine = new THREE.Mesh(chineGeo, darkMetal);
    chine.position.set(sx * (R_STARSHIP + 0.05), 12.6, 0);
    const capTop = new THREE.Mesh(chineCapGeo, darkMetal);
    capTop.position.set(sx * (R_STARSHIP + 0.04), 23.9, 0);
    bodyProto.add(chine, capTop);
    if (!mobile) {
      for (const cy of [4.2, 8.6, 13.0, 17.4, 21.8]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.42), gunmetal);
        rib.position.set(sx * (R_STARSHIP + 0.05), cy, 0);
        bodyProto.add(rib);
      }
    }
  }

  // 2 Structural Catch Pins / Lifting Points at y = 24.7 m (+/-Z flanks)
  const saddleGeo = new THREE.BoxGeometry(0.56, 0.54, 0.22);
  const pinGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.78, mobile ? 8 : 14).rotateX(Math.PI / 2);
  const flangeGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.1, mobile ? 8 : 14).rotateX(Math.PI / 2);
  const gussetGeo = new THREE.BoxGeometry(0.32, 0.46, 0.22);
  for (const sz of [-1, 1] as const) {
    const saddle = new THREE.Mesh(saddleGeo, gunmetal);
    saddle.position.set(0, 24.7, sz * (R_STARSHIP - 0.02));
    const pin = new THREE.Mesh(pinGeo, gunmetal);
    pin.position.set(0, 24.7, sz * (R_STARSHIP + 0.4));
    const flange = new THREE.Mesh(flangeGeo, darkMetal);
    flange.position.set(0, 24.7, sz * (R_STARSHIP + 0.78));
    const gusset = new THREE.Mesh(gussetGeo, darkMetal);
    gusset.position.set(0, 24.3, sz * (R_STARSHIP + 0.08));
    gusset.rotation.x = sz * -0.45;
    bodyProto.add(saddle, pin, flange, gusset);
  }

  // 4 Titanium Grid Fins mounted 90 deg apart at y = 25.8 m (45 deg offset from +/-Z catch pins)
  const finSpan = 1.55;
  const finWidth = 1.12;
  const finThick = 0.14;
  const bossGeo = new THREE.CylinderGeometry(0.26, 0.3, 0.34, mobile ? 8 : 12).rotateZ(Math.PI / 2);
  const sideBarGeo = new THREE.BoxGeometry(finSpan, finThick, 0.09);
  const endBarGeo = new THREE.BoxGeometry(0.09, finThick, finWidth);
  const crossSpanGeo = new THREE.BoxGeometry(finSpan - 0.12, finThick * 0.72, 0.045);
  const crossChordGeo = new THREE.BoxGeometry(0.045, finThick * 0.72, finWidth - 0.12);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const fin = new THREE.Group();
    fin.position.set(Math.cos(ang) * R_STARSHIP, 25.8, Math.sin(ang) * R_STARSHIP);
    fin.rotation.y = -ang;

    const boss = new THREE.Mesh(bossGeo, darkMetal);
    boss.position.set(0.06, 0, 0);
    fin.add(boss);

    const rootBar = new THREE.Mesh(endBarGeo, gunmetal);
    rootBar.position.set(0.22, 0, 0);
    const tipBar = new THREE.Mesh(endBarGeo, gunmetal);
    tipBar.position.set(0.22 + finSpan - 0.05, 0, 0);
    fin.add(rootBar, tipBar);

    for (const sz of [-1, 1] as const) {
      const sb = new THREE.Mesh(sideBarGeo, gunmetal);
      sb.position.set(0.22 + finSpan * 0.5, 0, sz * (finWidth * 0.5 - 0.045));
      fin.add(sb);
    }

    if (mobile) {
      const midSpan = new THREE.Mesh(crossSpanGeo, gunmetal);
      midSpan.position.set(0.22 + finSpan * 0.5, 0, 0);
      const midChord = new THREE.Mesh(crossChordGeo, gunmetal);
      midChord.position.set(0.22 + finSpan * 0.5, 0, 0);
      fin.add(midSpan, midChord);
    } else {
      for (const fz of [-0.26, 0, 0.26]) {
        const s = new THREE.Mesh(crossSpanGeo, gunmetal);
        s.position.set(0.22 + finSpan * 0.5, 0, fz);
        fin.add(s);
      }
      for (const fx of [0.56, 0.96, 1.36]) {
        const c = new THREE.Mesh(crossChordGeo, gunmetal);
        c.position.set(fx, 0, 0);
        fin.add(c);
      }
    }
    bodyProto.add(fin);
  }

  // Vented Hot-Staging Ring (HSR) crowning y = 27.6 .. 29.3 m
  const hsrLower = new THREE.Mesh(new THREE.CylinderGeometry(R_STARSHIP + 0.02, R_STARSHIP + 0.01, 0.34, rSegs, 1, true), gunmetal);
  hsrLower.position.y = 27.77;
  const hsrUpper = new THREE.Mesh(new THREE.CylinderGeometry(R_STARSHIP + 0.02, R_STARSHIP + 0.02, 0.34, rSegs, 1, true), gunmetal);
  hsrUpper.position.y = 29.13;
  const hsrBlastDome = new THREE.Mesh(
    new THREE.SphereGeometry(R_STARSHIP * 0.98, mobile ? 10 : 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
    stainlessSeam,
  );
  hsrBlastDome.scale.y = 0.38;
  hsrBlastDome.position.y = 27.72;
  bodyProto.add(hsrLower, hsrUpper, hsrBlastDome);

  const strutCount = mobile ? 10 : 12;
  const strutGeo = new THREE.BoxGeometry(0.14, 1.08, 0.14);
  for (let i = 0; i < strutCount; i++) {
    const a = (i / strutCount) * Math.PI * 2;
    const strut = new THREE.Mesh(strutGeo, gunmetal);
    strut.position.set(Math.cos(a) * (R_STARSHIP - 0.04), 28.45, Math.sin(a) * (R_STARSHIP - 0.04));
    strut.rotation.y = -a;
    bodyProto.add(strut);
  }

  // Aft Engine Skirt (y = 0 .. 1.6 m) + 33-Raptor Cluster
  const aftSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(R_STARSHIP + 0.02, R_STARSHIP + 0.08, 1.4, rSegs, 1, true),
    darkMetal,
  );
  aftSkirt.position.y = 0.95;
  const aftBulkhead = new THREE.Mesh(
    new THREE.CircleGeometry(R_STARSHIP - 0.02, rSegs).rotateX(Math.PI / 2),
    darkMetal,
  );
  aftBulkhead.position.y = 0.56;
  bodyProto.add(aftSkirt, aftBulkhead);

  const bellSegs = mobile ? 6 : 10;
  const outerBellGeo = new THREE.CylinderGeometry(0.12, 0.205, 0.52, bellSegs, 1, true);
  const innerBellGeo = new THREE.CylinderGeometry(0.11, 0.19, 0.5, bellSegs, 1, true);
  // 20 outer ring Raptor Boost engines
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const bell = new THREE.Mesh(outerBellGeo, bellMat);
    bell.position.set(Math.cos(a) * 1.52, 0.28, Math.sin(a) * 1.52);
    bodyProto.add(bell);
  }
  // 10 middle + 3 center = 13 inner gimbaled Raptors
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.15;
    const bell = new THREE.Mesh(innerBellGeo, bellMat);
    bell.position.set(Math.cos(a) * 0.94, 0.28, Math.sin(a) * 0.94);
    bodyProto.add(bell);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const bell = new THREE.Mesh(innerBellGeo, bellMat);
    bell.position.set(Math.cos(a) * 0.34, 0.28, Math.sin(a) * 0.34);
    bodyProto.add(bell);
  }

  const body = mergeStaticGroup(bodyProto);
  body.name = 'boosterBody';
  disableShadows(body);
  root.add(body);

  // Subtle translucent frosted cryo LOX/CH4 tank wrap (toggled/scaled during cryo fueling & venting)
  const frostTex = getCryoFrostTexture();
  const cryoFrost = new THREE.Mesh(
    new THREE.CylinderGeometry(R_STARSHIP + 0.025, R_STARSHIP + 0.025, 20.4, rSegs, 1, true),
    new THREE.MeshBasicMaterial({
      ...(frostTex ? { map: frostTex } : {}),
      color: '#dceeff',
      transparent: true,
      opacity: frostTex ? 0.56 : 0.32,
      depthWrite: false,
      side: THREE.FrontSide,
    }),
  );
  cryoFrost.name = 'cryoFrost';
  cryoFrost.position.y = 12.8;
  cryoFrost.castShadow = false;
  cryoFrost.receiveShadow = false;
  root.add(cryoFrost);

  // Plume 1: Massive 33-Raptor liftoff plume (~26 m incandescent golden-amber outer + Mach-diamond core)
  const plume33 = new THREE.Group();
  plume33.name = 'plume33';
  const p33Outer = new THREE.Mesh(
    plumeLatheDown(2.65, 26.0, mobile ? 10 : 18, 0.16),
    mobile ? plumeMat(1.0, 0.62, 0.18, 0.72) : plumeMat(2.5, 1.32, 0.32, 0.58),
  );
  const p33Mid = new THREE.Mesh(
    plumeLatheDown(1.85, 21.5, mobile ? 10 : 16, 0.14),
    mobile ? plumeMat(1.0, 0.82, 0.45, 0.82) : plumeMat(3.4, 2.1, 0.85, 0.72),
  );
  const p33Core = new THREE.Mesh(
    plumeLatheDown(1.05, 16.0, mobile ? 8 : 14, 0.22),
    mobile ? plumeMat(1.0, 0.92, 1.0, 0.94) : plumeMat(3.8, 3.2, 4.2, 0.92),
  );
  plume33.add(p33Outer, p33Mid, p33Core);
  plume33.visible = false;
  disableShadows(plume33);
  root.add(plume33);

  // Plume 2: Focused 13->3 Raptor catch/landing burn plume + outward methane-orange sideFlare
  const plumeLand = new THREE.Group();
  plumeLand.name = 'plumeLand';
  const pLandOuter = new THREE.Mesh(
    plumeLatheDown(1.65, 17.5, mobile ? 10 : 18),
    mobile ? plumeMat(0.72, 0.36, 1.0, 0.68) : plumeMat(1.45, 0.62, 3.6, 0.56),
  );
  const pLandCore = new THREE.Mesh(
    plumeLatheDown(0.82, 12.0, mobile ? 8 : 14, 0.2),
    mobile ? plumeMat(1.0, 0.86, 1.0, 0.92) : plumeMat(3.2, 2.35, 4.4, 0.9),
  );
  const sideFlare = new THREE.Mesh(
    plumeLatheDown(0.98, 7.6, mobile ? 8 : 12),
    mobile ? plumeMat(1.0, 0.42, 0.08, 0.88) : plumeMat(3.6, 1.25, 0.18, 0.76),
  );
  sideFlare.name = 'boosterSideFlare';
  sideFlare.position.set(1.42, 0.35, 0);
  sideFlare.rotation.z = 1.26;
  plumeLand.add(pLandOuter, pLandCore, sideFlare);
  plumeLand.visible = false;
  disableShadows(plumeLand);
  root.add(plumeLand);

  return { root, body, plume33, plumeLand, sideFlare, cryoFrost };
}

/**
 * SpaceX Starship Upper Stage (Stage 2, ~50 m scaled to y = 0..21.2 m at r = 1.85 m):
 * - Dorsal stainless steel (+Z) with weld seams & dorsal spine; windward TPS heatshield (-Z)
 * - 4 articulated swept trapezoidal aero flaps (Block-2 leeward forward + aft)
 * - 6 Raptor aft skirt (3 SL + 3 RVac), stubby flip-out landingLegs, landing plume, bellyPlasma
 */
export function buildStarshipUpperStageRig(mobile: boolean): StarshipUpperStageRig {
  const root = new THREE.Group();
  const bodyProto = new THREE.Group();

  const stainless = paintMat('#d5dde8', { metalness: 0.92, roughness: 0.2, clearcoat: 0.35, envMapIntensity: 1.55 });
  const stainlessSeam = paintMat('#8e98a6', { metalness: 0.88, roughness: 0.29, clearcoat: 0.22 });
  const tpsHullMat = makeShipTpsMat(mobile);
  const tpsFlapMat = trimMat('#141720', 0.86);
  const darkMetal = trimMat('#181c26', 0.48);
  const bellMat = new THREE.MeshStandardMaterial({
    color: '#3a414f',
    metalness: 0.88,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });

  const rSegs = mobile ? 14 : 24;
  const hullProfile = makeVerticalShipProfile(1.0, mobile);
  const tpsProfile = makeVerticalShipProfile(1.018, mobile);

  // Dorsal stainless (+Z: phi -PI*0.52 .. +PI*0.52) & windward TPS belly (-Z: phi +PI*0.48 .. +PI*1.52)
  const dorsal = new THREE.Mesh(
    new THREE.LatheGeometry(hullProfile, rSegs, -Math.PI * 0.52, Math.PI * 1.04),
    stainless,
  );
  const belly = new THREE.Mesh(
    new THREE.LatheGeometry(tpsProfile, rSegs, Math.PI * 0.48, Math.PI * 1.04),
    tpsHullMat,
  );
  bodyProto.add(dorsal, belly);

  // Dorsal weld-seam half-rings & dorsal raceway spine
  const seamGeo = new THREE.TorusGeometry(R_STARSHIP + 0.008, 0.016, 4, rSegs, Math.PI).rotateX(Math.PI / 2);
  for (const sy of [2.6, 5.1, 7.6, 10.1, 12.6]) {
    const seam = new THREE.Mesh(seamGeo, stainlessSeam);
    seam.position.y = sy;
    bodyProto.add(seam);
  }
  const dorsalSpine = new THREE.Mesh(new THREE.BoxGeometry(0.18, 12.2, 0.09), stainlessSeam);
  dorsalSpine.position.set(0, 6.9, R_STARSHIP + 0.01);
  bodyProto.add(dorsalSpine);

  // Aft heatshield skirt + 6 Raptor engines (3 inner SL + 3 outer RVac bells)
  const aftSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(R_STARSHIP + 0.02, R_STARSHIP + 0.03, 0.88, rSegs, 1, true),
    darkMetal,
  );
  aftSkirt.position.y = 0.46;
  const bulkhead = new THREE.Mesh(
    new THREE.CircleGeometry(R_STARSHIP - 0.02, rSegs).rotateX(Math.PI / 2),
    darkMetal,
  );
  bulkhead.position.y = 0.46;
  bodyProto.add(aftSkirt, bulkhead);

  const bellSegs = mobile ? 8 : 14;
  const slBellGeo = new THREE.CylinderGeometry(0.15, 0.26, 0.48, bellSegs, 1, true);
  const rvacBellGeo = new THREE.CylinderGeometry(0.28, 0.52, 0.62, bellSegs, 1, true);
  for (let i = 0; i < 3; i++) {
    const aSL = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const sl = new THREE.Mesh(slBellGeo, bellMat);
    sl.position.set(Math.cos(aSL) * 0.48, 0.22, Math.sin(aSL) * 0.48);
    bodyProto.add(sl);

    const aVac = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const rvac = new THREE.Mesh(rvacBellGeo, bellMat);
    rvac.position.set(Math.cos(aVac) * 1.12, 0.24, Math.sin(aVac) * 1.12);
    bodyProto.add(rvac);
  }

  // Forward Ship Structural Catch Pins at y = 14.3 m (+/-Z flanks) matching Mechazilla chopstick spacing
  const shipPinY = 14.3;
  const rShipAtPin = ogiveRadius(R_STARSHIP, (shipPinY - 12.6) / 8.6);
  const shipGunmetal = trimMat('#252b37', 0.42);
  const shipSaddleGeo = new THREE.BoxGeometry(0.5, 0.48, 0.22);
  const shipPinGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.72, mobile ? 8 : 12).rotateX(Math.PI / 2);
  const shipFlangeGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.09, mobile ? 8 : 12).rotateX(Math.PI / 2);
  const shipGussetGeo = new THREE.BoxGeometry(0.28, 0.42, 0.2);
  for (const sz of [-1, 1] as const) {
    const saddle = new THREE.Mesh(shipSaddleGeo, shipGunmetal);
    saddle.position.set(0, shipPinY, sz * (rShipAtPin - 0.02));
    const pin = new THREE.Mesh(shipPinGeo, shipGunmetal);
    pin.position.set(0, shipPinY, sz * (rShipAtPin + 0.36));
    const flange = new THREE.Mesh(shipFlangeGeo, darkMetal);
    flange.position.set(0, shipPinY, sz * (rShipAtPin + 0.72));
    const gusset = new THREE.Mesh(shipGussetGeo, darkMetal);
    gusset.position.set(0, shipPinY - 0.36, sz * (rShipAtPin + 0.08));
    gusset.rotation.x = sz * -0.45;
    bodyProto.add(saddle, pin, flange, gusset);
  }

  const body = mergeStaticGroup(bodyProto);
  body.name = 'shipBody';
  disableShadows(body);
  root.add(body);

  // 4 Articulated Swept Trapezoidal Aero Flaps (pivoted at hull hinge line)
  const makeFwdFlap = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 1.31, 16.7, 0.34);
    const meshGroup = buildTrapezoidalFlap(
      [
        [side * -0.35, -1.9],
        [side * -0.78, 1.9],
        [side * 0.62, 1.05],
        [side * 1.15, -1.42],
      ],
      3.15,
      [side * 0.05, 0, 0],
      side * 0.19,
      stainless,
      tpsFlapMat,
      darkMetal,
      mobile,
    );
    disableShadows(meshGroup);
    pivot.add(meshGroup);
    return pivot;
  };

  const makeAftFlap = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 1.82, 3.4, 0.16);
    const meshGroup = buildTrapezoidalFlap(
      [
        [side * -0.35, -2.8],
        [side * -0.35, 2.8],
        [side * 1.72, 1.25],
        [side * 1.72, -2.35],
      ],
      4.6,
      [side * 0.02, 0, 0],
      0,
      stainless,
      tpsFlapMat,
      darkMetal,
      mobile,
    );
    disableShadows(meshGroup);
    pivot.add(meshGroup);
    return pivot;
  };

  const fwdFlapL = makeFwdFlap(-1);
  fwdFlapL.name = 'fwdFlapL';
  const fwdFlapR = makeFwdFlap(1);
  fwdFlapR.name = 'fwdFlapR';
  const aftFlapL = makeAftFlap(-1);
  aftFlapL.name = 'aftFlapL';
  const aftFlapR = makeAftFlap(1);
  aftFlapR.name = 'aftFlapR';
  root.add(fwdFlapL, fwdFlapR, aftFlapL, aftFlapR);

  // 4 compact dark-steel stubby flip-out landing legs tucked at aft skirt base
  const legsProto = new THREE.Group();
  const legStrutGeo = new THREE.BoxGeometry(0.16, 1.25, 0.2);
  const braceGeo = new THREE.BoxGeometry(0.09, 0.9, 0.1);
  const footGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.09, mobile ? 6 : 10);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Group();
    leg.rotation.y = -a;
    const strut = new THREE.Mesh(legStrutGeo, darkMetal);
    strut.position.set(R_STARSHIP + 0.22, 0.35, 0);
    strut.rotation.z = 0.42;
    const brace = new THREE.Mesh(braceGeo, darkMetal);
    brace.position.set(R_STARSHIP + 0.16, 0.2, 0);
    brace.rotation.z = 0.66;
    const foot = new THREE.Mesh(footGeo, darkMetal);
    foot.position.set(R_STARSHIP + 0.48, -0.18, 0);
    leg.add(strut, brace, foot);
    legsProto.add(leg);
  }
  const landingLegs = mergeStaticGroup(legsProto);
  landingLegs.name = 'landingLegs';
  landingLegs.visible = false;
  disableShadows(landingLegs);
  root.add(landingLegs);

  // 3-Raptor lavender-violet Mach-diamond landing burn plume + methane-orange sideFlare
  const plumeGroup = new THREE.Group();
  plumeGroup.name = 'shipPlume';
  const outerPlume = new THREE.Mesh(
    plumeLatheDown(1.55, 16.5, mobile ? 10 : 18),
    mobile ? plumeMat(0.72, 0.36, 1.0, 0.68) : plumeMat(1.45, 0.62, 3.6, 0.56),
  );
  const innerPlume = new THREE.Mesh(
    plumeLatheDown(0.78, 11.4, mobile ? 8 : 14, 0.2),
    mobile ? plumeMat(1.0, 0.86, 1.0, 0.92) : plumeMat(3.2, 2.35, 4.4, 0.9),
  );
  const sideFlare = new THREE.Mesh(
    plumeLatheDown(0.92, 6.8, mobile ? 8 : 12),
    mobile ? plumeMat(1.0, 0.42, 0.08, 0.88) : plumeMat(3.6, 1.25, 0.18, 0.76),
  );
  sideFlare.name = 'shipSideFlare';
  sideFlare.position.set(1.32, 0.38, 0);
  sideFlare.rotation.z = 1.24;
  plumeGroup.add(outerPlume, innerPlume, sideFlare);
  plumeGroup.visible = false;
  disableShadows(plumeGroup);
  root.add(plumeGroup);

  // Subtle warm amber-orange atmospheric compression plasma sheath along windward TPS belly
  const bellyPlasma = new THREE.Mesh(
    new THREE.LatheGeometry(makeVerticalShipProfile(1.06, mobile), mobile ? 10 : 18, Math.PI * 0.62, Math.PI * 0.76),
    plumeMat(1.85, 0.72, 0.22, 0.26),
  );
  bellyPlasma.name = 'bellyPlasma';
  bellyPlasma.visible = false;
  bellyPlasma.castShadow = false;
  bellyPlasma.receiveShadow = false;
  root.add(bellyPlasma);

  return {
    root,
    body,
    fwdFlapL,
    fwdFlapR,
    aftFlapL,
    aftFlapR,
    landingLegs,
    plumeGroup,
    sideFlare,
    bellyPlasma,
  };
}

/**
 * Full 121 m Starship + Super Heavy stack (~50.4 m scaled) with hot-stage flash torus at y = 29.2 m.
 */
export function buildFullStackRig(mobile: boolean): FullStackRig {
  const root = new THREE.Group();
  const booster = buildSuperHeavyBoosterRig(mobile);
  booster.root.name = 'stackBooster';
  const ship = buildStarshipUpperStageRig(mobile);
  ship.root.name = 'stackShip';
  ship.root.position.y = 29.2;
  root.add(booster.root, ship.root);

  const hotStageFlash = new THREE.Mesh(
    new THREE.TorusGeometry(R_STARSHIP + 0.34, 0.44, 8, mobile ? 16 : 28).rotateX(Math.PI / 2),
    plumeMat(2.8, 1.35, 0.45, 0.78),
  );
  hotStageFlash.name = 'hotStageFlash';
  hotStageFlash.position.y = 29.2;
  hotStageFlash.visible = false;
  hotStageFlash.castShadow = false;
  hotStageFlash.receiveShadow = false;
  root.add(hotStageFlash);

  return { root, booster, ship, hotStageFlash };
}

/**
 * Backward-compatible vertical Starship rig wrapping the authentic upper stage.
 */
export function buildLaunchStarshipRig(mobile: boolean): LaunchStarshipRig {
  const ship = buildStarshipUpperStageRig(mobile);
  return {
    root: ship.root,
    body: ship.body,
    plumeGroup: ship.plumeGroup,
    sideFlare: ship.sideFlare,
  };
}

function buildTowerStaticPrototype(mobile: boolean): { staticGroup: THREE.Group; beaconPosY: number } {
  const g = new THREE.Group();
  const steelDark = new THREE.MeshStandardMaterial({ color: '#1b202b', metalness: 0.72, roughness: 0.42 });
  const steelMid = new THREE.MeshStandardMaterial({ color: '#2b3242', metalness: 0.78, roughness: 0.36 });
  const steelShield = new THREE.MeshStandardMaterial({ color: '#394254', metalness: 0.82, roughness: 0.32 });
  const concrete = new THREE.MeshStandardMaterial({ color: '#393e4a', metalness: 0.08, roughness: 0.92 });
  const floodWhite = lightMat(3.4, 3.2, 2.8);

  const mastW = 4.6;
  const mastH = 58;
  const hw = mastW * 0.5;
  const padX = 5.6;

  // Stage 0 concrete base plinth & launch apron
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(mastW + 2.4, 2.2, mastW + 2.4), concrete);
  plinth.position.set(0, 1.1, 0);
  const padApron = new THREE.Mesh(new THREE.CylinderGeometry(10.2, 10.8, 0.28, mobile ? 14 : 24), concrete);
  padApron.position.set(padX, 0.14, 0);
  g.add(plinth, padApron);

  // Elevated Orbital Launch Mount (OLM) deck ring (y = 3.6 m) + 6 heavy hold-down legs + Booster QD hood
  const olmRing = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.4, 1.35, mobile ? 14 : 24, 1, true), steelDark);
  olmRing.position.set(padX, 2.95, 0);
  const olmDeck = new THREE.Mesh(
    new THREE.TorusGeometry(2.45, 0.52, 6, mobile ? 14 : 24).rotateX(Math.PI / 2),
    steelMid,
  );
  olmDeck.position.set(padX, 3.45, 0);
  g.add(olmRing, olmDeck);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.7, 0.82), steelMid);
    leg.position.set(padX + Math.cos(a) * 3.05, 1.85, Math.sin(a) * 3.05);
    leg.rotation.y = -a;
    g.add(leg);
  }

  // Steel water-cooled flame deflector shield under OLM + deluge ring
  const deflector = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.9, mobile ? 12 : 20), steelShield);
  deflector.position.set(padX, 1.15, 0);
  const delugeRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.75, 0.16, 6, mobile ? 12 : 20).rotateX(Math.PI / 2),
    steelMid,
  );
  delugeRing.position.set(padX, 0.55, 0);
  const boosterQdHood = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.25, 0.9), steelDark);
  boosterQdHood.position.set(padX - 2.35, 3.9, 0);
  g.add(deflector, delugeRing, boosterQdHood);

  // 4 Corner Steel Lattice Columns + Catch Carriage Guide Rails
  const colGeo = new THREE.BoxGeometry(0.58, mastH, 0.58);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const col = new THREE.Mesh(colGeo, steelDark);
      col.position.set(sx * hw, mastH * 0.5 + 1.8, sz * hw);
      g.add(col);
    }
  }
  const railGeo = new THREE.BoxGeometry(0.22, mastH - 4, 0.24);
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, steelMid);
    rail.position.set(hw + 0.15, mastH * 0.5 + 1.8, sz * 1.45);
    g.add(rail);
  }

  // Horizontal bays & X-bracing diagonals
  const bays = mobile ? 7 : 9;
  const bayH = mastH / bays;
  const diagLen = Math.hypot(mastW, bayH);
  const diagAng = Math.atan2(bayH, mastW);
  const beamH = new THREE.BoxGeometry(mastW + 0.3, 0.34, 0.34);
  const beamZ = new THREE.BoxGeometry(0.34, 0.34, mastW + 0.3);
  const diagGeoX = new THREE.BoxGeometry(diagLen, 0.2, 0.2);
  const diagGeoZ = new THREE.BoxGeometry(0.2, 0.2, diagLen);

  for (let b = 0; b <= bays; b++) {
    const yRing = 2.0 + b * bayH;
    for (const sz of [-1, 1]) {
      const bx = new THREE.Mesh(beamH, steelMid);
      bx.position.set(0, yRing, sz * hw);
      g.add(bx);
    }
    for (const sx of [-1, 1]) {
      const bz = new THREE.Mesh(beamZ, steelMid);
      bz.position.set(sx * hw, yRing, 0);
      g.add(bz);
    }
    if (b < bays) {
      const yMid = yRing + bayH * 0.5;
      for (const sz of [-1, 1]) {
        const d1 = new THREE.Mesh(diagGeoX, steelMid);
        d1.position.set(0, yMid, sz * hw);
        d1.rotation.z = diagAng;
        const d2 = new THREE.Mesh(diagGeoX, steelMid);
        d2.position.set(0, yMid, sz * hw);
        d2.rotation.z = -diagAng;
        g.add(d1, d2);
      }
      for (const sx of [-1, 1]) {
        const d1 = new THREE.Mesh(diagGeoZ, steelMid);
        d1.position.set(sx * hw, yMid, 0);
        d1.rotation.x = diagAng;
        const d2 = new THREE.Mesh(diagGeoZ, steelMid);
        d2.position.set(sx * hw, yMid, 0);
        d2.rotation.x = -diagAng;
        g.add(d1, d2);
      }
    }
  }

  // Crown machinery box + drawworks crane jib + lightning spire
  const crownY = mastH + 3.1;
  const crown = new THREE.Mesh(new THREE.BoxGeometry(mastW + 1.6, 2.9, mastW + 1.6), steelDark);
  crown.position.set(0, crownY, 0);
  const craneJib = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.46, 0.56), steelMid);
  craneJib.position.set(3.2, crownY + 1.85, 0);
  craneJib.rotation.z = 0.14;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 4.2, 6), steelMid);
  spire.position.set(0, crownY + 3.55, 0);
  g.add(crown, craneJib, spire);

  // Pad Perimeter Night Floodlights illuminating Stage 0 / OLM
  for (const [fx, fz] of [[1.8, 5.2], [9.4, 5.0], [9.4, -5.0], [1.8, -5.2]] as const) {
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.4, 6), steelDark);
    stanchion.position.set(fx, 0.84, fz);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.4, 0.4), floodWhite);
    lamp.position.set(fx, 1.6, fz);
    g.add(stanchion, lamp);
  }

  const staticGroup = mergeStaticGroup(g);
  disableShadows(staticGroup);
  return { staticGroup, beaconPosY: crownY + 5.8 };
}

/**
 * Upgraded 60 m Skeletal X-braced Mechazilla Tower + Stage 0 OLM + Animated Chopsticks & QD Arm:
 * - Tower column sits at (0, 0, 0), catchHeightY = 36.9 m, padOffsetX = 5.6 m
 * - leftArm.rotation.y (+0.42 open -> +0.05 closed) & rightArm.rotation.y (-0.42 open -> -0.05 closed)
 *   clamp cleanly directly underneath Booster catch pins (12.2 + 24.7 = 36.9 m)
 */
export function buildMechazillaTowerRig(mobile: boolean): MechazillaTowerRig {
  const root = new THREE.Group();
  const steelDark = new THREE.MeshStandardMaterial({ color: '#1b202b', metalness: 0.72, roughness: 0.42 });
  const steelMid = new THREE.MeshStandardMaterial({ color: '#2b3242', metalness: 0.78, roughness: 0.36 });
  const damperMat = trimMat('#10131a', 0.65);
  const beaconRed = lightMat(4.2, 0.22, 0.16);

  const { staticGroup, beaconPosY } = buildTowerStaticPrototype(mobile);
  root.add(staticGroup);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), beaconRed);
  beacon.name = 'beacon';
  beacon.position.set(0, beaconPosY, 0);
  beacon.castShadow = false;
  beacon.receiveShadow = false;
  root.add(beacon);

  const catchHeightY = 36.9;
  const padOffsetX = 5.6;

  // Chopstick carriage + left/right articulated arms
  const carriage = new THREE.Group();
  carriage.name = 'carriage';
  carriage.position.set(0, catchHeightY, 0);
  const carriageFrameProto = new THREE.Group();
  const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.4, 5.6), steelDark);
  cBack.position.set(2.45, 0, 0);
  const cTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 5.8), steelMid);
  cTop.position.set(2.25, 1.55, 0);
  carriageFrameProto.add(cBack, cTop);
  const carriageFrame = mergeStaticGroup(carriageFrameProto);
  disableShadows(carriageFrame);
  carriage.add(carriageFrame);

  const armLen = 7.2;
  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(2.55, 0, side * 2.06);
    const proto = new THREE.Group();
    const zOff = side * 0.14;
    const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.54, 0.48), steelMid);
    mainBeam.position.set(armLen * 0.5, -0.45, zOff);
    const damperRail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.28), damperMat);
    damperRail.position.set(3.05, -0.14, zOff - side * 0.08);
    const upperBrace = new THREE.Mesh(new THREE.BoxGeometry(armLen * 0.68, 0.28, 0.26), steelDark);
    upperBrace.position.set(armLen * 0.34, 0.62, zOff);
    upperBrace.rotation.z = -0.38;
    const tipBump = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.66, 0.52), steelDark);
    tipBump.position.set(armLen, -0.4, zOff);
    proto.add(mainBeam, damperRail, upperBrace, tipBump);
    const merged = mergeStaticGroup(proto);
    disableShadows(merged);
    pivot.add(merged);
    return pivot;
  };

  const leftArm = makeArm(-1);
  leftArm.name = 'leftArm';
  const rightArm = makeArm(1);
  rightArm.name = 'rightArm';
  leftArm.rotation.y = 0.05;
  rightArm.rotation.y = -0.05;
  carriage.add(leftArm, rightArm);
  root.add(carriage);

  // Ship Quick Disconnect (qdArm) lattice arm at y = 33.5 m
  const qdArm = new THREE.Group();
  qdArm.name = 'qdArm';
  qdArm.position.set(2.25, 33.5, -2.25);
  const qdProto = new THREE.Group();
  const qdBoom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 2.7), steelMid);
  qdBoom.position.set(0.78, 0, 1.08);
  qdBoom.rotation.y = 0.62;
  const qdHood = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.85, 0.72), steelDark);
  qdHood.position.set(1.52, 0, 2.12);
  qdProto.add(qdBoom, qdHood);
  const qdMerged = mergeStaticGroup(qdProto);
  disableShadows(qdMerged);
  qdArm.add(qdMerged);
  root.add(qdArm);

  return {
    root,
    carriage,
    leftArm,
    rightArm,
    qdArm,
    beacon,
    catchHeightY,
    padOffsetX,
  };
}

function bindBoosterRigFromRoot(root: THREE.Group): SuperHeavyBoosterRig {
  return {
    root,
    body: root.getObjectByName('boosterBody') as THREE.Group,
    plume33: root.getObjectByName('plume33') as THREE.Group,
    plumeLand: root.getObjectByName('plumeLand') as THREE.Group,
    sideFlare: root.getObjectByName('boosterSideFlare') as THREE.Mesh,
    cryoFrost: root.getObjectByName('cryoFrost') as THREE.Mesh,
  };
}

function bindShipRigFromRoot(root: THREE.Group): StarshipUpperStageRig {
  return {
    root,
    body: root.getObjectByName('shipBody') as THREE.Group,
    fwdFlapL: root.getObjectByName('fwdFlapL') as THREE.Group,
    fwdFlapR: root.getObjectByName('fwdFlapR') as THREE.Group,
    aftFlapL: root.getObjectByName('aftFlapL') as THREE.Group,
    aftFlapR: root.getObjectByName('aftFlapR') as THREE.Group,
    landingLegs: root.getObjectByName('landingLegs') as THREE.Group,
    plumeGroup: root.getObjectByName('shipPlume') as THREE.Group,
    sideFlare: root.getObjectByName('shipSideFlare') as THREE.Mesh,
    bellyPlasma: root.getObjectByName('bellyPlasma') as THREE.Mesh,
  };
}

export function cloneSuperHeavyBoosterRig(proto: SuperHeavyBoosterRig): SuperHeavyBoosterRig {
  return bindBoosterRigFromRoot(proto.root.clone());
}

export function cloneStarshipUpperStageRig(proto: StarshipUpperStageRig): StarshipUpperStageRig {
  return bindShipRigFromRoot(proto.root.clone());
}

export function cloneFullStackRig(proto: FullStackRig): FullStackRig {
  const root = proto.root.clone();
  const boosterRoot = root.getObjectByName('stackBooster') as THREE.Group;
  const shipRoot = root.getObjectByName('stackShip') as THREE.Group;
  return {
    root,
    booster: bindBoosterRigFromRoot(boosterRoot),
    ship: bindShipRigFromRoot(shipRoot),
    hotStageFlash: root.getObjectByName('hotStageFlash') as THREE.Mesh,
  };
}

export function cloneMechazillaTowerRig(proto: MechazillaTowerRig): MechazillaTowerRig {
  const root = proto.root.clone();
  return {
    root,
    carriage: root.getObjectByName('carriage') as THREE.Group,
    leftArm: root.getObjectByName('leftArm') as THREE.Group,
    rightArm: root.getObjectByName('rightArm') as THREE.Group,
    qdArm: root.getObjectByName('qdArm') as THREE.Group,
    beacon: root.getObjectByName('beacon') as THREE.Mesh,
    catchHeightY: proto.catchHeightY,
    padOffsetX: proto.padOffsetX,
  };
}

/**
 * Static Mechazilla tower mesh for distant Starbase horizon silhouettes.
 */
export function buildMechazillaTowerMesh(mobile: boolean): THREE.Group {
  const rig = buildMechazillaTowerRig(mobile);
  const merged = mergeStaticGroup(rig.root);
  disableShadows(merged);
  return merged;
}

/**
 * Dedicated Starbase Ship Landing Zone (LZ-1), totally distinct from Mechazilla OLM:
 * - Wide octagonal scorched concrete landing pad (r = 12.5 m)
 * - Painted white & terracotta concentric landing bullseye + central 'X' target
 * - Perimeter concrete blast berm & 4 corner steel floodlight masts
 * - Adjacent Boca Chica Cryo Tank Farm (3 tall white cryo silos + 2 spherical GSE tanks + pipe rack)
 *   offset cleanly onto the outer (-X) marsh side away from the highway.
 */
export function buildStarshipLandingPadMesh(mobile: boolean): THREE.Group {
  const g = new THREE.Group();

  const concrete = new THREE.MeshStandardMaterial({ color: '#454a56', metalness: 0.06, roughness: 0.92 });
  const scorchMat = new THREE.MeshStandardMaterial({ color: '#1b1e27', metalness: 0.05, roughness: 0.96 });
  const bermMat = new THREE.MeshStandardMaterial({ color: '#333742', metalness: 0.08, roughness: 0.9 });
  const paintWhite = new THREE.MeshStandardMaterial({ color: '#eef2f7', roughness: 0.7, metalness: 0.05 });
  const terracotta = new THREE.MeshStandardMaterial({ color: '#d95338', roughness: 0.62, metalness: 0.08 });
  const steelDark = new THREE.MeshStandardMaterial({ color: '#1d222d', metalness: 0.75, roughness: 0.38 });
  const siloWhite = paintMat('#e6ebf2', { metalness: 0.25, roughness: 0.34, clearcoat: 0.25 });
  const pipeSteel = paintMat('#aeb8c6', { metalness: 0.85, roughness: 0.28 });
  const floodWhite = lightMat(3.4, 3.3, 2.9);

  // Octagonal concrete landing pad (r = 12.5 m) + scorched exhaust center
  const padSlab = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 13.0, 0.36, 8), concrete);
  padSlab.position.y = 0.18;
  padSlab.rotation.y = Math.PI / 8;
  const scorchDisk = new THREE.Mesh(new THREE.CircleGeometry(6.8, mobile ? 16 : 28).rotateX(-Math.PI / 2), scorchMat);
  scorchDisk.position.y = 0.365;
  g.add(padSlab, scorchDisk);

  // White & terracotta concentric landing bullseye + central 'X' target
  const ringSegs = mobile ? 20 : 36;
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(8.8, 9.3, ringSegs).rotateX(-Math.PI / 2), paintWhite);
  outerRing.position.y = 0.37;
  const midRing = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.75, ringSegs).rotateX(-Math.PI / 2), terracotta);
  midRing.position.y = 0.372;
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(2.65, 3.0, ringSegs).rotateX(-Math.PI / 2), paintWhite);
  innerRing.position.y = 0.374;
  g.add(outerRing, midRing, innerRing);

  const xBar1 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.025, 0.56), paintWhite);
  xBar1.position.y = 0.378;
  xBar1.rotation.y = Math.PI / 4;
  const xBar2 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.025, 0.56), paintWhite);
  xBar2.position.y = 0.382;
  xBar2.rotation.y = -Math.PI / 4;
  g.add(xBar1, xBar2);

  // Perimeter segmented concrete blast berm
  const bermGeo = new THREE.BoxGeometry(6.2, 1.35, 1.15);
  for (let i = 0; i < 8; i++) {
    if (i === 0 || i === 4) continue; // service entry gaps
    const a = (i / 8) * Math.PI * 2;
    const berm = new THREE.Mesh(bermGeo, bermMat);
    berm.position.set(Math.cos(a) * 11.4, 0.78, Math.sin(a) * 11.4);
    berm.rotation.y = -a + Math.PI / 2;
    g.add(berm);
  }

  // 4 Corner Steel Floodlight Masts
  const mastGeo = new THREE.CylinderGeometry(0.11, 0.18, 6.8, 6);
  const headBarGeo = new THREE.BoxGeometry(1.1, 0.22, 0.26);
  const emitterGeo = new THREE.BoxGeometry(0.95, 0.28, 0.14);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const mx = Math.cos(a) * 11.3;
    const mz = Math.sin(a) * 11.3;
    const mast = new THREE.Mesh(mastGeo, steelDark);
    mast.position.set(mx, 3.4, mz);
    const head = new THREE.Group();
    head.position.set(mx, 6.85, mz);
    head.rotation.y = Math.atan2(-mx, -mz);
    head.add(new THREE.Mesh(headBarGeo, steelDark));
    const em = new THREE.Mesh(emitterGeo, floodWhite);
    em.position.set(0, -0.05, 0.15);
    em.rotation.x = 0.35;
    head.add(em);
    g.add(mast, head);
  }

  // Adjacent Boca Chica Cryo Tank Farm (placed on outer -X marsh side)
  const siloSegs = mobile ? 12 : 20;
  const siloHeights = [14.2, 16.0, 14.8];
  const siloZs = [-6.2, -0.8, 4.6];
  for (let i = 0; i < 3; i++) {
    const h = siloHeights[i];
    const sz = siloZs[i];
    const sx = -16.8;
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 2.08, 1.4, siloSegs), steelDark);
    skirt.position.set(sx, 0.7, sz);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, h - 2.6, siloSegs), siloWhite);
    tank.position.set(sx, 1.4 + (h - 2.6) * 0.5, sz);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(2.0, siloSegs, mobile ? 6 : 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      siloWhite,
    );
    cap.position.set(sx, h - 1.2, sz);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(2.04, 2.04, 0.35, siloSegs), terracotta);
    band.position.set(sx, h - 2.3, sz);
    g.add(skirt, tank, cap, band);
  }

  // 2 Spherical GSE Propellant Tanks on braced steel legs
  for (const [gx, gz] of [[-15.6, 9.8], [-20.8, 7.2]] as const) {
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(2.25, siloSegs, mobile ? 8 : 14), siloWhite);
    sphere.position.set(gx, 4.1, gz);
    g.add(sphere);
    for (let k = 0; k < 4; k++) {
      const la = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.8, 6), steelDark);
      leg.position.set(gx + Math.cos(la) * 1.65, 1.9, gz + Math.sin(la) * 1.65);
      g.add(leg);
    }
  }

  // Cryo Transfer Pipe Rack bridging tank farm toward landing pad berm
  const pipeRack = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.28, 1.6), steelDark);
  pipeRack.position.set(-13.6, 1.45, -0.8);
  const cryoPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.8, 8).rotateZ(Math.PI / 2), pipeSteel);
  cryoPipe1.position.set(-13.6, 1.75, -1.2);
  const cryoPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.8, 8).rotateZ(Math.PI / 2), pipeSteel);
  cryoPipe2.position.set(-13.6, 1.75, -0.4);
  const pipeLeg1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.45, 1.6), steelDark);
  pipeLeg1.position.set(-12.0, 0.72, -0.8);
  g.add(pipeRack, cryoPipe1, cryoPipe2, pipeLeg1);

  const merged = mergeStaticGroup(g);
  disableShadows(merged);
  return merged;
}
