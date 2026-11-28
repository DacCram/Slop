import * as THREE from 'three';
import { VEHICLE, type VehicleType, type PowerupKind } from '../logic/constants';
import {
  addWheelSet, buildFleetVehicle, buildRoadster2026, buildSolidBand, isCarBuilderMobile, lightMat, mergeStaticGroup, paintMat,
  roundedBox, surfaceXAt, trimMat, glassMat, loftGeometry, type SectionKey,
} from './carBuilder';
import { buildStarshipBellyflopMesh } from './starbaseMeshes';

export interface PlayerCarRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  flames: THREE.Group;
  rollTrails: THREE.Group;
  shield: THREE.Mesh;
  wheels: THREE.Group[];
  frontWheels: THREE.Group[];
  tailBar: THREE.Mesh;
  bodyMat: THREE.MeshPhysicalMaterial;
  /** Powerup attachments (toggled by the renderer). */
  jetpack: THREE.Group;
  jetFlames: THREE.Group;
  hoverboard: THREE.Group;
  magnet: THREE.Group;
  sneakers: THREE.Group;
}

function markShadows(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function noShadows(obj: THREE.Object3D): void {
  obj.traverse((c) => {
    c.castShadow = false;
    c.receiveShadow = false;
  });
}

/** Soft additive plume material (HDR colour so the bloom pass makes it glow). */
function plumeMat(r: number, g: number, b: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

function plumeGeo(radius: number, length: number): THREE.BufferGeometry {
  // Lathe a soft teardrop so the exhaust has a rounded throat instead of a hard cone.
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const r = radius * Math.sin(Math.min(1, t * 5) * Math.PI * 0.5) * (1 - t) ** 1.2;
    pts.push(new THREE.Vector2(Math.max(0.0005, r), t * length));
  }
  const g = new THREE.LatheGeometry(pts, 16);
  g.rotateX(Math.PI / 2); // length along +Z (out of the back of the car)
  return g;
}

/** 2026 Roadster player rig (rear faces +Z toward the camera). */
export function buildPlayerCarMesh(): PlayerCarRig {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);
  const car = buildRoadster2026('#eef0f3');
  bodyTilt.add(car.root);

  // Thruster plumes from the four copper nozzles.
  const flames = new THREE.Group();
  const aura = plumeGeo(0.11, 2.4);
  const mid = plumeGeo(0.075, 1.9);
  const core = plumeGeo(0.04, 1.3);
  const auraM = plumeMat(0.5, 1.2, 2.6, 0.28);
  const midM = plumeMat(1.4, 2.4, 3.4, 0.55);
  const coreM = plumeMat(3.5, 3.6, 4.0, 0.9);
  for (const ex of [-0.39, -0.13, 0.13, 0.39]) {
    const p = new THREE.Group();
    p.position.set(ex, 0.37, 2.13);
    p.add(new THREE.Mesh(aura, auraM), new THREE.Mesh(mid, midM), new THREE.Mesh(core, coreM));
    flames.add(p);
  }
  bodyTilt.add(flames);

  // Wingtip vortex trails during a barrel roll.
  const rollTrails = new THREE.Group();
  rollTrails.visible = false;
  const ribbonGeo = plumeGeo(0.06, 4.4);
  const ribbonMat = plumeMat(0.9, 1.8, 2.4, 0.45);
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(ribbonGeo, ribbonMat);
    r.position.set(sx * 0.97, 1.12, 2.08);
    rollTrails.add(r);
  }
  bodyTilt.add(rollTrails);

  // Invulnerability energy shield: subtle non-clipping aerodynamic bubble floating cleanly above the road.
  const shieldGeo = new THREE.SphereGeometry(1, 32, 20);
  shieldGeo.scale(1.38, 0.8, 2.52);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.16, 0.78, 1.15, THREE.LinearSRGBColorSpace),
    transparent: true,
    opacity: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const shield = new THREE.Mesh(shieldGeo, shieldMat);
  shield.position.set(0, 0.86, 0);
  shield.visible = false;
  bodyTilt.add(shield);

  // --- Powerup attachments ---
  // Jetpack: twin Starship-style booster pods on the rear deck with big plumes.
  const jetpack = new THREE.Group();
  const podMat = paintMat('#d9dde3', { metalness: 0.85, roughness: 0.25 });
  const podGeo = new THREE.CapsuleGeometry(0.15, 0.85, 6, 16).rotateX(Math.PI / 2);
  const jetFlames = new THREE.Group();
  for (const sx of [-1, 1]) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(sx * 0.42, 1.0, 1.25);
    jetpack.add(pod);
    jetpack.add(roundedBox(0.06, 0.22, 0.4, trimMat('#121318'), 0.02, sx * 0.42, 0.86, 1.25));
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.15, 0.16, 18, 1, true).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#2a2c31', metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }),
    );
    bell.position.set(sx * 0.42, 1.0, 1.82);
    jetpack.add(bell);
    const f = new THREE.Group();
    f.position.set(sx * 0.42, 1.0, 1.88);
    f.add(new THREE.Mesh(plumeGeo(0.2, 3.2), plumeMat(2.6, 1.0, 0.25, 0.4)));
    f.add(new THREE.Mesh(plumeGeo(0.11, 2.2), plumeMat(4.0, 2.6, 1.0, 0.8)));
    jetFlames.add(f);
  }
  jetpack.add(jetFlames);
  jetpack.visible = false;

  // Hoverboard: glowing graffiti deck under the car.
  const hoverboard = new THREE.Group();
  const deckShape = new THREE.Shape();
  deckShape.absarc(0, -1.75, 0.95, Math.PI, 0, true);
  deckShape.lineTo(0.95, 1.75);
  deckShape.absarc(0, 1.75, 0.95, 0, Math.PI, true);
  deckShape.closePath();
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 20 });
  deckGeo.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, new THREE.MeshPhysicalMaterial({ color: '#ff3d7f', metalness: 0.3, roughness: 0.25, clearcoat: 1, emissive: '#5a0730', emissiveIntensity: 0.6 }));
  deck.position.y = 0.06;
  hoverboard.add(deck);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.022, 8, 64),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.3, 1.35, 1.8, THREE.LinearSRGBColorSpace) }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1.0, 2.76, 1);
  rim.position.y = 0.02;
  hoverboard.add(rim);
  const hoverTex = makeHoverGlowTexture();
  const underGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 5.5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: hoverTex ?? undefined,
      color: new THREE.Color().setRGB(0.25, 1.15, 1.6, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: hoverTex ? 0.55 : 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  underGlow.position.y = -0.04;
  hoverboard.add(underGlow);
  hoverboard.visible = false;

  // Coin magnet: chunky red/silver horseshoe on the roof.
  const magnet = buildMagnetIcon();
  magnet.scale.setScalar(0.42);
  magnet.position.set(0, 1.42, 0.25);
  magnet.visible = false;

  // Super sneakers: glowing spring coils at each wheel.
  const sneakers = new THREE.Group();
  const coilMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.4, 3.0, 0.8, THREE.LinearSRGBColorSpace) });
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2 * 4;
    coilPts.push(new THREE.Vector3(Math.cos(a) * 0.12, (i / 64) * 0.32, Math.sin(a) * 0.12));
  }
  const coilGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 96, 0.016, 5, false);
  for (const [x, z] of [[-0.84, -1.27], [0.84, -1.27], [-0.86, 1.24], [0.86, 1.24]] as const) {
    const c = new THREE.Mesh(coilGeo, coilMat);
    c.position.set(x, -0.12, z);
    sneakers.add(c);
  }
  sneakers.visible = false;

  bodyTilt.add(jetpack, hoverboard, magnet, sneakers);

  noShadows(flames);
  noShadows(rollTrails);
  noShadows(jetFlames);
  noShadows(sneakers);
  shield.castShadow = false;
  root.traverse((c) => {
    c.frustumCulled = false;
  });

  return {
    root, bodyTilt, flames, rollTrails, shield,
    wheels: car.wheels, frontWheels: car.frontWheels, tailBar: car.tailBar, bodyMat: car.bodyMat,
    jetpack, jetFlames, hoverboard, magnet, sneakers,
  };
}

/** Which Tesla a logic vehicle type renders as. */
function fleetModelFor(type: VehicleType, variant: number) {
  switch (type) {
    case 'sedan':
      return Math.abs(variant) % 2 === 0 ? 'model3' : 'models';
    case 'taxi':
      return 'cybercab';
    case 'pickup':
      return 'cybertruck';
    case 'van':
      return Math.abs(variant) % 2 === 0 ? 'modely' : 'modelx';
    case 'box_truck':
      return 'semi';
    default:
      return 'roadster';
  }
}

/** Tesla fleet traffic sized to VEHICLE[type], bottom at y = 0, rear toward +Z. */
export function buildTrafficMesh(
  type: VehicleType,
  variant: number,
  _chevronTex?: THREE.Texture,
  rampChevronTex?: THREE.Texture,
): THREE.Group {
  const dim = VEHICLE[type];
  if (type === 'starship') return buildStarshipBellyflopMesh();
  if (type === 'car_carrier') return buildCarCarrier(variant, rampChevronTex);
  const g = buildFleetVehicle(fleetModelFor(type, variant), variant, dim);
  if (type === 'flying_car') {
    // Hovering Roadster: four cyan cold-gas lift jets + subtle underglow ring so sky hazards read clearly.
    const jets = new THREE.Group();
    const geo = plumeGeo(0.14, 1.05);
    const m = plumeMat(0.8, 2.0, 3.6, 0.65);
    for (const [x, z] of [[-0.74, -1.25], [0.74, -1.25], [-0.74, 1.25], [0.74, 1.25]] as const) {
      const j = new THREE.Mesh(geo, m);
      j.rotation.x = Math.PI / 2; // point down
      j.position.set(x, 0.14, z);
      jets.add(j);
    }
    const hoverHalo = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.035, 8, isCarBuilderMobile() ? 18 : 36).rotateX(Math.PI / 2),
      plumeMat(0.6, 2.2, 3.4, 0.72),
    );
    hoverHalo.scale.set(1.0, 1, 1.85);
    hoverHalo.position.set(0, 0.08, 0);
    jets.add(hoverHalo);
    noShadows(jets);
    g.add(mergeStaticGroup(jets));
  }
  return g;
}

function buildCarCarrier(variant: number, rampChevronTex?: THREE.Texture): THREE.Group {
  const dim = VEHICLE.car_carrier;
  const g = new THREE.Group();
  const isRedRamp = Math.abs(variant) % 2 === 0;
  const cabMat = paintMat(isRedRamp ? '#b81a22' : '#edf0f4', { metalness: 0.45, roughness: 0.25 });
  const steelMat = new THREE.MeshStandardMaterial({ color: isRedRamp ? '#7d1816' : '#4a505a', metalness: 0.78, roughness: 0.4 });
  const chassisMat = trimMat('#16181e', 0.55);
  const glass = glassMat('#101c2a');
  const whiteLed = lightMat(3.4, 3.6, 3.9);
  const rampLed = lightMat(3.0, 1.9, 0.25);
  const rampMat = rampChevronTex
    ? new THREE.MeshStandardMaterial({ map: rampChevronTex, roughness: 0.55, metalness: 0.18 })
    : new THREE.MeshStandardMaterial({ color: '#f5be28', roughness: 0.55 });

  // Sharp Semi-style launch tractor cab (-6.0..-3.3) sitting neatly tucked under the forward crest
  const front = -dim.d / 2;
  const cabKeys: SectionKey[] = [
    { z: front, hw: 0.84, yb: 0.42, ym: 0.78, yt: 0.96, tw: 0.70 },
    { z: front + 0.26, hw: 1.08, yb: 0.38, ym: 1.02, yt: 1.44, tw: 0.90 },
    { z: front + 1.02, hw: 1.18, yb: 0.38, ym: 1.36, yt: 2.34, tw: 1.02 },
    { z: front + 2.02, hw: 1.20, yb: 0.40, ym: 1.50, yt: 2.66, tw: 1.08 },
    { z: front + 2.75, hw: 1.20, yb: 0.42, ym: 1.50, yt: 2.66, tw: 1.08 },
  ];
  const cabNb = 6.4;
  const cabNt = 3.4;
  g.add(
    new THREE.Mesh(
      loftGeometry(cabKeys, {
        nb: cabNb,
        nt: cabNt,
        sections: 48,
        points: 28,
        wheelWells: [{ z: -dim.d * 0.41, y: 0.48, r: 0.54 }],
      }),
      cabMat,
    ),
  );
  // Zero-bleed conformed windshield sampled from full cabKeys array
  g.add(
    new THREE.Mesh(
      buildSolidBand(cabKeys, cabNb, cabNt, front + 0.46, front + 1.50, () => 0.16, () => Math.PI - 0.16, -0.004, 0.02, 18, 12, 1),
      glass,
    ),
  );
  // Proud L-shaped tractor headlights on curved nose cheeks + cab bulkhead trim + amber strobe beacon bar
  g.add(roundedBox(2.26, 2.05, 0.16, chassisMat, 0.03, 0, 1.55, front + 2.74));
  g.add(roundedBox(1.80, 0.13, 0.18, chassisMat, 0.015, 0, 0.44, front + 0.08));
  const ledX = surfaceXAt(cabKeys, front + 0.14, 0.78, cabNb, cabNt) - 0.04;
  for (const sx of [-1, 1] as const) {
    const vLed = roundedBox(0.045, 0.22, 0.08, whiteLed, 0.01, sx * ledX, 0.79, front + 0.12);
    vLed.rotation.set(0.28, sx * -0.35, 0);
    const hLed = roundedBox(0.18, 0.04, 0.08, whiteLed, 0.01, sx * (ledX - 0.08), 0.67, front + 0.06);
    hLed.rotation.y = sx * -0.22;
    g.add(vLed, hLed);
  }
  g.add(roundedBox(0.95, 0.08, 0.16, rampLed, 0.02, 0, 2.71, front + 2.15));

  // Unobstructed OPEN Launch Ramp Deck: slopes continuously from road height (y=0.06 @ z=+6.0)
  // up over the cab crest (y=3.32 @ z=-2.9) - ZERO blocking cars on the ramp!
  const zBack = dim.d / 2; // +6.0
  const zFrontTip = -2.9;
  const yBack = 0.06;
  const yFront = 3.32;
  const dz = zBack - zFrontTip; // 8.9 m run
  const dy = yFront - yBack; // 3.26 m rise
  const rampLen = Math.hypot(dz, dy);
  const rampAngle = Math.atan2(dy, dz);
  const rampW = 2.38;

  const rampGroup = new THREE.Group();
  rampGroup.position.set(0, (yBack + yFront) / 2, (zBack + zFrontTip) / 2);
  rampGroup.rotation.x = rampAngle;

  // Main chevron-textured wide launch deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(rampW, 0.14, rampLen), rampMat);
  rampGroup.add(deck);
  // Structural underside steel I-beam spine
  rampGroup.add(roundedBox(rampW * 0.94, 0.24, rampLen * 0.96, steelMat, 0.02, 0, -0.18, 0));

  // Low outer side guide curbs + glowing amber runway guide lights so the ramp pops from afar
  for (const sx of [-1, 1] as const) {
    rampGroup.add(roundedBox(0.11, 0.22, rampLen, steelMat, 0.02, sx * (rampW / 2 + 0.045), 0.08, 0));
    rampGroup.add(roundedBox(0.055, 0.045, rampLen * 0.96, rampLed, 0.012, sx * (rampW / 2 + 0.045), 0.21, 0));
    for (let k = -3; k <= 3; k++) {
      rampGroup.add(roundedBox(0.08, 0.08, 0.18, rampLed, 0.015, sx * (rampW / 2 + 0.045), 0.24, k * (rampLen / 7.5)));
    }
  }
  g.add(rampGroup);

  // Tapered steel entry lip right onto asphalt at zBack so transition looks flush
  const apron = roundedBox(rampW + 0.16, 0.05, 0.45, trimMat('#facc15', 0.4), 0.015, 0, 0.03, zBack - 0.05);
  apron.rotation.x = rampAngle * 0.7;
  g.add(apron);

  // Heavy under-ramp A-frame structural posts & lower chassis rails (strictly UNDER deck, ending at z=3.4 so rear ramp threshold is 100% open!)
  g.add(roundedBox(dim.w * 0.72, 0.2, 6.2, chassisMat, 0.03, 0, 0.44, 0.1));
  for (const sx of [-1, 1] as const) {
    for (const [pz, ph] of [[-2.6, 2.55], [-0.4, 1.85], [1.8, 1.05]] as const) {
      g.add(roundedBox(0.14, ph, 0.2, steelMat, 0.02, sx * 0.92, 0.44 + ph / 2, pz));
    }
    // Outer rear fender pods & red tail markers leaving center threshold 100% open
    g.add(roundedBox(0.22, 0.3, 0.55, chassisMat, 0.03, sx * (rampW / 2 - 0.02), 0.24, zBack - 0.3));
    g.add(roundedBox(0.18, 0.08, 0.06, lightMat(4.5, 0.12, 0.12), 0.015, sx * (rampW / 2 - 0.02), 0.32, zBack - 0.02));
  }

  const rim = new THREE.MeshStandardMaterial({ color: '#262930', metalness: 0.75, roughness: 0.3 });
  const wx = dim.w * 0.41;
  addWheelSet(
    g,
    [
      [-wx, 0.48, -dim.d * 0.41], [wx, 0.48, -dim.d * 0.41],
      [-wx, 0.48, -dim.d * 0.24], [wx, 0.48, -dim.d * 0.24],
      [-wx, 0.48, dim.d * 0.14], [wx, 0.48, dim.d * 0.14],
      [-wx, 0.48, dim.d * 0.28], [wx, 0.48, dim.d * 0.28],
    ],
    { radius: 0.48, width: 0.32, rim, aero: true },
  );
  markShadows(g, !isCarBuilderMobile(), !isCarBuilderMobile());
  return mergeStaticGroup(g);
}

// ----------------------------------------------------------------------------- props

let hoverGlowTex: THREE.CanvasTexture | null = null;
function makeHoverGlowTexture(): THREE.CanvasTexture | null {
  if (hoverGlowTex) return hoverGlowTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.save();
  g.translate(64, 128);
  g.scale(1, 2);
  const grd = g.createRadialGradient(0, 0, 4, 0, 0, 60);
  grd.addColorStop(0, 'rgba(180,248,255,0.85)');
  grd.addColorStop(0.45, 'rgba(40,210,245,0.38)');
  grd.addColorStop(0.85, 'rgba(20,160,220,0.06)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(-64, -64, 128, 128);
  g.restore();
  hoverGlowTex = new THREE.CanvasTexture(c);
  hoverGlowTex.colorSpace = THREE.SRGBColorSpace;
  return hoverGlowTex;
}

/** Smooth organic harmonic displacement for rocks / bushes (zero quantized facets). */
function displace(geo: THREE.BufferGeometry, amp: number, freq: number, seed: number): THREE.BufferGeometry {
  const g = geo;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const cache = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    let d = cache.get(key);
    if (d === undefined) {
      const n =
        Math.sin(v.x * freq + seed) * Math.cos(v.z * freq * 1.3 - seed) * 0.48 +
        Math.sin(v.y * freq * 1.7 + seed * 2.1) * 0.32 +
        Math.cos((v.x + v.y - v.z) * freq * 1.85 + seed * 3.1) * 0.2;
      d = 1 + n * amp;
      cache.set(key, d);
    }
    v.multiplyScalar(d);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

let frondTexture: THREE.CanvasTexture | null = null;

function getFrondTexture(): THREE.CanvasTexture | null {
  if (frondTexture) return frondTexture;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 128, 512);
  // Central rachis
  g.strokeStyle = '#5f6f32';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(64, 0);
  g.lineTo(64, 512);
  g.stroke();
  // Lush overlapping leaflets angled toward the tip
  for (let y = 8; y < 506; y += 4.5) {
    const t = y / 512;
    const len = 60 * Math.sin(Math.min(1, t * 1.25 + 0.08) * Math.PI) ** 0.68;
    for (const side of [-1, 1]) {
      const shade = Math.floor(((Math.sin(y * 0.37 + side) + 1) * 0.5) * 38);
      g.strokeStyle = `rgb(${56 + shade},${106 + shade},${42 + Math.floor(shade * 0.35)})`;
      g.lineWidth = 6.2 * (1 - t * 0.45);
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + side * len * 0.55, y + 7, 64 + side * len, y + 20 + t * 10);
      g.stroke();
    }
  }
  frondTexture = new THREE.CanvasTexture(c);
  frondTexture.colorSpace = THREE.SRGBColorSpace;
  frondTexture.anisotropy = 4;
  return frondTexture;
}

/** Realistic palm: smooth tapered curved trunk with ring bands + drooping alpha-textured fronds. */
export function buildPalmTreeMesh(variant: number): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const curveDir = variant % 2 === 0 ? 1 : -1;
  const totalH = 7.4 + (variant % 3) * 0.9;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push(new THREE.Vector3(Math.pow(t, 1.6) * 1.1 * curveDir, t * totalH, Math.sin(t * 2.1 + variant) * 0.15));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tubularSegs = mobile ? 16 : 40;
  const radialSegs = mobile ? 7 : 12;
  const trunkGeo = new THREE.TubeGeometry(curve, tubularSegs, 0.24, radialSegs, false);
  // Taper + ring bands baked into vertex colours.
  const pos = trunkGeo.getAttribute('position') as THREE.BufferAttribute;
  const colors: number[] = [];
  const ringsPerSeg = radialSegs + 1;
  const c1 = new THREE.Color('#8a6a4c');
  const c2 = new THREE.Color('#6b4f37');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const seg = Math.floor(i / ringsPerSeg);
    const t = seg / tubularSegs;
    const center = curve.getPoint(t);
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).sub(center);
    v.multiplyScalar(1.25 - t * 0.55);
    pos.setXYZ(i, center.x + v.x, center.y + v.y, center.z + v.z);
    const band = (Math.sin(t * 120) + 1) * 0.5;
    tmp.copy(c1).lerp(c2, band * 0.7);
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  trunkGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  trunkGeo.computeVertexNormals();
  g.add(new THREE.Mesh(trunkGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));

  const top = curve.getPoint(1);
  const crown = new THREE.Group();
  crown.position.copy(top);
  g.add(crown);
  const nutMat = new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.8 });
  const nutCount = mobile ? 2 : 4;
  for (let i = 0; i < nutCount; i++) {
    const a = (i / nutCount) * Math.PI * 2;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.13, mobile ? 6 : 10, mobile ? 5 : 8), nutMat);
    nut.position.set(Math.cos(a) * 0.18, -0.2, Math.sin(a) * 0.18);
    crown.add(nut);
  }
  const tex = getFrondTexture();
  const frondMat = new THREE.MeshStandardMaterial({
    map: tex ?? undefined,
    color: tex ? '#ffffff' : '#4f8a45',
    alphaTest: 0.45,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.8,
  });
  // Bent ribbon frond geometry (shared)
  const len = 3.6;
  const fg = new THREE.PlaneGeometry(1.25, len, 1, mobile ? 5 : 12);
  const fp = fg.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i);
    const y = fp.getY(i) + len / 2; // 0..len along frond
    const t = y / len;
    const droop = -Math.pow(t, 1.8) * 1.9 + t * 0.6;
    const fold = Math.abs(x) * 0.35; // V-fold along the rachis
    fp.setXYZ(i, x * (1 - t * 0.35), droop + fold, y);
  }
  fg.computeVertexNormals();
  const frondCount = mobile ? 7 : 11;
  for (let i = 0; i < frondCount; i++) {
    const f = new THREE.Mesh(fg, frondMat);
    f.rotation.y = (i / frondCount) * Math.PI * 2 + variant * 0.4;
    f.rotation.x = -0.25 + ((i * 37) % 7) * 0.06;
    crown.add(f);
  }
  markShadows(g, !mobile, false);
  return mergeStaticGroup(g);
}

/** Leafy roadside shrub: displaced smooth blobs with green variation. */
export function buildBushMesh(variant: number): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const greens = ['#3f6d3a', '#4f8443', '#355e34', '#5c8d48'];
  const blobs = [
    [0, 0.6, 0, 0.78], [-0.58, 0.45, 0.2, 0.56], [0.6, 0.46, -0.18, 0.58], [0.12, 0.48, 0.52, 0.5], [-0.16, 0.46, -0.5, 0.5],
  ];
  const matCache: Record<string, THREE.MeshStandardMaterial> = {};
  const detail = mobile ? 1 : 2;
  blobs.forEach(([bx, by, bz, r], idx) => {
    const col = mobile ? greens[variant % greens.length] : greens[(idx + variant) % greens.length];
    if (!matCache[col]) matCache[col] = new THREE.MeshStandardMaterial({ color: col, roughness: 0.92 });
    const geo = displace(new THREE.IcosahedronGeometry(r, detail), 0.18, 7, variant * 3 + idx);
    const mesh = new THREE.Mesh(geo, matCache[col]);
    mesh.position.set(bx, by, bz);
    mesh.scale.set(1.1, 0.82, 1.05);
    g.add(mesh);
  });
  markShadows(g, !mobile, !mobile);
  return mergeStaticGroup(g);
}

/** Weathered sandstone boulder: smooth displaced rock. */
export function buildBoulderMesh(variant: number): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const tones = ['#c98478', '#d49a88', '#b87468'];
  const mat = new THREE.MeshStandardMaterial({ color: tones[variant % tones.length], roughness: 0.96 });
  const main = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(1.1, mobile ? 1 : 2), 0.22, 2.4, variant * 7 + 1), mat);
  main.scale.set(1.25, 0.72, 1.05);
  main.position.set(0, 0.55, 0);
  main.rotation.set(variant * 0.5, variant * 1.2, 0.2);
  const side = new THREE.Mesh(displace(new THREE.IcosahedronGeometry(0.66, 1), 0.25, 3.1, variant * 7 + 4), mat);
  side.scale.set(1.15, 0.7, 0.95);
  side.position.set(variant % 2 === 0 ? 0.85 : -0.85, 0.35, 0.32);
  g.add(main, side);
  markShadows(g, !mobile, !mobile);
  return mergeStaticGroup(g);
}

/** Upright gold coin with the bolt artwork on both faces. */
export function buildBoltDiscMesh(boltTex: THREE.Texture): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ffc531', emissive: '#7a4a00', emissiveIntensity: 0.5, metalness: 1, roughness: 0.22 });
  const coinGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.12, mobile ? 16 : 32);
  coinGeo.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(coinGeo, rimMat));
  if (!mobile) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.035, 8, 32), rimMat);
    ring.position.z = 0.06;
    const ring2 = ring.clone();
    ring2.position.z = -0.06;
    g.add(ring, ring2);
  }
  const faceGeo = new THREE.CircleGeometry(0.42, mobile ? 16 : 32);
  const faceMat = new THREE.MeshStandardMaterial({ map: boltTex, metalness: 0.7, roughness: 0.3, emissive: '#3a2400', emissiveIntensity: 0.6 });
  const front = new THREE.Mesh(faceGeo, faceMat);
  front.position.z = 0.062;
  const back = new THREE.Mesh(faceGeo, faceMat);
  back.rotation.y = Math.PI;
  back.position.z = -0.062;
  g.add(front, back);
  return mergeStaticGroup(g);
}

/** Floating purple 2x multiplier badge: hollow glowing frame + translucent medallion + ground beacon. */
export function build2xDiscMesh(discTex: THREE.Texture): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(0.96, 0.065, mobile ? 8 : 12, mobile ? 26 : 44),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(2.2, 1.15, 3.2, THREE.LinearSRGBColorSpace) }),
  );
  g.add(frame);

  const faceGeo = new THREE.CircleGeometry(0.68, mobile ? 20 : 32);
  const faceMat = new THREE.MeshBasicMaterial({
    map: discTex,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  const front = new THREE.Mesh(faceGeo, faceMat);
  front.position.z = 0.025;
  const back = new THREE.Mesh(faceGeo, faceMat);
  back.rotation.y = Math.PI;
  back.position.z = -0.025;
  g.add(front, back);

  const groundBeacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.04, 6, mobile ? 18 : 32).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(1.9, 0.9, 2.8, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  groundBeacon.name = 'groundBeacon';
  groundBeacon.position.y = -1.55;
  g.add(groundBeacon);

  noShadows(g);
  return g;
}

// ----------------------------------------------------------------------------- powerup pickups

export const POWERUP_COLORS: Record<PowerupKind, string> = {
  jetpack: '#ff8a1f',
  sneakers: '#3ee06a',
  magnet: '#ff3348',
  hoverboard: '#22d3ee',
  mystery: '#b46bff',
};

function buildMagnetIcon(): THREE.Group {
  const g = new THREE.Group();
  const red = paintMat('#e8202f', { metalness: 0.2, roughness: 0.3 });
  const silver = new THREE.MeshStandardMaterial({ color: '#e5e8ec', metalness: 1, roughness: 0.18 });
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.2, 16, 40, Math.PI), red);
  arc.rotation.z = 0;
  g.add(arc);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 20), red);
    leg.position.set(sx * 0.55, -0.21, 0);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.26, 20), silver);
    tip.position.set(sx * 0.55, -0.55, 0);
    g.add(leg, tip);
  }
  g.position.y = 0.2;
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

function buildJetpackIcon(): THREE.Group {
  const g = new THREE.Group();
  const tank = paintMat('#f2f3f5', { metalness: 0.7, roughness: 0.25 });
  const band = paintMat('#ff7a1a', { metalness: 0.3 });
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.7, 6, 18), tank);
    t.position.x = sx * 0.3;
    g.add(t);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.14, 20), band);
    b.position.set(sx * 0.3, 0.12, 0);
    g.add(b);
    const n = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.22, 16, 1, true), trimMat('#2a2c31', 0.3));
    n.position.set(sx * 0.3, -0.68, 0);
    g.add(n);
    const fl = new THREE.Mesh(plumeGeo(0.14, 0.7), plumeMat(3.5, 1.6, 0.3, 0.8));
    fl.rotation.x = Math.PI / 2;
    fl.position.set(sx * 0.3, -0.78, 0);
    g.add(fl);
  }
  g.add(roundedBox(0.36, 0.5, 0.2, band, 0.05, 0, 0.05, -0.15));
  return g;
}

function buildSneakerIcon(): THREE.Group {
  const g = new THREE.Group();
  const upper = new THREE.Shape();
  upper.moveTo(-0.7, 0);
  upper.lineTo(0.6, 0);
  upper.quadraticCurveTo(0.85, 0.05, 0.8, 0.25);
  upper.quadraticCurveTo(0.6, 0.35, 0.25, 0.42);
  upper.lineTo(-0.15, 0.8);
  upper.lineTo(-0.62, 0.82);
  upper.quadraticCurveTo(-0.78, 0.5, -0.7, 0);
  const geo = new THREE.ExtrudeGeometry(upper, { depth: 0.42, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4, curveSegments: 12 });
  geo.translate(0, 0, -0.21);
  g.add(new THREE.Mesh(geo, paintMat('#2fd35a', { metalness: 0.1, roughness: 0.4 })));
  const sole = roundedBox(1.62, 0.16, 0.56, new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.6 }), 0.07, 0.04, -0.05, 0);
  g.add(sole);
  for (let i = 0; i < 3; i++) {
    g.add(roundedBox(0.05, 0.05, 0.5, new THREE.MeshStandardMaterial({ color: '#ffffff' }), 0.02, 0.0 - i * 0.14, 0.52 + i * 0.07, 0));
  }
  // Wing for the "super" look
  const wing = new THREE.Shape();
  wing.moveTo(0, 0);
  wing.quadraticCurveTo(-0.3, 0.45, -0.75, 0.55);
  wing.quadraticCurveTo(-0.45, 0.3, -0.5, 0.15);
  wing.quadraticCurveTo(-0.25, 0.12, 0, 0);
  const wg = new THREE.ExtrudeGeometry(wing, { depth: 0.04, bevelEnabled: false });
  const w = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#bbbbbb', emissiveIntensity: 0.4 }));
  w.position.set(-0.55, 0.62, 0.26);
  g.add(w);
  g.scale.setScalar(0.85);
  return g;
}

function buildHoverboardIcon(): THREE.Group {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.absarc(0, -0.55, 0.32, Math.PI, 0, true);
  s.lineTo(0.32, 0.55);
  s.absarc(0, 0.55, 0.32, 0, Math.PI, true);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 16 });
  geo.translate(0, 0, -0.04);
  const deck = new THREE.Mesh(geo, paintMat('#ff3d7f', { metalness: 0.2 }));
  g.add(deck);
  const stripe = roundedBox(0.12, 1.3, 0.13, new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.4, 2.4, 3.0, THREE.LinearSRGBColorSpace) }), 0.04);
  g.add(stripe);
  g.rotation.z = 0.5;
  return g;
}

let mysteryTex: THREE.CanvasTexture | null = null;
function getMysteryTexture(): THREE.CanvasTexture | null {
  if (mysteryTex) return mysteryTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  const grd = g.createLinearGradient(0, 0, 256, 256);
  grd.addColorStop(0, '#c084fc');
  grd.addColorStop(1, '#6d28d9');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#fde047';
  g.lineWidth = 18;
  g.strokeRect(9, 9, 238, 238);
  g.fillStyle = '#ffffff';
  g.font = '900 170px "Plus Jakarta Sans", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 12;
  g.strokeStyle = '#3b0764';
  g.strokeText('?', 128, 140);
  g.fillText('?', 128, 140);
  mysteryTex = new THREE.CanvasTexture(c);
  mysteryTex.colorSpace = THREE.SRGBColorSpace;
  return mysteryTex;
}

function buildMysteryIcon(): THREE.Group {
  const g = new THREE.Group();
  const tex = getMysteryTexture();
  const mat = new THREE.MeshStandardMaterial({ map: tex ?? undefined, color: tex ? '#ffffff' : '#9d4dff', roughness: 0.35, metalness: 0.1, emissive: '#2a0a55', emissiveIntensity: 0.5 });
  g.add(roundedBox(1.0, 1.0, 1.0, mat, 0.1));
  return g;
}

/** Floating powerup pickup: compact icon inside a sheer shell + gimbal ring + ground beacon. */
export function buildPowerupMesh(kind: PowerupKind): THREE.Group {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.name = 'spin';
  g.add(spin);
  const icon =
    kind === 'jetpack' ? buildJetpackIcon()
      : kind === 'sneakers' ? buildSneakerIcon()
        : kind === 'magnet' ? buildMagnetIcon()
          : kind === 'hoverboard' ? buildHoverboardIcon()
            : buildMysteryIcon();
  icon.scale.multiplyScalar(0.66);
  spin.add(icon);
  const mobile = isCarBuilderMobile();
  const col = new THREE.Color(POWERUP_COLORS[kind]);
  const bubble = new THREE.Mesh(
    new THREE.SphereGeometry(0.72, mobile ? 14 : 24, mobile ? 10 : 16),
    mobile
      ? new THREE.MeshStandardMaterial({
          color: col, transparent: true, opacity: 0.07, roughness: 0.08, metalness: 0, depthWrite: false, envMapIntensity: 1.4,
        })
      : new THREE.MeshPhysicalMaterial({
          color: col, transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0, clearcoat: 1, depthWrite: false, envMapIntensity: 2,
        }),
  );
  bubble.castShadow = false;
  bubble.receiveShadow = false;
  g.add(bubble);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.024, mobile ? 5 : 8, mobile ? 20 : 40),
    new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3.0) }),
  );
  ring.name = 'ring';
  ring.castShadow = false;
  ring.receiveShadow = false;
  g.add(ring);

  const groundBeacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.038, 6, mobile ? 18 : 32).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: col.clone().multiplyScalar(2.4),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
  );
  groundBeacon.name = 'groundBeacon';
  groundBeacon.position.y = -1.2;
  groundBeacon.castShadow = false;
  groundBeacon.receiveShadow = false;
  g.add(groundBeacon);

  markShadows(icon, !mobile, false);
  return g;
}

/** Pressurized SpaceX COPV Cold-Gas Air Canister pickup (+40 AIR refill). */
export function buildAirCanisterMesh(): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.name = 'spin';
  spin.scale.setScalar(0.82);
  g.add(spin);

  const tankMat = new THREE.MeshStandardMaterial({
    color: '#0ea5e9',
    metalness: 0.72,
    roughness: 0.22,
    emissive: '#074060',
    emissiveIntensity: 0.45,
  });
  const chrome = new THREE.MeshStandardMaterial({ color: '#e6ebf2', metalness: 0.92, roughness: 0.18 });
  const terracotta = new THREE.MeshStandardMaterial({ color: '#d95338', metalness: 0.4, roughness: 0.35 });
  const glowCyan = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.4, 2.3, 3.2, THREE.LinearSRGBColorSpace),
  });

  const cyl = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.86, mobile ? 5 : 8, mobile ? 14 : 24), tankMat);
  cyl.rotation.z = 0.22;
  spin.add(cyl);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.18, mobile ? 12 : 20), terracotta);
  collar.position.set(-0.14, 0.62, 0);
  collar.rotation.z = 0.22;
  spin.add(collar);

  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.2, mobile ? 10 : 16), chrome);
  valve.position.set(-0.17, 0.76, 0);
  valve.rotation.z = 0.22;
  spin.add(valve);

  const strapMat = glowCyan;
  for (const sy of [-0.2, 0.22]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.025, 6, mobile ? 16 : 28).rotateX(Math.PI / 2), strapMat);
    band.position.set(-sy * 0.22, sy, 0);
    band.rotation.z = 0.22;
    spin.add(band);
  }

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.74, 0.026, mobile ? 5 : 8, mobile ? 20 : 36),
    glowCyan,
  );
  ring.name = 'ring';
  g.add(ring);

  const groundBeacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.036, 6, mobile ? 18 : 32).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.35, 2.0, 2.9, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  groundBeacon.name = 'groundBeacon';
  groundBeacon.position.y = -1.0;
  g.add(groundBeacon);

  noShadows(g);
  return g;
}

/** High-altitude 4.1 m open-center Orbital Boost Gate with concentric cyan/terracotta rings & spinning chevrons. */
export function buildOrbitalRingMesh(): THREE.Group {
  const mobile = isCarBuilderMobile();
  const g = new THREE.Group();

  const carbonCollarMat = trimMat('#151922', 0.36);
  const cyanCol = new THREE.Color('#38bdf8');
  const terraCol = new THREE.Color('#D95338');
  const cyanGlow = new THREE.MeshBasicMaterial({ color: cyanCol.clone().multiplyScalar(2.6) });
  const terraGlow = new THREE.MeshBasicMaterial({ color: terraCol.clone().multiplyScalar(2.6) });

  const staticFrame = new THREE.Group();
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(2.13, 0.068, mobile ? 6 : 10, mobile ? 24 : 44),
    carbonCollarMat,
  );
  staticFrame.add(collar);

  const cleatGeo = new THREE.BoxGeometry(0.24, 0.16, 0.24);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const cleat = new THREE.Mesh(cleatGeo, carbonCollarMat);
    cleat.position.set(Math.cos(a) * 2.13, Math.sin(a) * 2.13, 0);
    cleat.rotation.z = a;
    staticFrame.add(cleat);
  }

  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.05, 0.038, mobile ? 6 : 10, mobile ? 24 : 44),
    cyanGlow,
  );
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.85, 0.032, mobile ? 6 : 10, mobile ? 24 : 44),
    terraGlow,
  );
  staticFrame.add(outerRing, innerRing);
  g.add(mergeStaticGroup(staticFrame));

  const innerSpin = new THREE.Group();
  innerSpin.name = 'innerSpin';
  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(-0.24, -0.14);
  chevronShape.lineTo(0.06, 0);
  chevronShape.lineTo(-0.24, 0.14);
  chevronShape.lineTo(-0.14, 0);
  chevronShape.closePath();
  const chevronGeo = new THREE.ExtrudeGeometry(chevronShape, { depth: 0.05, bevelEnabled: false });
  chevronGeo.translate(0, 0, -0.025);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const tab = new THREE.Mesh(chevronGeo, i % 2 === 0 ? cyanGlow : terraGlow);
    tab.position.set(Math.cos(a) * 1.66, Math.sin(a) * 1.66, 0);
    tab.rotation.z = a + Math.PI;
    innerSpin.add(tab);
  }
  g.add(innerSpin);

  const portalShimmer = new THREE.Mesh(
    new THREE.CircleGeometry(1.82, mobile ? 20 : 36),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.22, 0.85, 1.4, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  g.add(portalShimmer);

  noShadows(g);
  return g;
}
