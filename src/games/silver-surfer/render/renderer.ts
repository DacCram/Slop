// Silver Surfer Three.js view. Ported from Neon Dash src/render/renderer.js + src/world/*.js (MIT):
// neon night city -> golden-hour sunset freeway. Reads the run state; never writes to it.
//
// Axis mapping (fixes the old mirrored build): logic forward (+z / distance) -> Three.js -Z.
// The camera sits at +Z looking toward -Z, so logic +x is screen-right. Lane 0 (yellow line) is on
// the left, lane 4 (white line) on the right. Everything is placed relative to the player's
// distance so float precision never degrades on long runs.
import * as THREE from 'three';
import { PHYS, PLAYER, ROAD_HALF_WIDTH, SIGN_TEXTS, VEHICLE, type VehicleType } from '../logic/constants';
import type { Run } from '../logic/run';
import {
  ROAD_PERIOD, ROAD_TEX_WIDTH_M, loadCropped, makeGlowTexture, makeGroundTexture, makeRoadTexture,
  makeShadowTexture, makeSignTexture, makeWindowTextures, type Cropped,
} from './textures';

const HAZE = new THREE.Color('#f0a585');
const SUN_DIR = new THREE.Vector3(0, 0.07, -1).normalize();
const VIEW = 300;
const BARRIER_X = ROAD_HALF_WIDTH + 0.35;

const hash = (n: number, salt = 0): number => {
  let x = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const Z = (relZ: number): number => -relZ; // logic relative distance -> Three.js z

const TRAFFIC_FILES: Record<Exclude<VehicleType, 'flying_car'>, string> = {
  sedan: 'traffic_sedan.png',
  taxi: 'traffic_taxi.png',
  pickup: 'traffic_pickup.png',
  van: 'traffic_van.png',
  box_truck: 'traffic_box_truck.png',
  car_carrier: 'traffic_car_carrier.png',
};
const FLYING_TINTS = ['#ffffff', '#ff5a4f', '#5a8cff'];
const BUILDING_COLOURS = ['#8a5a44', '#d48a8a', '#d9894f', '#c9a27a', '#b86a6a', '#a8705a', '#e0a070'];
const FLAME_FRACTION = 0.12; // bottom share of the car image that is thruster flame

interface SpriteSet { mat: THREE.SpriteMaterial; aspect: number }

export class SilverSurfer3DRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
  isLoaded = false;

  private w = 0;
  private h = 0;
  private last = performance.now();
  private disposed = false;
  private sky!: THREE.Mesh;
  private sun!: THREE.Group;
  private skyline = new THREE.Group();
  private clouds = new THREE.Group();
  private roadTex = makeRoadTexture();
  private groundTex = makeGroundTexture();
  private postsL!: THREE.InstancedMesh;
  private postsR!: THREE.InstancedMesh;
  private props: Array<{ obj: THREE.Object3D; side: -1 | 1; kind: 'palm' | 'bush' | 'rock'; k: number }> = [];
  private buildings: Array<{ mesh: THREE.Mesh; side: -1 | 1; k: number; ring: 0 | 1; slot: number }> = [];
  private carSprite!: THREE.Sprite;
  private carBody: Cropped | null = null;
  private carFull: Cropped | null = null;
  private carShadow!: THREE.Mesh;
  private thrustGlow!: THREE.Sprite;
  private trafficSets: Partial<Record<VehicleType, SpriteSet[]>> = {};
  private trafficSprites: THREE.Sprite[] = [];
  private trafficShadows: THREE.Mesh[] = [];
  private boltSet: SpriteSet | null = null;
  private boltSprites: THREE.Sprite[] = [];
  private discSet: SpriteSet | null = null;
  private discSprites: THREE.Sprite[] = [];
  private discGlows: THREE.Sprite[] = [];
  private signMats: THREE.MeshBasicMaterial[] = [];
  private gantries: THREE.Group[] = [];
  private palmSet: SpriteSet | null = null;
  private bushSet: SpriteSet | null = null;
  private dim!: THREE.Mesh;
  private shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private shadowMat: THREE.MeshBasicMaterial;
  private glowTex = makeGlowTexture('rgba(190,225,255,1)', 'rgba(120,170,255,0)');
  private camPos = new THREE.Vector3(0, 3.2, 9);
  private camLook = new THREE.Vector3(0, 1.2, -14);
  private flyBlend = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(HAZE);
    this.scene.fog = new THREE.Fog(HAZE, 90, VIEW + 40);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false });
    this.camera.add(this.makeDim());
    this.scene.add(this.camera);
    this.buildSky();
    this.buildLights();
    this.buildRoad();
    this.buildBuildings();
    this.buildSigns();
    this.buildPlayer();
    void this.loadAssets();
  }

  // ---------------------------------------------------------------- build

  private makeDim(): THREE.Mesh {
    this.dim = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.MeshBasicMaterial({ color: '#1a0f1e', transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }),
    );
    this.dim.position.z = -0.5;
    this.dim.renderOrder = 999;
    return this.dim;
  }

  private buildSky(): void {
    // Gradient dome: orange-pink horizon -> pale lavender overhead, warm glow around the sun.
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        sunDir: { value: SUN_DIR },
        cLow: { value: new THREE.Color('#f39a72') },
        cHorizon: { value: new THREE.Color('#f7ad86') },
        cMid: { value: new THREE.Color('#f2bfae') },
        cTop: { value: new THREE.Color('#b9b5da') },
        cSun: { value: new THREE.Color('#ffe2b0') },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 sunDir, cLow, cHorizon, cMid, cTop, cSun; varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 col = h < 0.0 ? mix(cHorizon, cLow, clamp(-h*6.0,0.0,1.0))
                   : h < 0.14 ? mix(cHorizon, cMid, h/0.14)
                   : mix(cMid, cTop, clamp((h-0.14)/0.5,0.0,1.0));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          col += cSun * (pow(s, 12.0)*0.35 + pow(s, 90.0)*0.4);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), mat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // Low pale sun disc dead ahead + halo.
    this.sun = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(26, 48),
      new THREE.MeshBasicMaterial({ color: '#fff4d8', fog: false, depthWrite: false }),
    );
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture('rgba(255,236,190,0.9)', 'rgba(255,190,140,0)'),
      fog: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
    }));
    halo.scale.set(150, 150, 1);
    disc.renderOrder = halo.renderOrder = -9;
    this.sun.add(halo, disc);
    this.scene.add(this.sun);

    // A few small low-poly orange / pink clouds.
    const cloudMats = ['#f6b49a', '#f3a1a0', '#f9c3a3'].map(
      (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, fog: false, emissive: new THREE.Color(c).multiplyScalar(0.55) }),
    );
    for (let i = 0; i < 7; i++) {
      const cl = new THREE.Group();
      const n = 3 + Math.floor(hash(i, 1) * 3);
      for (let j = 0; j < n; j++) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), cloudMats[(i + j) % 3]);
        m.scale.set(9 + hash(i, j) * 9, 3 + hash(j, i) * 2.5, 6);
        m.position.set(j * 9 - n * 4, hash(i * 3 + j, 2) * 2, 0);
        cl.add(m);
      }
      const ang = (hash(i, 4) - 0.5) * 2.4;
      cl.position.set(Math.sin(ang) * 520, 55 + hash(i, 5) * 110, -Math.cos(ang) * 520);
      cl.lookAt(0, cl.position.y, 0);
      cl.renderOrder = -8;
      this.clouds.add(cl);
    }
    this.scene.add(this.clouds);

    // Distant city skyline fading into orange haze (always far away, moves with the camera).
    const towerGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (let i = 0; i < 70; i++) {
      const d = 360 + hash(i, 7) * 160;
      const ang = (hash(i, 8) - 0.5) * 2.3;
      const h = 25 + Math.pow(hash(i, 9), 2) * 110;
      const haze = Math.min(1, (d - 330) / 220);
      const col = new THREE.Color('#9a6a72').lerp(new THREE.Color('#e9a088'), 0.35 + haze * 0.5);
      const m = new THREE.Mesh(towerGeo, new THREE.MeshBasicMaterial({ color: col, fog: false }));
      m.scale.set(12 + hash(i, 10) * 18, h, 12);
      m.position.set(Math.sin(ang) * d, -2, -Math.cos(ang) * d);
      m.rotation.y = -ang;
      m.renderOrder = -7;
      this.skyline.add(m);
    }
    this.scene.add(this.skyline);
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight('#ffe0c8', '#7a5a62', 1.6));
    const key = new THREE.DirectionalLight('#ffc48a', 1.7);
    key.position.set(-30, 40, 25);
    this.scene.add(key);
  }

  private buildRoad(): void {
    const len = VIEW + 60;
    this.roadTex.repeat.set(1, len / ROAD_PERIOD);
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_TEX_WIDTH_M, len).rotateX(-Math.PI / 2).translate(0, 0, -len / 2 + 30),
      new THREE.MeshLambertMaterial({ map: this.roadTex }),
    );
    road.name = 'road';
    this.scene.add(road);

    this.groundTex.repeat.set(30, len / 10);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, len).rotateX(-Math.PI / 2).translate(0, -0.03, -len / 2 + 30),
      new THREE.MeshLambertMaterial({ map: this.groundTex }),
    );
    ground.name = 'ground';
    this.scene.add(ground);

    // Low tan concrete guardrails with posts.
    const barrierMat = new THREE.MeshLambertMaterial({ color: '#d2b48c' });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, len).translate(0, 0.375, -len / 2 + 30), barrierMat);
      wall.position.x = side * BARRIER_X;
      this.scene.add(wall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, len).translate(0, 0.8, -len / 2 + 30), new THREE.MeshLambertMaterial({ color: '#e3c9a2' }));
      cap.position.x = side * BARRIER_X;
      this.scene.add(cap);
    }
    const postGeo = new THREE.BoxGeometry(0.3, 1.1, 0.3).translate(0, 0.55, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: '#b89a74' });
    const n = Math.ceil(len / 6);
    this.postsL = new THREE.InstancedMesh(postGeo, postMat, n);
    this.postsR = new THREE.InstancedMesh(postGeo, postMat, n);
    this.scene.add(this.postsL, this.postsR);
  }

  private buildBuildings(): void {
    const [winMap, winEmissive] = makeWindowTextures();
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (const side of [-1, 1] as const) {
      for (const ring of [0, 1] as const) {
        const count = ring === 0 ? 22 : 14;
        for (let k = 0; k < count; k++) {
          const map = winMap.clone();
          const em = winEmissive.clone();
          map.needsUpdate = em.needsUpdate = true;
          const wall = new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: em, emissiveIntensity: 0.55 });
          const roof = new THREE.MeshLambertMaterial({ color: '#9b7060' });
          const mesh = new THREE.Mesh(geo, [wall, wall, roof, roof, wall, wall]);
          this.scene.add(mesh);
          this.buildings.push({ mesh, side, k, ring, slot: -999 });
        }
      }
    }
  }

  private buildSigns(): void {
    for (let i = 0; i < SIGN_TEXTS.length; i++) {
      this.signMats.push(new THREE.MeshBasicMaterial({ map: makeSignTexture(i) }));
    }
    const steel = new THREE.MeshLambertMaterial({ color: '#2f5a3e' });
    const span = BARRIER_X * 2 + 1;
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 9, 0.45).translate(0, 4.5, 0), steel);
        post.position.x = side * (BARRIER_X + 0.6);
        g.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.4, 0.4), steel);
      beam.position.y = 8.75;
      const beam2 = beam.clone();
      beam2.position.y = 8.0;
      g.add(beam, beam2);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 3.7), this.signMats[0]);
      panel.position.set(0, 6.7, 0.25);
      panel.name = 'panel';
      const back = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.8, 0.2), steel);
      back.position.set(0, 6.7, 0.1);
      g.add(back, panel);
      g.visible = false;
      this.scene.add(g);
      this.gantries.push(g);
    }
  }

  private buildPlayer(): void {
    this.carSprite = new THREE.Sprite(new THREE.SpriteMaterial({ alphaTest: 0.3, transparent: false }));
    this.carSprite.visible = false;
    this.carSprite.renderOrder = 5;
    this.scene.add(this.carSprite);
    this.carShadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.carShadow.position.y = 0.02;
    this.scene.add(this.carShadow);
    this.thrustGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.thrustGlow.visible = false;
    this.scene.add(this.thrustGlow);
  }

  private async loadAssets(): Promise<void> {
    const mk = (c: Cropped, extra: Partial<THREE.SpriteMaterialParameters> = {}): SpriteSet => ({
      mat: new THREE.SpriteMaterial({ map: c.tex, alphaTest: 0.3, transparent: false, ...extra }),
      aspect: c.aspect,
    });
    try {
      const [body, full, palm, bush, bolt, disc, ...traffic] = await Promise.all([
        loadCropped('player_car.png', { keepTop: 1 - FLAME_FRACTION }),
        loadCropped('player_car.png'),
        loadCropped('env_palm_tree.png'),
        loadCropped('env_bush_boulder.png'),
        loadCropped('pickup_gold_bolt.png'),
        loadCropped('pickup_multiplier_2x.png'),
        ...Object.values(TRAFFIC_FILES).map((f) => loadCropped(f)),
      ]);
      if (this.disposed) return;
      this.carBody = body;
      this.carFull = full;
      this.palmSet = mk(palm);
      this.bushSet = mk(bush);
      this.boltSet = mk(bolt);
      this.discSet = mk(disc);
      Object.keys(TRAFFIC_FILES).forEach((type, i) => {
        this.trafficSets[type as VehicleType] = [mk(traffic[i])];
      });
      this.trafficSets.flying_car = FLYING_TINTS.map((c) => mk(full, { color: new THREE.Color(c) }));
      this.buildProps();
    } catch {
      // Missing art: the scene still renders road, sky, buildings and signs.
    }
    this.isLoaded = true;
  }

  private buildProps(): void {
    if (!this.palmSet || !this.bushSet) return;
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const rockMats = ['#d98c8c', '#c97a80', '#e3a09a'].map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
    for (const side of [-1, 1] as const) {
      for (let k = 0; k < 26; k++) {
        const palm = new THREE.Sprite(this.palmSet.mat);
        this.scene.add(palm);
        this.props.push({ obj: palm, side, kind: 'palm', k });
      }
      for (let k = 0; k < 20; k++) {
        const bush = new THREE.Sprite(this.bushSet.mat);
        this.scene.add(bush);
        this.props.push({ obj: bush, side, kind: 'bush', k });
      }
      for (let k = 0; k < 20; k++) {
        const rock = new THREE.Mesh(rockGeo, rockMats[k % 3]);
        this.scene.add(rock);
        this.props.push({ obj: rock, side, kind: 'rock', k });
      }
    }
  }

  // ---------------------------------------------------------------- per frame

  render(state: Run, width: number, height: number, isMenu = false): void {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (width !== this.w || height !== this.h) {
      this.w = width;
      this.h = height;
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / Math.max(1, height);
      this.camera.updateProjectionMatrix();
    }
    const p = state.player;
    const dist = p.dist;

    // Road + verge scroll (texture offset, mod 1 to stay precise).
    this.roadTex.offset.y = (dist / ROAD_PERIOD) % 1;
    this.groundTex.offset.y = (dist / 10) % 1;
    const m = new THREE.Matrix4();
    const phase = dist % 6;
    for (let i = 0; i < this.postsL.count; i++) {
      const z = Z(i * 6 - phase - 20);
      m.makeTranslation(-BARRIER_X - 0.05, 0, z);
      this.postsL.setMatrixAt(i, m);
      m.makeTranslation(BARRIER_X + 0.05, 0, z);
      this.postsR.setMatrixAt(i, m);
    }
    this.postsL.instanceMatrix.needsUpdate = this.postsR.instanceMatrix.needsUpdate = true;

    this.updateBuildings(dist);
    this.updateProps(dist);
    this.updateSigns(state);
    this.updateTraffic(state);
    this.updatePickups(state, now);
    this.updatePlayer(state, now, isMenu);
    this.updateCamera(state, dt);

    // Sky elements follow the camera so they always sit on the horizon.
    const cp = this.camera.position;
    this.sky.position.copy(cp);
    this.clouds.position.set(cp.x, 0, cp.z);
    this.skyline.position.set(cp.x * 0.6, 0, cp.z);
    this.sun.position.copy(cp).addScaledVector(SUN_DIR, 600);
    this.sun.lookAt(cp);

    // Death: dim the scene.
    const dimTarget = state.state === 'dead' ? Math.min(0.42, state.deathT * 0.7) : 0;
    (this.dim.material as THREE.MeshBasicMaterial).opacity = dimTarget;

    this.renderer.render(this.scene, this.camera);
  }

  private updateBuildings(dist: number): void {
    for (const b of this.buildings) {
      const spacing = b.ring === 0 ? 17 : 34;
      const count = b.ring === 0 ? 22 : 14;
      const start = Math.floor((dist - 30) / spacing);
      let slot = start + ((((b.k - start) % count) + count) % count);
      const seed = slot * 2 + (b.side > 0 ? 1 : 0) + b.ring * 1000;
      const mesh = b.mesh;
      if (slot !== b.slot) {
        b.slot = slot;
        const w = b.ring === 0 ? 10 + hash(seed, 1) * 9 : 14 + hash(seed, 1) * 12;
        const hgt = b.ring === 0 ? 6 + Math.pow(hash(seed, 2), 1.8) * 14 : 22 + Math.pow(hash(seed, 2), 1.3) * 50;
        const d = b.ring === 0 ? 9 + hash(seed, 3) * 6 : 14 + hash(seed, 3) * 10;
        mesh.scale.set(w, hgt, d);
        const mats = mesh.material as THREE.MeshLambertMaterial[];
        const wall = mats[0];
        wall.color.set(BUILDING_COLOURS[Math.floor(hash(seed, 4) * BUILDING_COLOURS.length)]);
        wall.map!.repeat.set(Math.max(1, Math.round(w / 9)), Math.max(1, Math.round(hgt / 8)));
        wall.emissiveMap!.repeat.copy(wall.map!.repeat);
        wall.map!.offset.x = wall.emissiveMap!.offset.x = Math.floor(hash(seed, 6) * 4) / 4;
        const off = b.ring === 0 ? 24 + hash(seed, 5) * 10 : 62 + hash(seed, 5) * 35;
        mesh.position.x = b.side * (BARRIER_X + off + w / 2);
        mesh.visible = hash(seed, 7) > (b.ring === 0 ? 0.3 : 0.15);
      }
      mesh.position.z = Z(slot * spacing - dist);
    }
  }

  private updateProps(dist: number): void {
    if (!this.palmSet || !this.bushSet) return;
    for (const pr of this.props) {
      const spacing = pr.kind === 'palm' ? 12 : 16;
      const count = pr.kind === 'palm' ? 26 : 20;
      const start = Math.floor((dist - 15) / spacing);
      const slot = start + ((((pr.k - start) % count) + count) % count);
      const salt = pr.kind === 'palm' ? 11 : pr.kind === 'bush' ? 23 : 37;
      const seed = slot * 2 + (pr.side > 0 ? 1 : 0);
      const jitter = (hash(seed, salt) - 0.5) * spacing * 0.6;
      const z = Z(slot * spacing + jitter + (pr.kind === 'rock' ? 7 : pr.kind === 'bush' ? 4 : 0) - dist);
      pr.obj.visible = hash(seed, salt + 1) < (pr.kind === 'palm' ? 0.85 : 0.6);
      if (pr.obj instanceof THREE.Sprite) {
        const set = pr.kind === 'palm' ? this.palmSet : this.bushSet;
        const wdt = pr.kind === 'palm' ? 5 + hash(seed, salt + 2) * 2 : 3.2 + hash(seed, salt + 2) * 1.6;
        pr.obj.scale.set(wdt, wdt * set.aspect, 1);
        pr.obj.center.set(0.5, 0.02);
        const off = pr.kind === 'palm' ? 2.2 + hash(seed, salt + 3) * 2.5 : 4 + hash(seed, salt + 3) * 8;
        pr.obj.position.set(pr.side * (BARRIER_X + off), 0, z);
      } else {
        const s = 0.7 + hash(seed, salt + 2) * 1.5;
        pr.obj.scale.set(s * 1.3, s * 0.8, s);
        pr.obj.rotation.set(hash(seed, 1) * 3, hash(seed, 2) * 3, 0);
        pr.obj.position.set(pr.side * (BARRIER_X + 1.8 + hash(seed, salt + 3) * 10), s * 0.35, z);
      }
    }
  }

  private updateSigns(state: Run): void {
    const dist = state.player.dist;
    for (let i = 0; i < this.gantries.length; i++) {
      const g = this.gantries[i];
      const s = state.signs[i];
      if (!s) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      g.position.set(0, 0, Z(s.z - dist));
      (g.getObjectByName('panel') as THREE.Mesh).material = this.signMats[s.textIndex];
    }
  }

  private shadowFor(list: THREE.Mesh[], i: number): THREE.Mesh {
    if (!list[i]) {
      list[i] = new THREE.Mesh(this.shadowGeo, this.shadowMat);
      list[i].position.y = 0.025;
      this.scene.add(list[i]);
    }
    return list[i];
  }

  private spriteFor(list: THREE.Sprite[], i: number, mat: THREE.SpriteMaterial): THREE.Sprite {
    if (!list[i]) {
      list[i] = new THREE.Sprite(mat);
      this.scene.add(list[i]);
    }
    list[i].material = mat;
    list[i].visible = true;
    return list[i];
  }

  private updateTraffic(state: Run): void {
    const dist = state.player.dist;
    let n = 0;
    for (const v of state.vehicles) {
      const sets = this.trafficSets[v.type];
      const rel = v.z - dist;
      if (!sets || rel > VIEW) continue;
      const spec = VEHICLE[v.type];
      const set = sets[v.flying ? v.variant % sets.length : 0];
      const sp = this.spriteFor(this.trafficSprites, n, set.mat);
      const w = spec.w * 1.12;
      if (v.flying) {
        sp.scale.set(w, w * set.aspect, 1);
        sp.center.set(0.5, FLAME_FRACTION);
        sp.position.set(v.x, v.y + Math.sin(rel * 0.3) * 0.15, Z(rel - spec.d / 2));
      } else {
        sp.scale.set(w, w * set.aspect, 1);
        sp.center.set(0.5, 0.0);
        sp.position.set(v.x, 0, Z(rel - spec.d / 2));
      }
      const sh = this.shadowFor(this.trafficShadows, n);
      sh.visible = true;
      const fade = v.flying ? 0.55 : 1;
      sh.scale.set(spec.w * 1.25 * fade, 1, spec.d * 1.05 * fade);
      sh.position.set(v.x, 0.025, Z(rel));
      n++;
    }
    for (let i = n; i < this.trafficSprites.length; i++) {
      this.trafficSprites[i].visible = false;
      this.trafficShadows[i].visible = false;
    }
  }

  private updatePickups(state: Run, now: number): void {
    const dist = state.player.dist;
    let n = 0;
    if (this.boltSet) {
      for (const b of state.bolts) {
        const rel = b.z - dist;
        if (rel > VIEW * 0.8) continue;
        const sp = this.spriteFor(this.boltSprites, n++, this.boltSet.mat);
        const w = 1.45;
        sp.scale.set(w, w * this.boltSet.aspect, 1);
        sp.position.set(b.x, b.y + Math.sin(now * 0.004 + b.z) * 0.12, Z(rel));
      }
    }
    for (let i = n; i < this.boltSprites.length; i++) this.boltSprites[i].visible = false;
    n = 0;
    if (this.discSet) {
      for (const d of state.discs) {
        const rel = d.z - dist;
        if (rel > VIEW) continue;
        const sp = this.spriteFor(this.discSprites, n, this.discSet.mat);
        const w = 2.6;
        sp.scale.set(w, w * this.discSet.aspect, 1);
        sp.position.set(d.x, d.y + Math.sin(now * 0.003) * 0.25, Z(rel));
        if (!this.discGlows[n]) {
          this.discGlows[n] = new THREE.Sprite(new THREE.SpriteMaterial({
            map: makeGlowTexture('rgba(200,120,255,0.85)', 'rgba(160,60,255,0)'),
            blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
          }));
          this.scene.add(this.discGlows[n]);
        }
        const gl = this.discGlows[n];
        gl.visible = true;
        gl.scale.set(6, 6, 1);
        gl.position.copy(sp.position).z += 0.1;
        n++;
      }
    }
    for (let i = n; i < this.discSprites.length; i++) {
      this.discSprites[i].visible = false;
      this.discGlows[i].visible = false;
    }
  }

  private updatePlayer(state: Run, now: number, isMenu: boolean): void {
    const p = state.player;
    if (!this.carBody || !this.carFull) return;
    const flames = p.thrusting && !isMenu;
    const tex = flames ? this.carFull : this.carBody;
    const mat = this.carSprite.material;
    if (mat.map !== tex.tex) {
      mat.map = tex.tex;
      mat.needsUpdate = true;
    }
    const w = PLAYER.width * 1.12;
    const fullH = w * this.carFull.aspect;
    const bodyH = fullH * (1 - FLAME_FRACTION);
    const hgt = flames ? fullH : bodyH;
    this.carSprite.scale.set(w, hgt, 1);
    // Rotate about the body centre so the roll spins in place.
    const cy = flames ? (FLAME_FRACTION * fullH + bodyH / 2) / fullH : 0.5;
    this.carSprite.center.set(0.5, cy);
    const bob = p.grounded ? Math.sin(now * 0.02) * 0.012 : 0;
    const rear = Z(-PLAYER.depth / 2);
    this.carSprite.position.set(p.x, p.y + bodyH / 2 + bob, rear);
    mat.rotation = -p.rollAngle - p.tilt * 0.08;
    // Revive invulnerability (3 s) blinks the car.
    this.carSprite.visible = state.invuln > 0 && state.invuln <= 3.01 ? Math.floor(now / 90) % 2 === 0 : true;

    // Shadow shrinks + fades with altitude: makes the hop arc readable.
    const k = Math.max(0.25, 1 - p.y / 12);
    this.carShadow.scale.set(PLAYER.width * 1.35 * k, 1, PLAYER.depth * 1.05 * k);
    this.carShadow.position.set(p.x, 0.03, Z(0));

    this.thrustGlow.visible = p.thrusting;
    if (p.thrusting) {
      const s = 1.3 + Math.sin(now * 0.05) * 0.15;
      this.thrustGlow.scale.set(s * 1.5, s * 0.6, 1);
      this.thrustGlow.position.set(p.x, p.y + 0.12, rear + 0.2);
    }
  }

  private updateCamera(state: Run, dt: number): void {
    const p = state.player;
    const target = Math.min(1, Math.max(0, p.y / PHYS.flyCeiling)) * (p.grounded ? 0 : 1);
    this.flyBlend += (target - this.flyBlend) * (1 - Math.exp(-3 * dt));
    const f = this.flyBlend;
    // Behind and slightly above; in flight it pulls back and up.
    const want = new THREE.Vector3(p.x * 0.7, p.y * 0.8 + 3.0 + f * 2.2, 8.6 + f * 4.0);
    const look = new THREE.Vector3(p.x * 0.85, p.y * 0.85 + 1.3, -16);
    if (state.state === 'dead') {
      want.y += 0.5;
    }
    const a = 1 - Math.exp(-7 * dt);
    this.camPos.lerp(want, a);
    this.camLook.lerp(look, a);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  dispose(): void {
    this.disposed = true;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
    });
    this.renderer.dispose();
  }
}

