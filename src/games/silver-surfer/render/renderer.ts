// Silver Surfer Three.js view. Ported from Neon Dash src/render/renderer.js + src/world/*.js (MIT):
// Golden-hour & moonlit coastal freeway with PBR materials, ACES tone mapping + selective HDR bloom,
// lofted 2026 Roadster + Tesla fleet, Subway-Surfers powerups, cold-gas thruster vapor & dust particles.
// Reads the run state; never writes to it.
//
// Axis mapping (fixes the old mirrored build): logic forward (+z / distance) -> Three.js -Z.
// The camera sits at +Z looking toward -Z, so logic +x is screen-right. Lane 0 (yellow line) is on
// the left, lane 4 (white line) on the right. Everything is placed relative to the player's
// distance so float precision never degrades on long runs.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  PLAYER, ROAD_HALF_WIDTH, ROLL, SIGN_GANTRY, SIGN_TEXTS, STARBASE_SIGN_TEXTS, VEHICLE,
  type CameraMode, type PowerupKind, type StarbasePadEvent, type VehicleType,
} from '../logic/constants';
import type { Run } from '../logic/run';
import { buildFleetVehicle, buildRoadster2026, mergeStaticGroup, setCarBuilderQuality, type FleetModel } from './carBuilder';
import {
  POWERUP_COLORS, build2xDiscMesh, buildAirCanisterMesh, buildBoltDiscMesh, buildBoulderMesh, buildBushMesh,
  buildOrbitalRingMesh, buildPalmTreeMesh, buildPlayerCarMesh, buildPowerupMesh, buildTrafficMesh, type PlayerCarRig,
} from './meshes';
import {
  buildFullStackRig, buildMechazillaTowerMesh, buildMechazillaTowerRig,
  buildStarshipBellyflopMesh, buildStarshipUpperStageRig, buildSuperHeavyBoosterRig,
  cloneFullStackRig, cloneMechazillaTowerRig, cloneStarshipUpperStageRig, cloneSuperHeavyBoosterRig,
  type FullStackRig, type MechazillaTowerRig, type StarshipUpperStageRig, type SuperHeavyBoosterRig,
} from './starbaseMeshes';
import {
  ROAD_PERIOD, ROAD_TEX_WIDTH_M, make2xDiscTexture, makeBillboardTexture, makeBoltDiscTexture,
  makeBuildingWindowVariants, makeChevronTexture, makeCloudTexture, makeGlowTexture, makeGroundTexture,
  makeHeadlightBeamTexture, makeNightGroundTexture, makeNightRoadTexture, makeRampChevronTexture, makeRaptorGlowTexture,
  makeRoadBumpTexture, makeRoadRoughnessTexture, makeRoadTexture, makeShadowTexture, makeSignTexture,
  makeSkylineTowerTexture, makeSmokeTexture, makeStarbaseBillboardTexture, makeStarbaseGroundTexture,
  makeStarbaseSignTexture, makeTailGlowTexture, type WindowFacadeVariant,
} from './textures';

export type SceneBiome = 'coast' | 'starbase';
export type GraphicsQuality = 'eco' | 'high' | '4k';

const HAZE = new THREE.Color('#f0a888');
const NIGHT_HAZE = new THREE.Color('#131c3d');
const STARBASE_HAZE = new THREE.Color('#c85a3a');
const ORBITAL_HAZE = new THREE.Color('#090d1b');
const SUN_DIR = new THREE.Vector3(0, 0.075, -1).normalize();
const MOON_DIR = new THREE.Vector3(0, 0.145, -1).normalize();
const BARRIER_X = ROAD_HALF_WIDTH + 0.35;

function detectMobileTier(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = Math.min(window.innerWidth || 1280, window.innerHeight || 800) < 680;
  const uaMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return coarse || smallScreen || uaMobile;
}

const hash = (n: number, salt = 0): number => {
  const x = Math.sin(n * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const Z = (relZ: number): number => -relZ; // logic relative distance -> Three.js z

const BUILDING_COLOURS = ['#9a6a55', '#d08e88', '#d6905c', '#c8a684', '#b4726e', '#a87864', '#dba478'];
const NIGHT_BUILDING_COLOURS = ['#1c2238', '#232942', '#181e30', '#2b2440', '#1f283d', '#252038', '#20263f'];
const STARBASE_BUILDING_COLOURS = ['#1f2533', '#282f3f', '#2d282c', '#1d2432', '#262e3d'];

interface BuildingSlot {
  tower: THREE.Mesh;
  side: -1 | 1;
  k: number;
  ring: 0 | 1;
  slot: number;
  x: number;
  w: number;
  hgt: number;
  d: number;
  visible: boolean;
  hasCrown: boolean;
}

interface StarbasePadSlot {
  group: THREE.Group;
  tower: MechazillaTowerRig;
  fullStack: FullStackRig;
  booster: SuperHeavyBoosterRig;
  ship: StarshipUpperStageRig;
  padGlow: THREE.Sprite;
  k: number;
}

interface Particle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size0: number;
  size1: number;
  alpha0: number;
}

export class SilverSurfer3DRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 950);
  readonly mobileTier: boolean;
  readonly initMs: number;
  isLoaded = true;

  private readonly viewDist: number;
  private readonly roadLen: number;
  private readonly fogFar: number;
  private readonly maxAniso: number;
  private readonly maxAniso4k: number;

  private composer?: EffectComposer;
  private bloomPass?: UnrealBloomPass;

  private w = 0;
  private h = 0;
  private last = performance.now();
  private disposed = false;
  private nightMode = true;
  private biome: SceneBiome = 'starbase';
  private quality: GraphicsQuality = 'high';
  private studioHold = false;
  private worldSeed = 0;

  private sky!: THREE.Mesh;
  private skyMat!: THREE.ShaderMaterial;
  private sun!: THREE.Group;
  private sunDiscMat!: THREE.MeshBasicMaterial;
  private sunHaloMat!: THREE.SpriteMaterial;
  private stars!: THREE.Points;
  private starsUltra: THREE.Points | null = null;
  private mountains!: THREE.Mesh;
  private mountainMat!: THREE.MeshStandardMaterial;
  private skyline = new THREE.Group();
  private skylineBuilt = false;
  private skylineDayTex: THREE.CanvasTexture | null = null;
  private skylineNightTex: THREE.CanvasTexture | null = null;
  private skylineMat!: THREE.MeshBasicMaterial;
  private palmsBuilt = false;
  private assetWarmupQueue: Array<() => void> = [];
  private clouds = new THREE.Group();
  private cloudSprites: THREE.Sprite[] = [];
  private cloudTex: THREE.CanvasTexture;

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private pmrem?: THREE.PMREMGenerator;
  private sunsetEnvRT?: THREE.WebGLRenderTarget;
  private nightEnvRT?: THREE.WebGLRenderTarget;

  private buildingVariants: WindowFacadeVariant[];
  private buildingWallMats: THREE.MeshStandardMaterial[][] = [];
  private buildingParapetMat!: THREE.MeshStandardMaterial;
  private buildingCrownMat!: THREE.MeshStandardMaterial;
  private buildingParapets!: THREE.InstancedMesh;
  private buildingCrowns!: THREE.InstancedMesh;

  private roadTex: THREE.CanvasTexture | null = null;
  private nightRoadTex: THREE.CanvasTexture | null = null;
  private roadRoughTex: THREE.CanvasTexture | null = null;
  private nightRoadRoughTex: THREE.CanvasTexture | null = null;
  private roadBumpTex: THREE.CanvasTexture | null = null;
  private roadTex4k: THREE.CanvasTexture | null = null;
  private nightRoadTex4k: THREE.CanvasTexture | null = null;
  private roadRoughTex4k: THREE.CanvasTexture | null = null;
  private nightRoadRoughTex4k: THREE.CanvasTexture | null = null;
  private roadBumpTex4k: THREE.CanvasTexture | null = null;
  private groundTex: THREE.CanvasTexture | null = null;
  private nightGroundTex: THREE.CanvasTexture | null = null;
  private starbaseDayGroundTex: THREE.CanvasTexture | null = null;
  private starbaseNightGroundTex: THREE.CanvasTexture | null = null;

  private roadMat!: THREE.MeshStandardMaterial;
  private groundMat!: THREE.MeshStandardMaterial;
  private groundLeft!: THREE.Mesh;
  private oceanMesh!: THREE.Mesh;
  private oceanMat!: THREE.ShaderMaterial;
  private starbaseTowers = new THREE.Group();
  private starbasePads: StarbasePadSlot[] = [];
  private activeStarbaseEvent: StarbasePadEvent | null = null;
  private starbaseAnimT = 0;
  private raptorGlowTex: THREE.CanvasTexture;
  private barrierMat!: THREE.MeshStandardMaterial;
  private postMat!: THREE.MeshStandardMaterial;
  private lampPoleMat!: THREE.MeshStandardMaterial;
  private lampBulbMat!: THREE.MeshBasicMaterial;
  private lampHaloMat!: THREE.SpriteMaterial;
  private lampsL!: THREE.InstancedMesh;
  private lampsR!: THREE.InstancedMesh;
  private bulbsL!: THREE.InstancedMesh;
  private bulbsR!: THREE.InstancedMesh;
  private lampHalosL: THREE.Sprite[] = [];
  private lampHalosR: THREE.Sprite[] = [];

  private sunsetHaloTex: THREE.CanvasTexture | null = null;
  private nightHaloTex: THREE.CanvasTexture | null = null;
  private boltTex: THREE.CanvasTexture;
  private disc2xTex: THREE.CanvasTexture;
  private chevronTex: THREE.CanvasTexture;
  private rampChevronTex: THREE.CanvasTexture;
  private smokeTex: THREE.CanvasTexture;
  private billboardTexs: THREE.CanvasTexture[] = [];
  private starbaseBillboardTexs: THREE.CanvasTexture[] = [];
  private billboardMatsCoast: THREE.MeshBasicMaterial[] = [];
  private billboardMatsStarbase: THREE.MeshBasicMaterial[] = [];

  private postsL!: THREE.InstancedMesh;
  private postsR!: THREE.InstancedMesh;
  private props: Array<{ obj: THREE.Object3D; side: -1 | 1; kind: 'palm' | 'bush' | 'rock'; k: number }> = [];
  private billboards: Array<{ obj: THREE.Group; face: THREE.Mesh; k: number }> = [];
  private roadShadowMesh!: THREE.InstancedMesh;
  private roadShadowKinds: Array<'palm' | 'building'> = [];
  private buildings: BuildingSlot[] = [];

  private playerCar!: PlayerCarRig;
  private wheelSpins: THREE.Object3D[] = [];
  private playerRollPivot = new THREE.Group();
  private hoverJets!: THREE.Group;
  private carShadow!: THREE.Mesh;
  private thrustGlow!: THREE.Sprite;
  private tailGlowTex: THREE.CanvasTexture;
  private tailGlowMat!: THREE.SpriteMaterial;
  private tailBarGlow!: THREE.Sprite;
  private headlightBeamTex: THREE.CanvasTexture;
  private headlightMat!: THREE.MeshBasicMaterial;
  private headlightBeam!: THREE.Mesh;
  private dropBeamMat!: THREE.MeshBasicMaterial;
  private altitudeDropBeam!: THREE.Mesh;
  private landingReticleMat!: THREE.MeshBasicMaterial;
  private landingReticle!: THREE.Mesh;

  private trafficTemplates: Partial<Record<string, THREE.Group>> = {};
  private trafficPool: Array<{ key: string; group: THREE.Group }> = [];
  private trafficShadows: THREE.Mesh[] = [];
  private warmupQueue: Array<[VehicleType, number]> = [
    ['sedan', 0], ['pickup', 0], ['van', 0], ['taxi', 0], ['box_truck', 0], ['car_carrier', 0], ['flying_car', 0], ['starship', 0],
  ];
  private boltTemplate!: THREE.Group;
  private boltMeshes: THREE.Group[] = [];
  private disc2xTemplate: THREE.Group | null = null;
  private discMeshes: THREE.Group[] = [];
  private discGlows: THREE.Sprite[] = [];
  private airCanisterTemplate: THREE.Group | null = null;
  private airCanisterMeshes: THREE.Group[] = [];
  private airCanisterGlows: THREE.Sprite[] = [];
  private orbitalRingTemplate: THREE.Group | null = null;
  private orbitalRingMeshes: THREE.Group[] = [];
  private trafficTailGlowMat!: THREE.SpriteMaterial;
  private trafficTailGlows: THREE.Sprite[] = [];
  private trafficHeadGlowMat!: THREE.MeshBasicMaterial;
  private trafficHeadGlows: THREE.Mesh[] = [];

  private powerupTemplates: Partial<Record<PowerupKind, THREE.Group>> = {};
  private powerupPool: Array<{ kind: PowerupKind; group: THREE.Group }> = [];
  private powerupGlows: THREE.Sprite[] = [];

  private signMats: THREE.MeshBasicMaterial[] = [];
  private starbaseSignMats: THREE.MeshBasicMaterial[] = [];
  private gantries: Array<{ group: THREE.Group; panelL: THREE.Mesh; panelR: THREE.Mesh }> = [];
  private dim!: THREE.Mesh;
  private shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private shadowMat: THREE.MeshBasicMaterial;
  private roadCastShadowMat = new THREE.MeshBasicMaterial({
    color: '#120e16',
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  private glowTex: THREE.CanvasTexture;
  private discGlowTex: THREE.CanvasTexture;
  private lampHaloTex: THREE.CanvasTexture;

  private smokeParticles: Particle[] = [];
  private glowParticles: Particle[] = [];
  private vaporCooldown = 0;
  private surfSparkCooldown = 0;
  private draftCooldown = 0;
  private magnetShimmerCooldown = 0;
  private prevLandCount = 0;
  private prevBreakCount = 0;
  private prevPowerupCount = 0;
  private prevAirRefillCount = 0;
  private prevNearMissCount = 0;
  private prevRingCount = 0;
  private prevRoofBounceCount = 0;
  private prevGantryVaultCount = 0;
  private prevState: 'running' | 'dead' = 'running';
  private prevRampId = -1;

  private cameraMode: CameraMode = 'chase';
  private camPos = new THREE.Vector3(0, 3.15, 7.35);
  private camLook = new THREE.Vector3(0, 1.05, -22);
  private flyBlend = 0;
  private jetBlend = 0;
  private camShake = 0;
  private launchRumble = 0;
  private launchRumbleTarget = 0;
  private nearMissFov = 0;
  private menuOrbitT = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpMatFlip = new THREE.Matrix4().makeRotationY(Math.PI);
  private readonly tmpWant = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();

  private speedLinesGroup = new THREE.Group();
  private speedLineMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  private speedStreaks: Array<{ mesh: THREE.Mesh; x: number; y: number; z: number; baseLen: number; speedMult: number }> = [];

  constructor(canvas: HTMLCanvasElement) {
    const t0 = performance.now();
    this.mobileTier = detectMobileTier();
    setCarBuilderQuality(this.mobileTier);

    const compact = this.mobileTier;
    this.viewDist = compact ? 200 : 300;
    this.roadLen = this.viewDist + (compact ? 110 : 160);
    this.fogFar = compact ? 265 : 395;

    // Eagerly construct Starbase-at-Night assets; Coast/Sunset/pickup assets load lazily or during menu warmup.
    this.cloudTex = makeCloudTexture(compact);
    this.buildingVariants = makeBuildingWindowVariants(compact);
    this.nightRoadTex = makeNightRoadTexture(compact);
    this.nightRoadRoughTex = makeRoadRoughnessTexture(true, compact);
    this.nightRoadTex.repeat.set(1, this.roadLen / ROAD_PERIOD);
    this.nightRoadRoughTex.repeat.set(1, this.roadLen / ROAD_PERIOD);
    this.starbaseNightGroundTex = makeStarbaseGroundTexture(true, compact);
    this.starbaseNightGroundTex.repeat.set(22, this.roadLen / 10);
    this.nightHaloTex = makeGlowTexture('rgba(220,238,255,0.85)', 'rgba(130,175,255,0)');
    this.boltTex = makeBoltDiscTexture();
    this.disc2xTex = make2xDiscTexture();
    this.chevronTex = makeChevronTexture();
    this.rampChevronTex = makeRampChevronTexture(compact);
    this.smokeTex = makeSmokeTexture();
    this.raptorGlowTex = makeRaptorGlowTexture();
    this.starbaseBillboardTexs = [0, 1, 2, 3].map((v) => makeStarbaseBillboardTexture(v, compact));
    this.glowTex = makeGlowTexture('rgba(165,235,255,1)', 'rgba(70,190,255,0)');
    this.discGlowTex = makeGlowTexture('rgba(200,120,255,0.85)', 'rgba(160,60,255,0)');
    this.lampHaloTex = makeGlowTexture('rgba(255,216,145,0.65)', 'rgba(255,175,90,0)');
    this.tailGlowTex = makeTailGlowTexture();
    this.headlightBeamTex = makeHeadlightBeamTexture();

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxAniso = compact ? Math.min(2, this.renderer.capabilities?.getMaxAnisotropy?.() || 2) : Math.min(8, this.renderer.capabilities?.getMaxAnisotropy?.() || 4);
    this.maxAniso4k = Math.min(16, this.renderer.capabilities?.getMaxAnisotropy?.() || 8);
    this.nightRoadTex.anisotropy = this.maxAniso;
    this.nightRoadRoughTex.anisotropy = this.maxAniso;
    this.starbaseNightGroundTex.anisotropy = this.maxAniso;
    this.buildingVariants.forEach((v) => {
      v.map.anisotropy = this.maxAniso;
      v.emissive.anisotropy = this.maxAniso;
      v.roughness.anisotropy = this.maxAniso;
      v.metalness.anisotropy = this.maxAniso;
    });

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = !compact;
    if (!compact) this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(ORBITAL_HAZE);
    this.scene.fog = new THREE.Fog(ORBITAL_HAZE, compact ? 80 : 100, this.fogFar);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false });
    this.camera.add(this.makeDim());
    this.scene.add(this.camera);

    this.buildSky();
    this.buildLights();
    this.buildRoad();
    this.buildOcean();
    this.buildBuildings();
    this.buildSigns();
    this.buildPlayer();
    this.buildTemplates();
    this.buildProps();
    this.buildStarbasePads();
    this.buildParticles();
    this.buildSpeedLines();
    if (!compact) this.initComposer();
    this.applySceneTheme();
    this.initMs = Math.round(performance.now() - t0);
  }

  /** Renderer telemetry for performance checks. */
  getPerfStats(): {
    calls: number;
    triangles: number;
    mobileTier: boolean;
    initMs: number;
    pixelRatio: number;
    biome: SceneBiome;
    quality: GraphicsQuality;
  } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      mobileTier: this.mobileTier,
      initMs: this.initMs,
      pixelRatio: Number((this.renderer.getPixelRatio?.() ?? 1).toFixed(2)),
      biome: this.biome,
      quality: this.quality,
    };
  }

  getBiome(): SceneBiome {
    return this.biome;
  }

  setBiome(biome: SceneBiome): void {
    if (this.biome === biome) return;
    this.biome = biome;
    for (const b of this.buildings) b.slot = -999;
    this.applySceneTheme();
  }

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  getActiveStarbaseEvent(): StarbasePadEvent | null {
    return this.biome === 'starbase' ? this.activeStarbaseEvent : null;
  }

  getLaunchRumble(): number {
    return this.launchRumble;
  }

  getGraphicsQuality(): GraphicsQuality {
    return this.quality;
  }

  private computeDpr(q: GraphicsQuality): number {
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (q === 'eco') return Math.min(rawDpr, 1.25);
    if (q === 'high') return Math.min(rawDpr, 2);
    const w = Math.max(1, this.w || 1280);
    const h = Math.max(1, this.h || 720);
    const capW = 3840 / w;
    const capH = 2160 / h;
    const target = Math.max(rawDpr, 2.0);
    return Number(Math.max(1, Math.min(target, 3.0, capW, capH)).toFixed(2));
  }

  setGraphicsQuality(q: GraphicsQuality): void {
    if (this.quality === q) return;
    this.quality = q;
    const ultra = q === '4k';
    const dpr = this.computeDpr(q);
    this.renderer.setPixelRatio(dpr);
    if (this.w > 0 && this.h > 0) this.renderer.setSize(this.w, this.h, false);
    if (ultra && !this.composer) {
      this.initComposer();
    }
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      if (this.w > 0 && this.h > 0) this.composer.setSize(this.w, this.h);
    }
    if (this.bloomPass) {
      this.bloomPass.strength = ultra ? 0.28 : 0.22;
      this.bloomPass.radius = ultra ? 0.42 : 0.35;
      this.bloomPass.threshold = ultra ? 1.05 : 1.15;
    }
    const useShadows = ultra || !this.mobileTier;
    this.renderer.shadowMap.enabled = useShadows;
    if (useShadows) this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.keyLight.castShadow = useShadows;
    if (useShadows) {
      const wantShadowSize = ultra ? 2048 : 1024;
      if (this.keyLight.shadow.mapSize.x !== wantShadowSize) {
        this.keyLight.shadow.mapSize.set(wantShadowSize, wantShadowSize);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    this.renderer.toneMappingExposure = ultra ? 1.1 : 1.05;
    this.playerCar.bodyMat.envMapIntensity = ultra ? 1.65 : 1.15;
    if (this.oceanMat?.uniforms?.uUltra) {
      this.oceanMat.uniforms.uUltra.value = ultra ? 1.0 : 0.0;
    }
    this.applySceneTheme();
  }

  // ---------------------------------------------------------------- build

  private initComposer(): void {
    try {
      const supportsMsaa = Boolean(this.renderer.capabilities?.isWebGL2);
      let rt: THREE.WebGLRenderTarget;
      try {
        rt = new THREE.WebGLRenderTarget(640, 480, {
          type: THREE.HalfFloatType,
          samples: supportsMsaa ? 4 : 0,
        });
      } catch {
        rt = new THREE.WebGLRenderTarget(640, 480, { type: THREE.HalfFloatType });
      }
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(this.computeDpr(this.quality));
      composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 480), 0.22, 0.35, 1.15);
      composer.addPass(this.bloomPass);
      composer.addPass(new OutputPass());
      this.composer = composer;
    } catch {
      this.composer = undefined;
      this.bloomPass = undefined;
    }
  }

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
    // Atmospheric Rayleigh + Mie scattering dome.
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        sunDir: { value: SUN_DIR },
        cLow: { value: new THREE.Color('#ee916c') },
        cHorizon: { value: new THREE.Color('#f7ad86') },
        cMid: { value: new THREE.Color('#ebb8b0') },
        cTop: { value: new THREE.Color('#7f8ec4') },
        cSun: { value: new THREE.Color('#ffe0a8') },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 sunDir, cLow, cHorizon, cMid, cTop, cSun;
        varying vec3 vDir;
        void main(){
          vec3 dir = normalize(vDir);
          float h = dir.y;
          vec3 col = h < 0.0
            ? mix(cHorizon, cLow, clamp(-h * 5.0, 0.0, 1.0))
            : h < 0.16
              ? mix(cHorizon, cMid, smoothstep(0.0, 0.16, h))
              : mix(cMid, cTop, pow(clamp((h - 0.16) / 0.65, 0.0, 1.0), 0.78));
          float mu = max(dot(dir, sunDir), 0.0);
          float mie = pow(mu, 8.0) * 0.34 + pow(mu, 64.0) * 0.55;
          float horizonGlow = exp(-max(h, 0.0) * 14.0) * (0.28 + 0.45 * pow(mu, 3.0));
          col += cSun * (mie + horizonGlow * 0.5);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(850, 32, 16), this.skyMat);
    this.sky.renderOrder = -12;
    this.scene.add(this.sky);

    // Night stars dome (visible only in Night Mode).
    const starCount = this.mobileTier ? 110 : 280;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = hash(i, 41) * Math.PI * 2;
      const elev = 0.14 + hash(i, 42) * 0.74;
      const r = 780;
      starPos[i * 3] = Math.cos(theta) * Math.cos(elev) * r;
      starPos[i * 3 + 1] = Math.sin(elev) * r;
      starPos[i * 3 + 2] = Math.sin(theta) * Math.cos(elev) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#e6f0ff', size: 3.4, sizeAttenuation: true, fog: false, depthWrite: false }),
    );
    this.stars.visible = false;
    this.stars.renderOrder = -11;
    this.scene.add(this.stars);

    // Low pale sun disc dead ahead + soft halo (swaps to cool moon in Night Mode).
    this.sun = new THREE.Group();
    this.sunDiscMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(2.2, 1.85, 1.35, THREE.LinearSRGBColorSpace),
      fog: false,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(26, 48), this.sunDiscMat);
    this.sunHaloMat = new THREE.SpriteMaterial({
      map: this.nightHaloTex ?? undefined,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true,
    });
    const halo = new THREE.Sprite(this.sunHaloMat);
    halo.scale.set(165, 165, 1);
    disc.renderOrder = halo.renderOrder = -10;
    this.sun.add(halo, disc);
    this.scene.add(this.sun);

    // Soft wispy cloud sprites (replaces faceted icosahedron blocks).
    const cloudCount = this.mobileTier ? 6 : 12;
    for (let i = 0; i < cloudCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.cloudTex,
        color: i % 2 === 0 ? '#ffd8c4' : '#f7b4a4',
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      const ang = (hash(i, 4) - 0.5) * 2.5;
      const distR = 460 + hash(i, 6) * 140;
      sp.position.set(Math.sin(ang) * distR, 42 + hash(i, 5) * 95, -Math.cos(ang) * distR);
      const wScale = 75 + hash(i, 1) * 65;
      sp.scale.set(wScale, wScale * (0.34 + hash(i, 2) * 0.14), 1);
      sp.renderOrder = -9;
      this.cloudSprites.push(sp);
      this.clouds.add(sp);
    }
    this.scene.add(this.clouds);

    // Distant coastal mountain range wrapping behind the skyline.
    const segs = 128;
    const mPos: number[] = [];
    const mIdx: number[] = [];
    const r = 325;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const ang = (u - 0.5) * Math.PI * 1.45;
      // Dip slightly right behind dead-ahead sun (-Z, ang ~ 0) so the sun & skyline silhouette clearly.
      const centerNotch = 1 - 0.55 * Math.exp(-(ang * ang) / 0.06);
      const ridge =
        (16 +
          Math.abs(Math.sin(ang * 5.3 + 0.7)) * 22 +
          Math.abs(Math.sin(ang * 13.7 + 2.1)) * 11 +
          Math.abs(Math.cos(ang * 23.1)) * 5) *
        centerNotch;
      const x = Math.sin(ang) * r;
      const z = -Math.cos(ang) * r;
      mPos.push(x, -4, z, x, ridge, z);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      mIdx.push(a, c, b, b, c, d);
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    mGeo.setIndex(mIdx);
    mGeo.computeVertexNormals();
    this.mountainMat = new THREE.MeshStandardMaterial({
      color: '#b77474',
      roughness: 0.96,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    this.mountains = new THREE.Mesh(mGeo, this.mountainMat);
    this.mountains.renderOrder = -8;
    this.scene.add(this.mountains);

    this.skyline.visible = false;
    this.scene.add(this.skyline);

    // Horizon launch & orbital catch towers for Starbase biome (hidden in Coast biome).
    this.buildStarbaseTowers();
  }

  private ensureCoastSkyline(): void {
    if (this.skylineBuilt) return;
    this.skylineBuilt = true;
    const towerGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    if (!this.skylineNightTex) this.skylineNightTex = makeSkylineTowerTexture(true);
    this.skylineMat = new THREE.MeshBasicMaterial({ map: this.skylineNightTex, fog: true });
    const proto = new THREE.Group();
    const skylineCount = this.mobileTier ? 28 : 64;
    for (let i = 0; i < skylineCount; i++) {
      const d = 225 + hash(i, 7) * 65;
      const ang = (hash(i, 8) - 0.5) * 2.25;
      const h = 24 + Math.pow(hash(i, 9), 1.75) * 78;
      const w = 11 + hash(i, 10) * 14;
      const m = new THREE.Mesh(towerGeo, this.skylineMat);
      m.scale.set(w, h, 10 + hash(i, 11) * 6);
      m.position.set(Math.sin(ang) * d, -2, -Math.cos(ang) * d);
      m.rotation.y = -ang;
      m.renderOrder = -7;
      proto.add(m);
      if (i % 3 === 0) {
        const spire = new THREE.Mesh(towerGeo, this.skylineMat);
        spire.scale.set(w * 0.52, h * 0.18, 6);
        spire.position.set(m.position.x, h - 2, m.position.z);
        spire.rotation.y = -ang;
        spire.renderOrder = -7;
        proto.add(spire);
      }
    }
    const merged = mergeStaticGroup(proto);
    merged.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.renderOrder = -7;
    });
    this.skyline.add(merged);
  }

  private buildStarbaseTowers(): void {
    // Distant Starbase horizon silhouette: repeating skeletal Mechazilla spires + Starfactory/MegaBay hall (Photo 1).
    const proto = new THREE.Group();
    const horizonTower = buildMechazillaTowerMesh(true);
    const placements: Array<[number, number, number, number]> = [
      [-64, -245, 1.32, 0.2],
      [78, -275, 1.18, Math.PI],
      [-92, -315, 1.4, 0.1],
    ];
    for (const [tx, tz, sc, ry] of placements) {
      const tInst = horizonTower.clone();
      tInst.position.set(tx, -1.5, tz);
      tInst.scale.setScalar(sc);
      tInst.rotation.y = ry;
      proto.add(tInst);
    }
    const factoryMat = new THREE.MeshStandardMaterial({ color: '#1b202b', roughness: 0.75, metalness: 0.35 });
    const megaBay = new THREE.Mesh(new THREE.BoxGeometry(58, 22, 18), factoryMat);
    megaBay.position.set(-48, 9, -280);
    const highBay = new THREE.Mesh(new THREE.BoxGeometry(22, 40, 18), factoryMat);
    highBay.position.set(-86, 18, -286);
    proto.add(megaBay, highBay);

    const merged = mergeStaticGroup(proto);
    merged.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) c.renderOrder = -6;
    });
    this.starbaseTowers.add(merged);

    for (const [tx, tz, sc] of placements) {
      const beacon = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: '#ff4b36',
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        }),
      );
      beacon.position.set(tx, 60 * sc - 1.5, tz);
      beacon.scale.set(14, 14, 1);
      beacon.renderOrder = -5;
      this.starbaseTowers.add(beacon);
    }
    this.starbaseTowers.visible = true;
    this.scene.add(this.starbaseTowers);
  }

  private bakeEnvRT(topCol: string, midCol: string, warmSun: string, sunHotspot: THREE.ColorRepresentation): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(topCol, midCol, 2.0);
    const rim = new THREE.DirectionalLight(warmSun, 3.0);
    rim.position.set(8, 10, -22);
    const topPanel = new THREE.Mesh(
      new THREE.SphereGeometry(20, 14, 10),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { cTop: { value: new THREE.Color(topCol) }, cHorizon: { value: new THREE.Color(warmSun) }, cLow: { value: new THREE.Color(midCol) } },
        vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 cTop, cHorizon, cLow; varying vec3 vP; void main(){ float y = vP.y; vec3 col = y > 0.04 ? mix(cHorizon, cTop, clamp(y*1.35,0.0,1.0)) : mix(cHorizon, cLow, clamp(-y*4.0,0.0,1.0)); gl_FragColor = vec4(col, 1.0); }`,
      }),
    );
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 10, 8),
      new THREE.MeshBasicMaterial({ color: sunHotspot }),
    );
    sunOrb.position.set(0, 3.2, -16);
    const sideFill = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 4),
      new THREE.MeshBasicMaterial({ color: topCol, side: THREE.DoubleSide }),
    );
    sideFill.position.set(-14, 6, 0);
    sideFill.lookAt(0, 0, 0);
    const sideFillR = sideFill.clone();
    sideFillR.position.set(14, 6, 0);
    sideFillR.lookAt(0, 0, 0);
    envScene.add(hemi, rim, topPanel, sunOrb, sideFill, sideFillR);
    const rt = this.pmrem!.fromScene(envScene, 0.03);
    envScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
    return rt;
  }

  private buildLights(): void {
    this.hemiLight = new THREE.HemisphereLight('#ffe6d0', '#6d505a', 1.45);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#ffd1a3', 2.05);
    this.keyLight.position.set(-28, 36, 18);
    this.keyLight.castShadow = !this.mobileTier;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 165;
    this.keyLight.shadow.camera.left = -28;
    this.keyLight.shadow.camera.right = 28;
    this.keyLight.shadow.camera.top = 24;
    this.keyLight.shadow.camera.bottom = -85;
    this.keyLight.shadow.bias = -0.0008;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Subtle cool sky fill from opposite quarter so shadow sides of sheet metal keep sculpted curvature.
    this.fillLight = new THREE.DirectionalLight('#9ec2f2', 0.55);
    this.fillLight.position.set(24, 18, 28);
    this.scene.add(this.fillLight);

    // Bake Night PMREM eagerly for Starbase-at-Night startup; Sunset PMREM is baked lazily on toggle.
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.nightEnvRT = this.bakeEnvRT('#203875', '#0b1020', '#7ca6ff', '#e4efff');
      this.scene.environment = this.nightEnvRT.texture;
    } catch {
      // Fallback safely in headless/minimal WebGL stubs if PMREM is unavailable.
    }
  }

  private buildRoad(): void {
    const roadLen = this.roadLen;

    this.roadMat = new THREE.MeshStandardMaterial({
      map: this.nightRoadTex ?? undefined,
      roughnessMap: this.nightRoadRoughTex ?? undefined,
      bumpScale: 0.024,
      roughness: 0.66,
      metalness: 0.04,
      envMapIntensity: 0.55,
    });
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_TEX_WIDTH_M, roadLen).rotateX(-Math.PI / 2).translate(0, 0, -roadLen / 2 + 30),
      this.roadMat,
    );
    road.name = 'road';
    road.receiveShadow = true;
    this.scene.add(road);

    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.starbaseNightGroundTex ?? undefined,
      roughness: 0.95,
      metalness: 0,
    });
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, roadLen).rotateX(-Math.PI / 2).translate(185, -0.04, -roadLen / 2 + 30),
      this.groundMat,
    );
    ground.name = 'ground';
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.groundLeft = new THREE.Mesh(
      new THREE.PlaneGeometry(420, roadLen).rotateX(-Math.PI / 2).translate(-(BARRIER_X + 216), -0.04, -roadLen / 2 + 30),
      this.groundMat,
    );
    this.groundLeft.name = 'ground_left';
    this.groundLeft.receiveShadow = true;
    this.groundLeft.visible = true;
    this.scene.add(this.groundLeft);

    // Sculpted sloped concrete Jersey barriers along both edges.
    this.barrierMat = new THREE.MeshStandardMaterial({ color: '#c8ac8a', roughness: 0.88, metalness: 0.02 });
    const jb = new THREE.Shape();
    jb.moveTo(-0.28, 0);
    jb.lineTo(0.28, 0);
    jb.lineTo(0.28, 0.14);
    jb.lineTo(0.14, 0.34);
    jb.lineTo(0.1, 0.86);
    jb.lineTo(-0.1, 0.86);
    jb.lineTo(-0.14, 0.34);
    jb.lineTo(-0.28, 0.14);
    jb.closePath();
    const barrierGeo = new THREE.ExtrudeGeometry(jb, { depth: roadLen, bevelEnabled: false });
    barrierGeo.translate(0, 0, -roadLen + 30);
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(barrierGeo, this.barrierMat);
      wall.position.x = side * BARRIER_X;
      wall.castShadow = !this.mobileTier;
      wall.receiveShadow = !this.mobileTier;
      this.scene.add(wall);
    }

    // Sleek low reflector bollards on the Jersey barrier top every 8 m.
    const postGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.42, this.mobileTier ? 6 : 8).translate(0, 1.06, 0);
    this.postMat = new THREE.MeshStandardMaterial({ color: '#b59472', roughness: 0.72, metalness: 0.15 });
    const nPosts = Math.ceil(roadLen / 8);
    this.postsL = new THREE.InstancedMesh(postGeo, this.postMat, nPosts);
    this.postsR = new THREE.InstancedMesh(postGeo, this.postMat, nPosts);
    this.scene.add(this.postsL, this.postsR);

    // Cobra-head highway streetlamps every 36 m on both shoulders.
    const poleShape = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 6.4, 0),
      new THREE.Vector3(-0.35, 7.6, 0),
      new THREE.Vector3(-1.8, 7.9, 0),
    ]);
    const poleGeo = new THREE.TubeGeometry(poleShape, this.mobileTier ? 8 : 14, 0.085, this.mobileTier ? 5 : 8, false);
    this.lampPoleMat = new THREE.MeshStandardMaterial({ color: '#3b3e47', metalness: 0.75, roughness: 0.35 });
    const bulbGeo = new THREE.BoxGeometry(0.55, 0.08, 0.24).translate(-1.8, 7.83, 0);
    this.lampBulbMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(2.6, 1.9, 1.1, THREE.LinearSRGBColorSpace),
    });
    const nLamps = Math.ceil(roadLen / 36);
    this.lampsL = new THREE.InstancedMesh(poleGeo, this.lampPoleMat, nLamps);
    this.lampsR = new THREE.InstancedMesh(poleGeo, this.lampPoleMat, nLamps);
    this.bulbsL = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, nLamps);
    this.bulbsR = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, nLamps);
    this.scene.add(this.lampsL, this.lampsR, this.bulbsL, this.bulbsR);

    this.lampHaloMat = new THREE.SpriteMaterial({
      map: this.lampHaloTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (let i = 0; i < nLamps; i++) {
      const makeHalo = () => {
        const s = new THREE.Sprite(this.lampHaloMat);
        s.scale.set(4.5, 4.5, 1);
        s.visible = !this.mobileTier;
        this.scene.add(s);
        return s;
      };
      this.lampHalosL.push(makeHalo());
      this.lampHalosR.push(makeHalo());
    }
  }

  private buildOcean(): void {
    const roadLen = this.roadLen;
    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDist: { value: 0 },
        uLaunchGlow: { value: 0 },
        uUltra: { value: 0 },
        uSunDir: { value: MOON_DIR.clone() },
        uDeepColor: { value: new THREE.Color('#071228') },
        uShallowColor: { value: new THREE.Color('#102b4d') },
        uSunColor: { value: new THREE.Color('#bcd8ff') },
        uFogColor: { value: new THREE.Color('#090d1b') },
        uFogNear: { value: this.mobileTier ? 80 : 100 },
        uFogFar: { value: this.fogFar },
        uRoadLen: { value: roadLen },
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vDist;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vDist = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }`,
      fragmentShader: `
        uniform float uTime, uDist, uLaunchGlow, uUltra, uFogNear, uFogFar, uRoadLen;
        uniform vec3 uSunDir, uDeepColor, uShallowColor, uSunColor, uFogColor;
        varying vec2 vUv;
        varying float vDist;
        void main() {
          float wz = (1.0 - vUv.y) * uRoadLen + uDist;
          float wx = (1.0 - vUv.x) * 420.0;
          float w1 = sin(wx * 0.19 + wz * 0.13 + uTime * 2.1);
          float w2 = cos(wx * 0.08 - wz * 0.24 + w1 * 0.35 + uTime * 1.45);
          float w3 = sin(wx * 0.13 + wz * 0.29 - uTime * 1.85) * 0.35;
          float w4 = uUltra > 0.5 ? sin(wx * 0.42 + wz * 0.51 - uTime * 3.05) * 0.22 : 0.0;
          float wave = w1 * 0.46 + w2 * 0.38 + w3 + w4;
          float shore = 1.0 - smoothstep(0.0, 26.0, wx);
          vec3 water = mix(uDeepColor, uShallowColor, clamp(shore * 0.85 + (0.5 + 0.5 * wave) * 0.24, 0.0, 1.0));
          float crestPow = uUltra > 0.5 ? 9.5 : 7.0;
          float crest = pow(max(0.0, 0.5 + 0.5 * wave), crestPow);
          float glintBand = exp(-pow((wx - 78.0) / 95.0, 2.0));
          water += uSunColor * crest * glintBand * ((uUltra > 0.5 ? 0.36 : 0.28) + 0.42 * max(-uSunDir.z, 0.2));
          float rocketBand = exp(-pow(wx / 65.0, 2.0));
          water += vec3(0.92, 0.58, 0.86) * uLaunchGlow * rocketBand * (0.14 + 0.22 * crest);
          float foamLine = sin(wz * 0.35 + uTime * 2.8) * 0.5 + 0.5;
          float foam = smoothstep(5.5, 0.2, wx) * (0.35 + 0.5 * foamLine);
          water = mix(water, vec3(0.92, 0.95, 0.98), foam * 0.52);
          float fogFactor = smoothstep(uFogNear, uFogFar, vDist);
          vec3 col = mix(water, uFogColor, fogFactor);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.oceanMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(420, roadLen).rotateX(-Math.PI / 2).translate(-(BARRIER_X + 216), -0.015, -roadLen / 2 + 30),
      this.oceanMat,
    );
    this.oceanMesh.name = 'pacific_ocean';
    this.scene.add(this.oceanMesh);
  }

  private ensureStarsUltra(): void {
    if (this.starsUltra) return;
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = hash(i, 73) * Math.PI * 2;
      const elev = 0.1 + hash(i, 74) * 0.78;
      const r = 775;
      starPos[i * 3] = Math.cos(theta) * Math.cos(elev) * r;
      starPos[i * 3 + 1] = Math.sin(elev) * r;
      starPos[i * 3 + 2] = Math.sin(theta) * Math.cos(elev) * r;
      const tint = hash(i, 75);
      starCol[i * 3] = tint < 0.35 ? 0.8 : tint > 0.78 ? 1.0 : 0.94;
      starCol[i * 3 + 1] = tint < 0.35 ? 0.9 : tint > 0.78 ? 0.93 : 0.96;
      starCol[i * 3 + 2] = tint > 0.78 ? 0.82 : 1.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    this.starsUltra = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        vertexColors: true,
        size: 2.5,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.9,
        fog: false,
        depthWrite: false,
      }),
    );
    this.starsUltra.renderOrder = -11;
    this.starsUltra.visible = false;
    this.scene.add(this.starsUltra);
  }

  private applyBillboardMaterials(): void {
    const starbase = this.biome === 'starbase';
    const pool = starbase ? this.billboardMatsStarbase : this.billboardMatsCoast;
    if (pool.length === 0) return;
    const offset = (this.worldSeed >> 2) & 3;
    for (const bb of this.billboards) {
      bb.face.material = pool[(bb.k + offset) % pool.length];
    }
  }

  private ensureThemeAssets(night: boolean, starbase: boolean, ultra = false): void {
    const compact = this.mobileTier;
    const roadLen = this.roadLen;
    if (night) {
      if (!this.nightRoadTex) {
        this.nightRoadTex = makeNightRoadTexture(compact);
        this.nightRoadTex.anisotropy = this.maxAniso;
        this.nightRoadTex.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      if (!this.nightRoadRoughTex) {
        this.nightRoadRoughTex = makeRoadRoughnessTexture(true, compact);
        this.nightRoadRoughTex.anisotropy = this.maxAniso;
        this.nightRoadRoughTex.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      if (ultra) {
        if (!this.nightRoadTex4k) {
          this.nightRoadTex4k = makeNightRoadTexture(false, true);
          this.nightRoadTex4k.anisotropy = this.maxAniso4k;
          this.nightRoadTex4k.repeat.set(1, roadLen / ROAD_PERIOD);
        }
        if (!this.nightRoadRoughTex4k) {
          this.nightRoadRoughTex4k = makeRoadRoughnessTexture(true, false, true);
          this.nightRoadRoughTex4k.anisotropy = this.maxAniso4k;
          this.nightRoadRoughTex4k.repeat.set(1, roadLen / ROAD_PERIOD);
        }
      }
      if (!this.nightHaloTex) {
        this.nightHaloTex = makeGlowTexture('rgba(220,238,255,0.85)', 'rgba(130,175,255,0)');
      }
      if (!this.nightEnvRT && this.pmrem) {
        try {
          this.nightEnvRT = this.bakeEnvRT('#203875', '#0b1020', '#7ca6ff', '#e4efff');
        } catch {
          // safe fallback
        }
      }
      if (!starbase && !this.nightGroundTex) {
        this.nightGroundTex = makeNightGroundTexture(compact);
        this.nightGroundTex.anisotropy = this.maxAniso;
        this.nightGroundTex.repeat.set(22, roadLen / 10);
      }
      if (starbase && !this.starbaseNightGroundTex) {
        this.starbaseNightGroundTex = makeStarbaseGroundTexture(true, compact);
        this.starbaseNightGroundTex.anisotropy = this.maxAniso;
        this.starbaseNightGroundTex.repeat.set(22, roadLen / 10);
      }
    } else {
      if (!this.roadTex) {
        this.roadTex = makeRoadTexture(compact);
        this.roadTex.anisotropy = this.maxAniso;
        this.roadTex.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      if (!this.roadRoughTex) {
        this.roadRoughTex = makeRoadRoughnessTexture(false, compact);
        this.roadRoughTex.anisotropy = this.maxAniso;
        this.roadRoughTex.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      if (!compact && !this.roadBumpTex) {
        this.roadBumpTex = makeRoadBumpTexture(false);
        this.roadBumpTex.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      if (ultra) {
        if (!this.roadTex4k) {
          this.roadTex4k = makeRoadTexture(false, true);
          this.roadTex4k.anisotropy = this.maxAniso4k;
          this.roadTex4k.repeat.set(1, roadLen / ROAD_PERIOD);
        }
        if (!this.roadRoughTex4k) {
          this.roadRoughTex4k = makeRoadRoughnessTexture(false, false, true);
          this.roadRoughTex4k.anisotropy = this.maxAniso4k;
          this.roadRoughTex4k.repeat.set(1, roadLen / ROAD_PERIOD);
        }
      }
      if (!this.sunsetHaloTex) {
        this.sunsetHaloTex = makeGlowTexture('rgba(255,236,190,0.9)', 'rgba(255,190,140,0)');
      }
      if (!this.sunsetEnvRT && this.pmrem) {
        try {
          this.sunsetEnvRT = this.bakeEnvRT('#9bb2e6', '#2b222a', '#ffb87e', '#fff5dc');
        } catch {
          // safe fallback
        }
      }
      if (!starbase && !this.groundTex) {
        this.groundTex = makeGroundTexture(compact);
        this.groundTex.anisotropy = this.maxAniso;
        this.groundTex.repeat.set(22, roadLen / 10);
      }
      if (!starbase && !this.skylineDayTex) {
        this.skylineDayTex = makeSkylineTowerTexture(false);
      }
      if (starbase && !this.starbaseDayGroundTex) {
        this.starbaseDayGroundTex = makeStarbaseGroundTexture(false, compact);
        this.starbaseDayGroundTex.anisotropy = this.maxAniso;
        this.starbaseDayGroundTex.repeat.set(22, roadLen / 10);
      }
    }
    if (ultra) {
      if (!this.roadBumpTex4k) {
        this.roadBumpTex4k = makeRoadBumpTexture(false, true);
        this.roadBumpTex4k.anisotropy = this.maxAniso4k;
        this.roadBumpTex4k.repeat.set(1, roadLen / ROAD_PERIOD);
      }
      this.ensureStarsUltra();
    }
    if (!starbase) {
      this.ensureCoastSkyline();
      this.ensureCoastPalms();
      if (night && !this.skylineNightTex) {
        this.skylineNightTex = makeSkylineTowerTexture(true);
      }
    }
    if (!starbase && this.billboardMatsCoast.length === 0) {
      this.billboardTexs = [0, 1, 2, 3].map((v) => makeBillboardTexture(v, compact));
      this.billboardMatsCoast = this.billboardTexs.map((t) => new THREE.MeshBasicMaterial({ map: t }));
    }
    if (!starbase && this.signMats.length === 0) {
      for (let i = 0; i < SIGN_TEXTS.length; i++) {
        this.signMats.push(new THREE.MeshBasicMaterial({ map: makeSignTexture(i, compact) }));
      }
    }
  }

  getNightMode(): boolean {
    return this.nightMode;
  }

  setPlayerPaint(hex: string, metalness = 0.2): void {
    this.playerCar.bodyMat.color.set(hex);
    this.playerCar.bodyMat.metalness = metalness;
  }

  setNightMode(night: boolean): void {
    if (this.nightMode === night) return;
    this.nightMode = night;
    this.applySceneTheme();
  }

  private applySceneTheme(): void {
    const night = this.nightMode;
    const starbase = this.biome === 'starbase';
    const ultra = this.quality === '4k';
    this.ensureThemeAssets(night, starbase, ultra);

    const hazeCol = starbase ? (night ? ORBITAL_HAZE : STARBASE_HAZE) : night ? NIGHT_HAZE : HAZE;
    const activeFogFar = ultra ? Math.round(this.fogFar * 1.25) : this.fogFar;
    this.renderer.setClearColor(hazeCol);
    this.scene.fog = new THREE.Fog(hazeCol, this.mobileTier ? 80 : 100, activeFogFar);

    const activeNightRoad = ultra ? (this.nightRoadTex4k ?? this.nightRoadTex) : this.nightRoadTex;
    const activeDayRoad = ultra ? (this.roadTex4k ?? this.roadTex) : this.roadTex;
    const activeNightRough = ultra ? (this.nightRoadRoughTex4k ?? this.nightRoadRoughTex) : this.nightRoadRoughTex;
    const activeDayRough = ultra ? (this.roadRoughTex4k ?? this.roadRoughTex) : this.roadRoughTex;
    const activeBump = ultra ? (this.roadBumpTex4k ?? this.roadBumpTex) : this.roadBumpTex;

    const u = this.skyMat.uniforms;
    if (starbase && night) {
      u.cLow.value.set('#0e1326');
      u.cHorizon.value.set('#1b2a54');
      u.cMid.value.set('#0d1632');
      u.cTop.value.set('#040712');
      u.cSun.value.set('#7aa0f5');
      this.sunDiscMat.color.setRGB(1.4, 1.6, 1.95, THREE.LinearSRGBColorSpace);
      if (this.nightHaloTex) this.sunHaloMat.map = this.nightHaloTex;
      this.stars.visible = true;
      this.cloudSprites.forEach((sp, idx) => {
        sp.material.color.set(idx % 2 === 0 ? '#182242' : '#1f2b52');
        sp.material.opacity = 0.3;
      });
      this.mountainMat.color.set('#141826');
      this.hemiLight.color.set('#96b2f2');
      this.hemiLight.groundColor.set('#1c1828');
      this.hemiLight.intensity = 1.24;
      this.keyLight.color.set('#b8d0ff');
      this.keyLight.intensity = 1.42;
      this.fillLight.color.set('#687cd0');
      this.fillLight.intensity = 0.56;
      this.roadMat.roughness = ultra ? 0.52 : 0.64;
      this.roadMat.metalness = ultra ? 0.08 : 0.04;
      this.roadMat.envMapIntensity = ultra ? 0.85 : 0.55;
      this.roadMat.bumpScale = ultra ? 0.028 : 0.024;
      this.roadMat.bumpMap = ultra ? (activeBump ?? null) : null;
      if (activeNightRoad) this.roadMat.map = activeNightRoad;
      this.roadMat.roughnessMap = activeNightRough ?? null;
      if (this.starbaseNightGroundTex) this.groundMat.map = this.starbaseNightGroundTex;
      this.barrierMat.color.set('#3c3a4f');
      this.postMat.color.set('#555370');
      this.lampBulbMat.color.setRGB(3.8, 2.5, 1.4, THREE.LinearSRGBColorSpace);
      this.lampHaloMat.opacity = 0.64;
      this.lampHalosL.forEach((s) => { s.visible = true; });
      this.lampHalosR.forEach((s) => { s.visible = true; });
      this.roadCastShadowMat.opacity = 0.4;
      if (this.nightEnvRT) this.scene.environment = this.nightEnvRT.texture;
      if (this.skylineBuilt && this.skylineNightTex) this.skylineMat.map = this.skylineNightTex;
    } else if (starbase && !night) {
      u.cLow.value.set('#d95838');
      u.cHorizon.value.set('#e88a56');
      u.cMid.value.set('#8f4b5e');
      u.cTop.value.set('#1c213d');
      u.cSun.value.set('#ffc884');
      this.sunDiscMat.color.setRGB(2.1, 1.65, 1.15, THREE.LinearSRGBColorSpace);
      if (this.sunsetHaloTex) this.sunHaloMat.map = this.sunsetHaloTex;
      this.stars.visible = true;
      this.cloudSprites.forEach((sp, idx) => {
        sp.material.color.set(idx % 2 === 0 ? '#f2a27c' : '#d6786a');
        sp.material.opacity = 0.45;
      });
      this.mountainMat.color.set('#6c4838');
      this.hemiLight.color.set('#ffc9aa');
      this.hemiLight.groundColor.set('#583c2b');
      this.hemiLight.intensity = 1.38;
      this.keyLight.color.set('#ffbe8a');
      this.keyLight.intensity = 1.98;
      this.fillLight.color.set('#8ca6e8');
      this.fillLight.intensity = 0.54;
      this.roadMat.roughness = ultra ? 0.84 : this.mobileTier ? 0.86 : 0.92;
      this.roadMat.metalness = 0.04;
      this.roadMat.envMapIntensity = ultra ? 0.68 : 0.55;
      this.roadMat.bumpScale = ultra ? 0.028 : 0.024;
      this.roadMat.bumpMap = activeBump ?? null;
      if (activeDayRoad) this.roadMat.map = activeDayRoad;
      this.roadMat.roughnessMap = activeDayRough ?? null;
      if (this.starbaseDayGroundTex) this.groundMat.map = this.starbaseDayGroundTex;
      this.barrierMat.color.set('#7a6456');
      this.postMat.color.set('#9e826e');
      this.lampBulbMat.color.setRGB(2.8, 1.7, 0.95, THREE.LinearSRGBColorSpace);
      this.lampHaloMat.opacity = 0.42;
      this.lampHalosL.forEach((s) => { s.visible = true; });
      this.lampHalosR.forEach((s) => { s.visible = true; });
      this.roadCastShadowMat.opacity = 0.34;
      if (this.sunsetEnvRT) this.scene.environment = this.sunsetEnvRT.texture;
      if (this.skylineBuilt && this.skylineDayTex) this.skylineMat.map = this.skylineDayTex;
    } else if (night) {
      u.cLow.value.set('#141c3c');
      u.cHorizon.value.set('#2c2e6a');
      u.cMid.value.set('#13214b');
      u.cTop.value.set('#070d24');
      u.cSun.value.set('#6d92e8');
      this.sunDiscMat.color.setRGB(1.35, 1.55, 1.9, THREE.LinearSRGBColorSpace);
      if (this.nightHaloTex) this.sunHaloMat.map = this.nightHaloTex;
      this.stars.visible = true;
      this.cloudSprites.forEach((sp, idx) => {
        sp.material.color.set(idx % 2 === 0 ? '#1c2a56' : '#243468');
        sp.material.opacity = 0.45;
      });
      this.mountainMat.color.set('#182144');
      this.hemiLight.color.set('#7a9ee6');
      this.hemiLight.groundColor.set('#14192e');
      this.hemiLight.intensity = 1.1;
      this.keyLight.color.set('#9ec0ff');
      this.keyLight.intensity = 1.15;
      this.fillLight.color.set('#4c6ab8');
      this.fillLight.intensity = 0.45;
      this.roadMat.roughness = ultra ? 0.56 : 0.72;
      this.roadMat.metalness = ultra ? 0.08 : 0.04;
      this.roadMat.envMapIntensity = ultra ? 0.85 : 0.55;
      this.roadMat.bumpScale = ultra ? 0.028 : 0.024;
      this.roadMat.bumpMap = ultra ? (activeBump ?? null) : null;
      if (activeNightRoad) this.roadMat.map = activeNightRoad;
      this.roadMat.roughnessMap = activeNightRough ?? null;
      if (this.nightGroundTex) this.groundMat.map = this.nightGroundTex;
      this.barrierMat.color.set('#303a56');
      this.postMat.color.set('#3b486a');
      this.lampBulbMat.color.setRGB(3.6, 2.7, 1.5, THREE.LinearSRGBColorSpace);
      this.lampHaloMat.opacity = 0.65;
      this.lampHalosL.forEach((s) => { s.visible = true; });
      this.lampHalosR.forEach((s) => { s.visible = true; });
      this.roadCastShadowMat.opacity = 0.4;
      if (this.nightEnvRT) this.scene.environment = this.nightEnvRT.texture;
      if (this.skylineBuilt && this.skylineNightTex) this.skylineMat.map = this.skylineNightTex;
    } else {
      u.cLow.value.set('#e8845a');
      u.cHorizon.value.set('#f8b182');
      u.cMid.value.set('#d9a4a8');
      u.cTop.value.set('#4d69a8');
      u.cSun.value.set('#ffe0a8');
      this.sunDiscMat.color.setRGB(2.2, 1.85, 1.35, THREE.LinearSRGBColorSpace);
      if (this.sunsetHaloTex) this.sunHaloMat.map = this.sunsetHaloTex;
      this.stars.visible = false;
      this.cloudSprites.forEach((sp, idx) => {
        sp.material.color.set(idx % 2 === 0 ? '#ffd8c4' : '#f7b4a4');
        sp.material.opacity = 0.65;
      });
      this.mountainMat.color.set('#b77474');
      this.hemiLight.color.set('#ffe6d0');
      this.hemiLight.groundColor.set('#6d505a');
      this.hemiLight.intensity = 1.45;
      this.keyLight.color.set('#ffd1a3');
      this.keyLight.intensity = 2.05;
      this.fillLight.color.set('#9ec2f2');
      this.fillLight.intensity = 0.55;
      this.roadMat.roughness = ultra ? 0.86 : this.mobileTier ? 0.88 : 0.94;
      this.roadMat.metalness = 0.04;
      this.roadMat.envMapIntensity = ultra ? 0.65 : 0.55;
      this.roadMat.bumpScale = ultra ? 0.028 : 0.024;
      this.roadMat.bumpMap = activeBump ?? null;
      if (activeDayRoad) this.roadMat.map = activeDayRoad;
      this.roadMat.roughnessMap = activeDayRough ?? null;
      if (this.groundTex) this.groundMat.map = this.groundTex;
      this.barrierMat.color.set('#c8ac8a');
      this.postMat.color.set('#b59472');
      this.lampBulbMat.color.setRGB(2.4, 1.8, 1.0, THREE.LinearSRGBColorSpace);
      this.lampHaloMat.opacity = 0.24;
      this.lampHalosL.forEach((s) => { s.visible = !this.mobileTier; });
      this.lampHalosR.forEach((s) => { s.visible = !this.mobileTier; });
      this.roadCastShadowMat.opacity = 0.3;
      if (this.sunsetEnvRT) this.scene.environment = this.sunsetEnvRT.texture;
      if (this.skylineBuilt && this.skylineDayTex) this.skylineMat.map = this.skylineDayTex;
    }

    if (this.starsUltra) {
      this.starsUltra.visible = ultra && this.stars.visible;
    }

    // Coastal Gulf water stays visible in BOTH biomes! In Starbase it sits slightly past the left coastal pad strip (Photo 1).
    this.oceanMesh.visible = true;
    this.oceanMesh.position.x = starbase ? -26 : 0;
    this.groundLeft.visible = starbase;
    this.skyline.visible = !starbase && this.skylineBuilt;
    this.starbaseTowers.visible = starbase;
    for (const pad of this.starbasePads) pad.group.visible = starbase;
    if (!starbase) {
      this.activeStarbaseEvent = null;
      this.launchRumbleTarget = 0;
    }
    this.applyBillboardMaterials();

    this.oceanMat.uniforms.uFogColor.value.copy(hazeCol);
    this.oceanMat.uniforms.uFogFar.value = activeFogFar;
    this.oceanMat.uniforms.uSunDir.value.copy(night ? MOON_DIR : SUN_DIR);
    if (night) {
      this.oceanMat.uniforms.uDeepColor.value.set('#061126');
      this.oceanMat.uniforms.uShallowColor.value.set('#0f2a4c');
      this.oceanMat.uniforms.uSunColor.value.set('#bcd8ff');
    } else if (starbase) {
      this.oceanMat.uniforms.uDeepColor.value.set('#143554');
      this.oceanMat.uniforms.uShallowColor.value.set('#316075');
      this.oceanMat.uniforms.uSunColor.value.set('#ffcf8a');
    } else {
      this.oceanMat.uniforms.uDeepColor.value.set('#0c3b5e');
      this.oceanMat.uniforms.uShallowColor.value.set('#1f6d82');
      this.oceanMat.uniforms.uSunColor.value.set('#ffd694');
    }

    if (this.skylineBuilt) {
      if (this.skylineMat) this.skylineMat.needsUpdate = true;
    }
    this.sunHaloMat.needsUpdate = true;
    this.roadMat.needsUpdate = true;
    this.groundMat.needsUpdate = true;
    const palette = starbase ? STARBASE_BUILDING_COLOURS : night ? NIGHT_BUILDING_COLOURS : BUILDING_COLOURS;
    for (let cIdx = 0; cIdx < this.buildingWallMats.length; cIdx++) {
      const col = palette[cIdx % palette.length];
      for (const wall of this.buildingWallMats[cIdx]) {
        wall.color.set(col);
        wall.emissiveIntensity = starbase ? (night ? 0.34 : 0.42) : night ? 1.35 : 0.45;
      }
    }
    this.buildingParapetMat.color.set(starbase ? (night ? '#1c1d28' : '#4a3d3b') : night ? '#14192b' : '#6c524a');
    this.buildingCrownMat.color.set(starbase ? '#2a2d3a' : night ? '#1a2238' : '#7b5d54');
    if (night) {
      this.buildingCrownMat.emissive.set(starbase ? '#ff6b4a' : '#38bdf8');
      this.buildingCrownMat.emissiveIntensity = 0.45;
    } else if (starbase) {
      this.buildingCrownMat.emissive.set('#d95338');
      this.buildingCrownMat.emissiveIntensity = 0.35;
    } else {
      this.buildingCrownMat.emissive.set('#000000');
      this.buildingCrownMat.emissiveIntensity = 0;
    }
  }

  private buildBuildings(): void {
    const makeUvBox = (uScale: number, vScale: number): THREE.BufferGeometry => {
      const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      box.clearGroups();
      const uvAttr = box.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) * uScale, uvAttr.getY(i) * vScale);
      }
      uvAttr.needsUpdate = true;
      return box;
    };
    const ring0Geo = makeUvBox(1, 2);
    const ring1Geo = makeUvBox(2, 5);
    this.buildingParapetMat = new THREE.MeshStandardMaterial({ color: '#6c524a', roughness: 0.85 });
    this.buildingCrownMat = new THREE.MeshStandardMaterial({ color: '#7b5d54', roughness: 0.8 });

    // Share base facade textures across shared palette materials (0 texture clones!).
    this.buildingWallMats = BUILDING_COLOURS.map((col) =>
      this.buildingVariants.map(
        (variant) =>
          new THREE.MeshStandardMaterial({
            color: col,
            map: variant.map,
            emissive: '#ffffff',
            emissiveMap: variant.emissive,
            emissiveIntensity: 0.45,
            roughnessMap: variant.roughness,
            metalnessMap: variant.metalness,
            roughness: 1,
            metalness: 1,
            envMapIntensity: this.mobileTier ? 1.0 : 1.15,
          }),
      ),
    );

    const ring0Count = this.mobileTier ? 14 : 22;
    const ring1Count = this.mobileTier ? 8 : 14;
    for (const side of [-1, 1] as const) {
      for (const ring of [0, 1] as const) {
        const count = ring === 0 ? ring0Count : ring1Count;
        const towerGeo = ring === 0 ? ring0Geo : ring1Geo;
        for (let k = 0; k < count; k++) {
          const vIdx = (k + ring * 2 + (side > 0 ? 1 : 0)) % this.buildingVariants.length;
          const wall = this.buildingWallMats[0][vIdx];
          const tower = new THREE.Mesh(towerGeo, wall);
          tower.castShadow = !this.mobileTier && ring === 0;
          tower.receiveShadow = !this.mobileTier;
          this.scene.add(tower);
          this.buildings.push({
            tower,
            side,
            k,
            ring,
            slot: -999,
            x: 0,
            w: 1,
            hgt: 1,
            d: 1,
            visible: false,
            hasCrown: false,
          });
        }
      }
    }

    this.buildingParapets = new THREE.InstancedMesh(ring0Geo, this.buildingParapetMat, this.buildings.length);
    this.buildingCrowns = new THREE.InstancedMesh(ring0Geo, this.buildingCrownMat, this.buildings.length);
    this.buildingParapets.frustumCulled = false;
    this.buildingCrowns.frustumCulled = false;
    this.scene.add(this.buildingParapets, this.buildingCrowns);
  }

  private buildSigns(): void {
    const compact = this.mobileTier;
    const eagerCount = compact ? 2 : STARBASE_SIGN_TEXTS.length;
    for (let i = 0; i < STARBASE_SIGN_TEXTS.length; i++) {
      if (i < eagerCount) {
        this.starbaseSignMats[i] = new THREE.MeshBasicMaterial({ map: makeStarbaseSignTexture(i, compact) });
      } else {
        this.assetWarmupQueue.push(() => {
          if (!this.starbaseSignMats[i]) {
            this.starbaseSignMats[i] = new THREE.MeshBasicMaterial({ map: makeStarbaseSignTexture(i, compact) });
          }
        });
      }
    }
    const steel = new THREE.MeshStandardMaterial({ color: '#262d38', metalness: 0.5, roughness: 0.42 });
    const clearanceGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(2.4, 1.25, 0.34, THREE.LinearSRGBColorSpace),
    });
    const beaconRedMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(3.6, 0.24, 0.18, THREE.LinearSRGBColorSpace),
    });
    const span = BARRIER_X * 2 + 1;
    const postH = SIGN_GANTRY.postTopY;
    const postGeo = new THREE.CylinderGeometry(0.22, 0.26, postH, 12).translate(0, postH * 0.5, 0);
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.14, span, 12).rotateZ(Math.PI / 2);
    const strutGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.9, 8);
    const panelCenterY = (SIGN_GANTRY.panelBottomY + SIGN_GANTRY.panelTopY) * 0.5;
    const steelProto = new THREE.Group();
    const glowProto = new THREE.Group();
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, steel);
      post.position.x = side * (BARRIER_X + 0.6);
      steelProto.add(post);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), beaconRedMat);
      beacon.position.set(side * (BARRIER_X + 0.6), 11.12, 0);
      glowProto.add(beacon);
    }
    const beam = new THREE.Mesh(beamGeo, steel);
    beam.position.y = 10.85;
    const beam2 = new THREE.Mesh(beamGeo, steel);
    beam2.position.y = 10.15;
    steelProto.add(beam, beam2);
    const steps = 10;
    for (let s = 0; s < steps; s++) {
      const bx = -span * 0.45 + (s / (steps - 1)) * (span * 0.9);
      const strut = new THREE.Mesh(strutGeo, steel);
      strut.position.set(bx, 10.5, 0);
      strut.rotation.z = s % 2 === 0 ? 0.62 : -0.62;
      steelProto.add(strut);
    }
    const backL = new THREE.Mesh(new THREE.BoxGeometry(8.35, 2.7, 0.24), steel);
    backL.position.set(-4.85, panelCenterY, 0.09);
    const backR = new THREE.Mesh(new THREE.BoxGeometry(8.35, 2.7, 0.24), steel);
    backR.position.set(4.85, panelCenterY, 0.09);
    steelProto.add(backL, backR);

    for (const px of [-4.85, 4.85] as const) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(8.25, 0.08, 0.26), clearanceGlowMat);
      bar.position.set(px, 7.75, 0.14);
      glowProto.add(bar);
    }

    const steelMerged = mergeStaticGroup(steelProto);
    const glowMerged = mergeStaticGroup(glowProto);

    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const steelInst = steelMerged.clone();
      steelInst.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) obj.castShadow = !this.mobileTier;
      });
      const glowInst = glowMerged.clone();
      glowInst.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      g.add(steelInst, glowInst);
      // Gantry panels span y = 7.8..10.4 (SIGN_GANTRY) with truss up to 11.0m
      const panelL = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 2.6), this.getSignMat(true, 0));
      panelL.position.set(-4.85, panelCenterY, 0.25);
      panelL.name = 'panelL';
      const panelR = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 2.6), this.getSignMat(true, 1));
      panelR.position.set(4.85, panelCenterY, 0.25);
      panelR.name = 'panelR';
      g.add(panelL, panelR);
      g.visible = false;
      this.scene.add(g);
      this.gantries.push({ group: g, panelL, panelR });
    }
  }

  private getSignMat(starbase: boolean, rawIdx: number): THREE.MeshBasicMaterial {
    if (starbase) {
      const idx = rawIdx % STARBASE_SIGN_TEXTS.length;
      if (!this.starbaseSignMats[idx]) {
        this.starbaseSignMats[idx] = new THREE.MeshBasicMaterial({
          map: makeStarbaseSignTexture(idx, this.mobileTier),
        });
      }
      return this.starbaseSignMats[idx];
    }
    const idx = rawIdx % SIGN_TEXTS.length;
    if (!this.signMats[idx]) {
      this.signMats[idx] = new THREE.MeshBasicMaterial({
        map: makeSignTexture(idx, this.mobileTier),
      });
    }
    return this.signMats[idx];
  }

  private buildPlayer(): void {
    this.playerCar = buildPlayerCarMesh();
    this.wheelSpins = [];
    for (const w of this.playerCar.wheels) {
      const spin = w.getObjectByName('spin');
      if (spin) this.wheelSpins.push(spin);
    }
    this.playerRollPivot.position.set(0, 0.56, 0);
    this.playerCar.bodyTilt.position.set(0, -0.56, 0);
    this.playerCar.root.remove(this.playerCar.bodyTilt);
    this.playerRollPivot.add(this.playerCar.bodyTilt);
    this.playerCar.root.add(this.playerRollPivot);
    this.scene.add(this.playerCar.root);

    // Subtle downward cold-gas hover jets under the Roadster flanks when thrusters fire (Reference Photo 4)
    this.hoverJets = new THREE.Group();
    const hGeo = new THREE.ConeGeometry(0.16, 1.35, 14);
    hGeo.rotateX(Math.PI);
    hGeo.translate(0, -0.68, 0);
    const hMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(1.2, 2.4, 3.4, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const [jx, jz] of [[-0.72, -1.15], [0.72, -1.15], [-0.74, 1.2], [0.74, 1.2]] as const) {
      const m = new THREE.Mesh(hGeo, hMat);
      m.position.set(jx, 0.2, jz);
      this.hoverJets.add(m);
    }
    this.hoverJets.visible = false;
    this.playerCar.bodyTilt.add(this.hoverJets);

    this.carShadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.carShadow.position.y = 0.02;
    this.scene.add(this.carShadow);

    this.thrustGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    this.thrustGlow.visible = false;
    this.scene.add(this.thrustGlow);

    this.tailGlowMat = new THREE.SpriteMaterial({
      map: this.tailGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.tailBarGlow = new THREE.Sprite(this.tailGlowMat);
    this.tailBarGlow.position.set(0, 0.675, 2.18);
    this.tailBarGlow.scale.set(2.35, 0.44, 1);
    this.playerCar.bodyTilt.add(this.tailBarGlow);

    this.headlightMat = new THREE.MeshBasicMaterial({
      map: this.headlightBeamTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.headlightBeam = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 24).rotateX(-Math.PI / 2),
      this.headlightMat,
    );
    this.headlightBeam.visible = false;
    this.headlightBeam.renderOrder = 2;
    this.scene.add(this.headlightBeam);

    // High-altitude cyan Altitude Drop-Beam & Ground Landing Reticle for exact lane awareness
    this.dropBeamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.45, 1.85, 2.9, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.altitudeDropBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.068, 1, 8),
      this.dropBeamMat,
    );
    this.altitudeDropBeam.visible = false;
    this.altitudeDropBeam.renderOrder = 2;
    this.scene.add(this.altitudeDropBeam);

    this.landingReticleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(0.45, 1.9, 3.0, THREE.LinearSRGBColorSpace),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.landingReticle = new THREE.Mesh(
      new THREE.TorusGeometry(1.22, 0.065, 6, 32).rotateX(Math.PI / 2),
      this.landingReticleMat,
    );
    this.landingReticle.visible = false;
    this.landingReticle.renderOrder = 2;
    this.scene.add(this.landingReticle);
  }

  private getDisc2xTemplate(): THREE.Group {
    if (!this.disc2xTemplate) this.disc2xTemplate = build2xDiscMesh(this.disc2xTex);
    return this.disc2xTemplate;
  }

  private getAirCanisterTemplate(): THREE.Group {
    if (!this.airCanisterTemplate) this.airCanisterTemplate = buildAirCanisterMesh();
    return this.airCanisterTemplate;
  }

  private getOrbitalRingTemplate(): THREE.Group {
    if (!this.orbitalRingTemplate) this.orbitalRingTemplate = buildOrbitalRingMesh();
    return this.orbitalRingTemplate;
  }

  private buildTemplates(): void {
    this.boltTemplate = buildBoltDiscMesh(this.boltTex);
    if (!this.mobileTier) {
      this.disc2xTemplate = build2xDiscMesh(this.disc2xTex);
      this.airCanisterTemplate = buildAirCanisterMesh();
      this.orbitalRingTemplate = buildOrbitalRingMesh();
      (['jetpack', 'sneakers', 'magnet', 'hoverboard', 'mystery'] as const).forEach((k) => {
        this.powerupTemplates[k] = buildPowerupMesh(k);
      });
    } else {
      // Defer heavier bevel/tube pickup meshes off constructor onto idle menu warmup frames
      this.assetWarmupQueue.push(
        () => { this.getAirCanisterTemplate(); },
        () => { this.getOrbitalRingTemplate(); },
        () => { this.getDisc2xTemplate(); },
        ...(['jetpack', 'sneakers', 'magnet', 'hoverboard', 'mystery'] as const).map(
          (k) => () => {
            if (!this.powerupTemplates[k]) this.powerupTemplates[k] = buildPowerupMesh(k);
          },
        ),
      );
    }
    this.trafficTailGlowMat = new THREE.SpriteMaterial({
      map: this.tailGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const tailHaloCount = this.mobileTier ? 4 : 6;
    for (let i = 0; i < tailHaloCount; i++) {
      const s = new THREE.Sprite(this.trafficTailGlowMat);
      s.visible = false;
      this.scene.add(s);
      this.trafficTailGlows.push(s);
    }

    this.trafficHeadGlowMat = new THREE.MeshBasicMaterial({
      map: this.headlightBeamTex,
      color: '#fff4de',
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const headBeamGeo = new THREE.PlaneGeometry(5.2, 16).rotateX(-Math.PI / 2);
    const headHaloCount = this.mobileTier ? 2 : 6;
    for (let i = 0; i < headHaloCount; i++) {
      const m = new THREE.Mesh(headBeamGeo, this.trafficHeadGlowMat);
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.trafficHeadGlows.push(m);
    }
  }

  private getTrafficTemplate(type: VehicleType, variant: number): { key: string; group: THREE.Group } {
    const vIdx =
      type === 'taxi'
        ? 0
        : type === 'car_carrier'
          ? Math.abs(variant) % 2
          : Math.abs(variant) % 8;
    const key = `${type}:${vIdx}`;
    let tmpl = this.trafficTemplates[key];
    if (!tmpl) {
      tmpl = buildTrafficMesh(type, vIdx, this.chevronTex, this.rampChevronTex);
      this.trafficTemplates[key] = tmpl;
    }
    return { key, group: tmpl };
  }

  private ensureCoastPalms(): void {
    if (this.palmsBuilt) return;
    this.palmsBuilt = true;
    const palmTemplates = [0, 1, 2].map((v) => buildPalmTreeMesh(v));
    const nPalm = this.mobileTier ? 10 : 26;
    for (const side of [-1, 1] as const) {
      for (let k = 0; k < nPalm; k++) {
        const palm = palmTemplates[k % palmTemplates.length].clone();
        this.scene.add(palm);
        this.props.push({ obj: palm, side, kind: 'palm', k });
      }
    }
  }

  private buildProps(): void {
    const bushTemplates = [0, 1, 2].map((v) => buildBushMesh(v));
    const rockTemplates = [0, 1, 2].map((v) => buildBoulderMesh(v));

    const nBush = this.mobileTier ? 7 : 20;
    const nRock = this.mobileTier ? 7 : 20;
    for (const side of [-1, 1] as const) {
      for (let k = 0; k < nBush; k++) {
        const bush = bushTemplates[k % bushTemplates.length].clone();
        this.scene.add(bush);
        this.props.push({ obj: bush, side, kind: 'bush', k });
      }
      for (let k = 0; k < nRock; k++) {
        const rock = rockTemplates[k % rockTemplates.length].clone();
        this.scene.add(rock);
        this.props.push({ obj: rock, side, kind: 'rock', k });
      }
    }

    // Highway billboards on cylindrical steel pylons beside the road
    const pylonMat = new THREE.MeshStandardMaterial({ color: '#454954', metalness: 0.7, roughness: 0.35 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#22262f', metalness: 0.5, roughness: 0.45 });
    const pylonGeo = new THREE.CylinderGeometry(0.22, 0.28, 7.6, this.mobileTier ? 8 : 12).translate(0, 3.8, 0);
    const frameGeo = new THREE.BoxGeometry(7.2, 3.6, 0.28);
    const faceGeo = new THREE.PlaneGeometry(6.9, 3.3);
    const proto = new THREE.Group();
    const post = new THREE.Mesh(pylonGeo, pylonMat);
    const boardBack = new THREE.Mesh(frameGeo, frameMat);
    boardBack.position.set(0, 8.2, 0);
    proto.add(post, boardBack);
    const bbFrameProto = mergeStaticGroup(proto);
    this.billboardMatsStarbase = this.starbaseBillboardTexs.map((t) => new THREE.MeshBasicMaterial({ map: t }));
    const nBillboards = this.mobileTier ? 4 : 6;
    for (let k = 0; k < nBillboards; k++) {
      const bb = new THREE.Group();
      const face = new THREE.Mesh(faceGeo, this.billboardMatsStarbase[k % this.billboardMatsStarbase.length]);
      face.position.set(0, 8.2, 0.16);
      bb.add(bbFrameProto.clone(), face);
      this.scene.add(bb);
      this.billboards.push({ obj: bb, face, k });
    }

    // Long sunset shadows cast across the speckled asphalt by roadside palms and buildings
    const stripGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const nRoadShadows = this.mobileTier ? 8 : 14;
    this.roadShadowMesh = new THREE.InstancedMesh(stripGeo, this.roadCastShadowMat, nRoadShadows);
    this.roadShadowMesh.frustumCulled = false;
    this.roadShadowMesh.renderOrder = 1;
    this.roadShadowKinds = [];
    for (let k = 0; k < nRoadShadows; k++) {
      this.roadShadowKinds.push(k % 3 === 0 ? 'building' : 'palm');
    }
    this.scene.add(this.roadShadowMesh);
  }

  /**
   * Repeating Mechazilla Orbital Launch Mount corridor along Starbase Highway 4:
   * builds one shared prototype of Tower / FullStack / Booster / Ship and clones per pad slot
   * so both Super Heavy Booster and Starship Upper Stage catch on the same launch tower chopsticks.
   */
  private buildStarbasePads(): void {
    const count = this.mobileTier ? 3 : 5;
    const towerProto = buildMechazillaTowerRig(this.mobileTier);
    const fullStackProto = buildFullStackRig(this.mobileTier);
    const boosterProto = buildSuperHeavyBoosterRig(this.mobileTier);
    const shipProto = buildStarshipUpperStageRig(this.mobileTier);

    for (let k = 0; k < count; k++) {
      const padGroup = new THREE.Group();
      const padGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.raptorGlowTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      padGlow.scale.set(22, 22, 1);

      const tower = k === 0 ? towerProto : cloneMechazillaTowerRig(towerProto);
      const fullStack = k === 0 ? fullStackProto : cloneFullStackRig(fullStackProto);
      const booster = k === 0 ? boosterProto : cloneSuperHeavyBoosterRig(boosterProto);
      const ship = k === 0 ? shipProto : cloneStarshipUpperStageRig(shipProto);

      fullStack.root.position.set(tower.padOffsetX, 3.6, 0);
      booster.root.position.set(tower.padOffsetX, 3.6, 0);
      booster.root.visible = false;
      ship.root.rotation.order = 'YXZ';
      ship.root.position.set(tower.padOffsetX, 22.6, 0);
      ship.root.visible = false;
      padGlow.position.set(tower.padOffsetX, 4.5, 0);

      padGroup.add(tower.root, fullStack.root, booster.root, ship.root, padGlow);
      this.scene.add(padGroup);
      this.starbasePads.push({
        group: padGroup,
        tower,
        fullStack,
        booster,
        ship,
        padGlow,
        k,
      });
    }
  }

  private buildParticles(): void {
    const perPool = this.mobileTier ? 14 : 36;
    const makePool = (out: Particle[], tex: THREE.CanvasTexture, additive: boolean) => {
      for (let i = 0; i < perPool; i++) {
        const mat = new THREE.SpriteMaterial({
          map: tex,
          color: '#ffffff',
          transparent: true,
          opacity: 0,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        this.scene.add(sprite);
        out.push({
          sprite,
          mat,
          active: false,
          age: 0,
          life: 0.4,
          x: 0,
          y: 0,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          size0: 0.3,
          size1: 1.0,
          alpha0: 0.5,
        });
      }
    };
    makePool(this.smokeParticles, this.smokeTex, false);
    makePool(this.glowParticles, this.glowTex, true);
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size0: number,
    size1: number,
    alpha0: number,
    color: THREE.ColorRepresentation,
    additive = false,
  ): void {
    const pool = additive ? this.glowParticles : this.smokeParticles;
    const slot = pool.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.size0 = size0;
    slot.size1 = size1;
    slot.alpha0 = alpha0;
    slot.mat.color.set(color);
    slot.sprite.visible = true;
    slot.sprite.position.set(x, y, z);
    slot.sprite.scale.set(size0, size0, 1);
    slot.mat.opacity = alpha0;
  }

  private buildSpeedLines(): void {
    const geo = new THREE.BoxGeometry(0.028, 0.028, 1);
    const nStreaks = this.mobileTier ? 14 : 28;
    for (let i = 0; i < nStreaks; i++) {
      const mesh = new THREE.Mesh(geo, this.speedLineMat);
      const angle = (i / nStreaks) * Math.PI * 2 + hash(i, 7) * 0.4;
      const rad = 3.2 + hash(i, 11) * 5.8;
      const x = Math.cos(angle) * rad * 1.45;
      const y = Math.max(0.25, Math.sin(angle) * rad * 0.65 + 2.4);
      const z = -42 + hash(i, 19) * 44;
      const baseLen = 2.8 + hash(i, 23) * 3.8;
      mesh.position.set(x, y, z);
      mesh.scale.set(1, 1, baseLen);
      this.speedLinesGroup.add(mesh);
      this.speedStreaks.push({ mesh, x, y, z, baseLen, speedMult: 1.2 + hash(i, 29) * 0.7 });
    }
    this.speedLinesGroup.visible = false;
    this.scene.add(this.speedLinesGroup);
  }

  // ---------------------------------------------------------------- per frame

  render(state: Run, width: number, height: number, isMenu = false): void {
    if (this.disposed || this.studioHold) return;
    if (state.worldSeed !== this.worldSeed) {
      this.worldSeed = state.worldSeed;
      for (const b of this.buildings) b.slot = -999;
      this.starbaseAnimT = hash(this.worldSeed & 0xffff, 17) * 24;
      this.applyBillboardMaterials();
    }
    if (isMenu) {
      if (this.assetWarmupQueue.length > 0) {
        const task = this.assetWarmupQueue.shift()!;
        task();
      } else if (this.warmupQueue.length > 0) {
        const [vt, vv] = this.warmupQueue.shift()!;
        this.getTrafficTemplate(vt, vv);
      }
    }
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (width !== this.w || height !== this.h) {
      this.w = width;
      this.h = height;
      const dpr = this.computeDpr(this.quality);
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / Math.max(1, height);
      this.camera.updateProjectionMatrix();
      if (this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(width, height);
        this.bloomPass?.setSize(width, height);
      }
    }
    const p = state.player;
    const dist = p.dist;

    // Road + verge scroll (texture offset, mod 1 to stay precise).
    const roadYOff = (dist / ROAD_PERIOD) % 1;
    const groundYOff = (dist / 10) % 1;
    if (this.roadTex) this.roadTex.offset.y = roadYOff;
    if (this.nightRoadTex) this.nightRoadTex.offset.y = roadYOff;
    if (this.roadRoughTex) this.roadRoughTex.offset.y = roadYOff;
    if (this.nightRoadRoughTex) this.nightRoadRoughTex.offset.y = roadYOff;
    if (this.roadBumpTex) this.roadBumpTex.offset.y = roadYOff;
    if (this.roadTex4k) this.roadTex4k.offset.y = roadYOff;
    if (this.nightRoadTex4k) this.nightRoadTex4k.offset.y = roadYOff;
    if (this.roadRoughTex4k) this.roadRoughTex4k.offset.y = roadYOff;
    if (this.nightRoadRoughTex4k) this.nightRoadRoughTex4k.offset.y = roadYOff;
    if (this.roadBumpTex4k) this.roadBumpTex4k.offset.y = roadYOff;
    if (this.groundTex) this.groundTex.offset.y = groundYOff;
    if (this.nightGroundTex) this.nightGroundTex.offset.y = groundYOff;
    if (this.starbaseDayGroundTex) this.starbaseDayGroundTex.offset.y = groundYOff;
    if (this.starbaseNightGroundTex) this.starbaseNightGroundTex.offset.y = groundYOff;

    const m = this.tmpMat;
    const mFlip = this.tmpMatFlip;
    const phasePost = dist % 8;
    for (let i = 0; i < this.postsL.count; i++) {
      const z = Z(i * 8 - phasePost - 20);
      m.makeTranslation(-BARRIER_X, 0, z);
      this.postsL.setMatrixAt(i, m);
      m.makeTranslation(BARRIER_X, 0, z);
      this.postsR.setMatrixAt(i, m);
    }
    this.postsL.instanceMatrix.needsUpdate = this.postsR.instanceMatrix.needsUpdate = true;

    const phaseLamp = dist % 36;
    for (let i = 0; i < this.lampsL.count; i++) {
      const z = Z(i * 36 - phaseLamp - 24);
      // Left lamp faces inward (+X), right lamp faces inward (-X)
      m.copy(mFlip).setPosition(-BARRIER_X - 0.5, 0, z);
      this.lampsL.setMatrixAt(i, m);
      this.bulbsL.setMatrixAt(i, m);
      this.lampHalosL[i].position.set(-BARRIER_X + 1.3, 7.82, z);

      m.identity().setPosition(BARRIER_X + 0.5, 0, z);
      this.lampsR.setMatrixAt(i, m);
      this.bulbsR.setMatrixAt(i, m);
      this.lampHalosR[i].position.set(BARRIER_X - 1.3, 7.82, z);
    }
    this.lampsL.instanceMatrix.needsUpdate = this.lampsR.instanceMatrix.needsUpdate = true;
    this.bulbsL.instanceMatrix.needsUpdate = this.bulbsR.instanceMatrix.needsUpdate = true;

    this.updateBuildings(dist);
    this.updateProps(dist);
    if (this.biome === 'starbase') {
      this.starbaseAnimT += dt;
      this.updateStarbasePads(dist, now);
    } else {
      this.activeStarbaseEvent = null;
      this.launchRumbleTarget = 0;
      this.oceanMat.uniforms.uLaunchGlow.value = 0;
    }
    this.updateSigns(state);
    this.updateTraffic(state);
    this.updatePickups(state, now);
    this.updateOrbitalRings(state, now);
    this.updatePlayer(state, now, isMenu);
    this.updateParticles(state, dt, isMenu);
    this.updateSpeedLines(state, dt, isMenu);
    this.updateCamera(state, dt, isMenu);

    // Keep directional shadow frustum aligned right over the road ahead of the player.
    this.keyLight.position.set(p.x - 28, 36, -18);
    this.keyLight.target.position.set(p.x, 0, -45);
    this.keyLight.target.updateMatrixWorld();

    // Sky elements & ocean shader follow the camera along the horizon.
    const cp = this.camera.position;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    if (this.starsUltra) this.starsUltra.position.copy(cp);
    this.clouds.position.set(cp.x, 0, cp.z);
    this.mountains.position.set(cp.x * 0.45, 0, cp.z);
    this.skyline.position.set(cp.x * 0.6, 0, cp.z);
    if (this.starbaseTowers.visible) {
      this.starbaseTowers.position.set(cp.x * 0.55, 0, cp.z);
    }
    if (this.oceanMesh.visible) {
      this.oceanMat.uniforms.uTime.value = now * 0.001;
      this.oceanMat.uniforms.uDist.value = dist;
    }
    const celestialDir = this.nightMode ? MOON_DIR : SUN_DIR;
    this.skyMat.uniforms.sunDir.value.copy(celestialDir);
    this.sun.position.copy(cp).addScaledVector(celestialDir, 620);
    this.sun.lookAt(cp);

    // Death: dim the scene.
    const dimTarget = state.state === 'dead' ? Math.min(0.42, state.deathT * 0.7) : 0;
    (this.dim.material as THREE.MeshBasicMaterial).opacity = dimTarget;

    if (this.composer && (!this.mobileTier || this.quality === '4k')) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateBuildings(dist: number): void {
    const paletteLen = BUILDING_COLOURS.length;
    const varLen = this.buildingVariants.length;
    const starbase = this.biome === 'starbase';
    const spacing0 = this.mobileTier ? 20 : 17;
    const spacing1 = this.mobileTier ? 38 : 34;
    const count0 = this.mobileTier ? 14 : 22;
    const count1 = this.mobileTier ? 8 : 14;
    const ws = this.worldSeed & 0x3fff;
    const m = this.tmpMat;

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const spacing = b.ring === 0 ? spacing0 : spacing1;
      const count = b.ring === 0 ? count0 : count1;
      const start = Math.floor((dist - 30) / spacing);
      const slot = start + ((((b.k - start) % count) + count) % count);
      const seed = slot * 2 + (b.side > 0 ? 1 : 0) + b.ring * 1000 + ws;
      if (slot !== b.slot) {
        b.slot = slot;
        let off: number;
        if (starbase && b.side === 1) {
          if (b.ring === 0) {
            b.w = 16 + hash(seed, 1) * 12;
            b.hgt = 7 + Math.pow(hash(seed, 2), 1.6) * 9;
            b.d = 14 + hash(seed, 3) * 8;
            b.hasCrown = hash(seed, 8) > 0.72;
            off = 36 + hash(seed, 5) * 12;
          } else {
            b.w = 16 + hash(seed, 1) * 14;
            b.hgt = 26 + Math.pow(hash(seed, 2), 1.2) * 38;
            b.d = 16 + hash(seed, 3) * 12;
            b.hasCrown = hash(seed, 8) > 0.62;
            off = 68 + hash(seed, 5) * 34;
          }
        } else {
          b.w = b.ring === 0 ? 10 + hash(seed, 1) * 9 : 14 + hash(seed, 1) * 12;
          b.hgt = b.ring === 0 ? 6 + Math.pow(hash(seed, 2), 1.8) * 15 : 24 + Math.pow(hash(seed, 2), 1.3) * 52;
          b.d = b.ring === 0 ? 9 + hash(seed, 3) * 6 : 14 + hash(seed, 3) * 10;
          b.hasCrown = b.ring === 1 || hash(seed, 8) > 0.45;
          off = b.ring === 0 ? 24 + hash(seed, 5) * 10 : 62 + hash(seed, 5) * 35;
        }
        b.x = b.side * (BARRIER_X + off + b.w / 2);
        b.visible =
          b.side === -1
            ? false
            : hash(seed, 7) > (starbase ? (b.ring === 0 ? 0.3 : 0.38) : b.ring === 0 ? 0.3 : 0.15);

        const cIdx = Math.floor(hash(seed, 4) * paletteLen);
        const vIdx = (b.k + b.ring * 2 + (b.side > 0 ? 1 : 0)) % varLen;
        b.tower.scale.set(b.w, b.hgt, b.d);
        b.tower.material = this.buildingWallMats[cIdx][vIdx];
        b.tower.position.x = b.x;
        b.tower.visible = b.visible;
      }

      const z = Z(slot * spacing - dist);
      b.tower.position.z = z;
      if (b.visible) {
        m.makeScale(b.w + 0.5, 0.5, b.d + 0.5);
        m.setPosition(b.x, b.hgt, z);
        this.buildingParapets.setMatrixAt(i, m);
        if (b.hasCrown) {
          m.makeScale(b.w * 0.52, Math.max(1.8, b.hgt * 0.14), b.d * 0.52);
          m.setPosition(b.x, b.hgt + 0.45, z);
          this.buildingCrowns.setMatrixAt(i, m);
        } else {
          m.makeScale(0, 0, 0);
          this.buildingCrowns.setMatrixAt(i, m);
        }
      } else {
        m.makeScale(0, 0, 0);
        this.buildingParapets.setMatrixAt(i, m);
        this.buildingCrowns.setMatrixAt(i, m);
      }
    }
    this.buildingParapets.instanceMatrix.needsUpdate = true;
    this.buildingCrowns.instanceMatrix.needsUpdate = true;
  }

  private updateProps(dist: number): void {
    const nPalm = this.mobileTier ? 10 : 26;
    const nOther = this.mobileTier ? 7 : 20;
    const palmSpace = this.mobileTier ? 18 : 12;
    const otherSpace = this.mobileTier ? 24 : 16;
    const starbase = this.biome === 'starbase';
    const ws = this.worldSeed & 0x3fff;
    for (const pr of this.props) {
      if (starbase && pr.kind === 'palm') {
        pr.obj.visible = false;
        continue;
      }
      const spacing = pr.kind === 'palm' ? palmSpace : otherSpace;
      const count = pr.kind === 'palm' ? nPalm : nOther;
      const start = Math.floor((dist - 15) / spacing);
      const slot = start + ((((pr.k - start) % count) + count) % count);
      const salt = pr.kind === 'palm' ? 11 : pr.kind === 'bush' ? 23 : 37;
      const seed = slot * 2 + (pr.side > 0 ? 1 : 0) + ws;
      const jitter = (hash(seed, salt) - 0.5) * spacing * 0.6;
      const z = Z(slot * spacing + jitter + (pr.kind === 'rock' ? 7 : pr.kind === 'bush' ? 4 : 0) - dist);
      pr.obj.visible = hash(seed, salt + 1) < (pr.kind === 'palm' ? 0.85 : 0.62);
      if (!pr.obj.visible) continue;

      if (pr.kind === 'palm') {
        const s = 0.85 + hash(seed, salt + 2) * 0.35;
        pr.obj.scale.set(s, s, s);
        pr.obj.rotation.set(0, hash(seed, 4) * Math.PI * 2, 0);
        const off = 2.2 + hash(seed, salt + 3) * 3.0;
        pr.obj.position.set(pr.side * (BARRIER_X + off), 0, z);
      } else if (pr.kind === 'bush') {
        const s = 0.9 + hash(seed, salt + 2) * 0.65;
        pr.obj.scale.set(s, s, s);
        pr.obj.rotation.set(0, hash(seed, 4) * Math.PI * 2, 0);
        const oceanFront = this.biome === 'coast' && pr.side === -1;
        const off = oceanFront ? 2.0 + hash(seed, salt + 3) * 2.5 : 3.5 + hash(seed, salt + 3) * 7.5;
        pr.obj.position.set(pr.side * (BARRIER_X + off), 0, z);
      } else {
        const s = 0.65 + hash(seed, salt + 2) * 1.15;
        pr.obj.scale.set(s, s, s);
        pr.obj.rotation.set(0, hash(seed, 2) * Math.PI * 2, 0);
        const oceanFront = this.biome === 'coast' && pr.side === -1;
        const off = oceanFront ? 2.0 + hash(seed, salt + 3) * 2.5 : 2.0 + hash(seed, salt + 3) * 8.5;
        pr.obj.position.set(pr.side * (BARRIER_X + off), 0, z);
      }
    }

    // Roadside billboards alternating sides every 85 m
    const bbSpacing = 85;
    const bbStart = Math.floor((dist - 15) / bbSpacing);
    for (const bb of this.billboards) {
      const slot = bbStart + ((((bb.k - bbStart) % this.billboards.length) + this.billboards.length) % this.billboards.length);
      const side = (slot + ((ws >> 2) & 1)) % 2 === 0 ? 1 : -1;
      const z = Z(slot * bbSpacing + 28 - dist);
      bb.obj.position.set(side * (BARRIER_X + 3.9), 0, z);
      bb.obj.rotation.y = side > 0 ? -0.18 : 0.18;
      bb.obj.visible = true;
    }

    // Long diagonal palm and building shadows across the road surface
    const shSpacing = this.mobileTier ? 34 : 28;
    const shStart = Math.floor((dist - 10) / shSpacing);
    const shCount = this.roadShadowKinds.length;
    const m = this.tmpMat;
    for (let k = 0; k < shCount; k++) {
      const slot = shStart + ((((k - shStart) % shCount) + shCount) % shCount);
      const rel = slot * shSpacing + 12 - dist;
      const fromRight = slot % 2 === 0;
      const sx = this.roadShadowKinds[k] === 'building' ? 17.5 : 13.0;
      const sz = this.roadShadowKinds[k] === 'building' ? 5.4 : 1.45;
      m.makeRotationY(fromRight ? 0.36 : -0.36);
      m.scale(this.tmpScale.set(sx, 1, sz));
      m.setPosition(fromRight ? 3.2 : -3.2, 0.014, Z(rel));
      this.roadShadowMesh.setMatrixAt(k, m);
    }
    this.roadShadowMesh.instanceMatrix.needsUpdate = true;
  }

  private updateStarbasePads(dist: number, now: number): void {
    const count = this.starbasePads.length;
    if (count === 0) {
      this.activeStarbaseEvent = null;
      this.launchRumbleTarget = 0;
      return;
    }
    const spacing = this.mobileTier ? 124 : 112;
    const start = Math.floor((dist - 40) / spacing);
    const ws = this.worldSeed & 0x3fff;
    let maxGlow = 0;
    let maxFullStackRumble = 0;
    let closestEvent: StarbasePadEvent | null = null;

    for (let i = 0; i < count; i++) {
      const pad = this.starbasePads[i];
      const slot = start + ((((pad.k - start) % count) + count) % count);
      const rel = slot * spacing + 64 - dist;
      const isLeft = (slot + ((ws >> 1) & 1)) % 2 === 0;
      const flicker = 0.88 + Math.sin(now * 0.048 + slot * 3.1) * 0.14;

      let altY = 3.6;
      let burn = 0;
      let cryoVent = false;
      let activeVisible = true;
      let isFullStackLaunch = false;
      let padEvent: StarbasePadEvent;

      const towerX = isLeft ? -(BARRIER_X + 16.2) : BARRIER_X + 16.2;
      pad.group.visible = true;
      pad.group.position.set(towerX, 0, Z(rel));
      pad.group.rotation.y = isLeft ? 0 : Math.PI;
      pad.tower.beacon.scale.setScalar(0.85 + 0.3 * (0.5 + 0.5 * Math.sin(now * 0.0055 + slot * 1.7)));

      const choreo = (((slot + (ws & 3)) % 4) + 4) % 4;
      const padName = slot % 2 === 0 ? 'PAD A' : 'PAD B';
      const period = choreo === 0 ? 13.0 : choreo === 1 ? 12.5 : choreo === 2 ? 13.5 : 12.0;
      const phaseOffset = hash(slot + ws, 91) * period;
      const u = ((this.starbaseAnimT + phaseOffset) % period) / period;
      const glowLocalX = pad.tower.padOffsetX;
      const vaporWorldX = isLeft ? towerX + pad.tower.padOffsetX : towerX - pad.tower.padOffsetX;

      if (choreo === 0 || choreo === 3) {
        // Full-Stack Orbital Launch from OLM (Full Stack + 33-Raptor ignition -> gravity turn + hot-stage flash)
        pad.booster.root.visible = false;
        pad.ship.root.visible = false;
        pad.fullStack.booster.plumeLand.visible = false;
        pad.fullStack.ship.plumeGroup.visible = false;
        pad.fullStack.ship.bellyPlasma.visible = false;
        pad.fullStack.ship.landingLegs.visible = false;

        const holdEnd = choreo === 3 ? 0.14 : 0.18;
        const igEnd = choreo === 3 ? 0.25 : 0.26;
        const climbEnd = choreo === 3 ? 0.78 : 0.76;
        const resetEnd = choreo === 3 ? 0.88 : 0.86;

        if (u < holdEnd) {
          altY = 3.6;
          pad.fullStack.root.visible = true;
          pad.fullStack.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.fullStack.root.rotation.set(0, 0, 0);
          pad.fullStack.booster.cryoFrost.visible = true;
          pad.fullStack.booster.plume33.visible = false;
          pad.fullStack.hotStageFlash.visible = false;
          pad.tower.qdArm.rotation.y = 0;
          pad.tower.leftArm.rotation.y = 0.28;
          pad.tower.rightArm.rotation.y = -0.28;
          cryoVent = true;
        } else if (u < igEnd) {
          const k = (u - holdEnd) / (igEnd - holdEnd);
          altY = 3.6;
          pad.fullStack.root.visible = true;
          pad.fullStack.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.fullStack.root.rotation.set(0, 0, 0);
          pad.fullStack.booster.cryoFrost.visible = true;
          pad.fullStack.booster.plume33.visible = true;
          pad.fullStack.booster.plume33.scale.set(0.85 + 0.25 * k, (0.55 + 0.55 * k) * flicker, 0.85 + 0.25 * k);
          pad.fullStack.hotStageFlash.visible = false;
          pad.tower.qdArm.rotation.y = k * 1.05;
          pad.tower.leftArm.rotation.y = 0.28 + k * 0.14;
          pad.tower.rightArm.rotation.y = -0.28 - k * 0.14;
          cryoVent = true;
          burn = 0.55 + 0.45 * k;
          isFullStackLaunch = true;
        } else if (u < climbEnd) {
          const f = (u - igEnd) / (climbEnd - igEnd);
          altY = 3.6 + Math.pow(f, 2.25) * 240;
          pad.fullStack.root.visible = true;
          pad.fullStack.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.fullStack.root.rotation.set(0, 0, -f * f * 0.22);
          pad.fullStack.booster.cryoFrost.visible = f < 0.32;
          pad.fullStack.booster.plume33.visible = true;
          pad.fullStack.booster.plume33.scale.set(
            1.0 + Math.sin(now * 0.04) * 0.05,
            1.12 * flicker,
            1.0 + Math.cos(now * 0.04) * 0.05,
          );
          pad.fullStack.hotStageFlash.visible = f > 0.78;
          if (pad.fullStack.hotStageFlash.visible) {
            pad.fullStack.hotStageFlash.scale.setScalar(0.95 + Math.sin(now * 0.06) * 0.15);
          }
          pad.tower.qdArm.rotation.y = 1.05;
          pad.tower.leftArm.rotation.y = 0.42;
          pad.tower.rightArm.rotation.y = -0.42;
          burn = 1.0;
          isFullStackLaunch = true;
        } else if (u < resetEnd) {
          const rt = (u - climbEnd) / (resetEnd - climbEnd);
          pad.fullStack.root.visible = false;
          pad.fullStack.booster.plume33.visible = false;
          pad.fullStack.hotStageFlash.visible = false;
          pad.tower.qdArm.rotation.y = 1.05 * (1 - rt);
          pad.tower.leftArm.rotation.y = 0.42 - rt * 0.14;
          pad.tower.rightArm.rotation.y = -0.42 + rt * 0.14;
          activeVisible = false;
        } else {
          altY = 3.6;
          pad.fullStack.root.visible = true;
          pad.fullStack.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.fullStack.root.rotation.set(0, 0, 0);
          pad.fullStack.booster.plume33.visible = false;
          pad.fullStack.hotStageFlash.visible = false;
          pad.fullStack.booster.cryoFrost.visible = true;
          pad.tower.qdArm.rotation.y = 0;
          pad.tower.leftArm.rotation.y = 0.28;
          pad.tower.rightArm.rotation.y = -0.28;
          cryoVent = true;
        }
        padEvent = { kind: 'launch', padName, label: 'FULL STACK LIFTOFF', relDist: Math.round(rel) };
      } else if (choreo === 1) {
        // Super Heavy Booster Chopstick Catch on Mechazilla
        pad.fullStack.root.visible = false;
        pad.ship.root.visible = false;
        pad.booster.plume33.visible = false;
        pad.tower.qdArm.rotation.y = 1.05;

        if (u < 0.24) {
          const f = u / 0.24;
          altY = 128 - f * (128 - 48);
          const bx = pad.tower.padOffsetX + (1 - f) * 7.5;
          const pitch = 0.24 - f * 0.14;
          pad.booster.root.visible = true;
          pad.booster.root.position.set(bx, altY, 0);
          pad.booster.root.rotation.set(0, 0, -pitch);
          pad.booster.plumeLand.visible = true;
          pad.booster.plumeLand.scale.set(0.95, 1.05 * flicker, 0.95);
          pad.booster.sideFlare.scale.setScalar(0.85 * flicker);
          pad.booster.cryoFrost.visible = true;
          pad.tower.leftArm.rotation.y = 0.42;
          pad.tower.rightArm.rotation.y = -0.42;
          burn = 0.72 + 0.28 * f;
        } else if (u < 0.68) {
          const f = (u - 0.24) / 0.44;
          const easeOut = 1 - Math.pow(1 - f, 2.35);
          altY = 48 - easeOut * (48 - 12.2);
          const pitch = 0.1 * (1 - easeOut);
          pad.booster.root.visible = true;
          pad.booster.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.booster.root.rotation.set(0, 0, -pitch);
          pad.booster.plumeLand.visible = true;
          const throttle = f < 0.9 ? 1.0 : Math.max(0.15, (1 - f) / 0.1);
          pad.booster.plumeLand.scale.set(0.82 + throttle * 0.24, (0.55 + throttle * 0.55) * flicker, 0.82 + throttle * 0.24);
          pad.booster.sideFlare.scale.setScalar((0.55 + throttle * 0.55) * flicker);
          pad.booster.cryoFrost.visible = true;
          if (f >= 0.72) {
            const closeT = Math.min(1, (f - 0.72) / 0.28);
            const armAng = 0.42 - closeT * (0.42 - 0.05);
            pad.tower.leftArm.rotation.y = armAng;
            pad.tower.rightArm.rotation.y = -armAng;
          } else {
            pad.tower.leftArm.rotation.y = 0.42;
            pad.tower.rightArm.rotation.y = -0.42;
          }
          burn = throttle;
        } else if (u < 0.92) {
          altY = 12.2;
          pad.booster.root.visible = true;
          pad.booster.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.booster.root.rotation.set(0, 0, 0);
          pad.booster.plumeLand.visible = false;
          pad.booster.cryoFrost.visible = true;
          pad.tower.leftArm.rotation.y = 0.05;
          pad.tower.rightArm.rotation.y = -0.05;
          cryoVent = true;
        } else {
          const rt = (u - 0.92) / 0.08;
          pad.booster.root.visible = false;
          pad.booster.plumeLand.visible = false;
          const armAng = 0.05 + rt * (0.42 - 0.05);
          pad.tower.leftArm.rotation.y = armAng;
          pad.tower.rightArm.rotation.y = -armAng;
          activeVisible = false;
        }
        padEvent = { kind: 'booster_catch', padName, label: 'BOOSTER CATCH', relDist: Math.round(rel) };
      } else {
        // Starship Upper Stage Bellyflop -> Flip -> Chopstick Catch on the SAME Mechazilla Launch Tower
        pad.fullStack.root.visible = false;
        pad.booster.root.visible = false;
        pad.ship.landingLegs.visible = false;
        pad.tower.qdArm.rotation.y = 1.05;

        if (u < 0.28) {
          // Bellyflop descent outboard of the launch tower
          const f = u / 0.28;
          const bx = pad.tower.padOffsetX + 9.2 - f * 2.0;
          altY = 118 - f * (118 - 46);
          pad.ship.root.visible = true;
          pad.ship.root.position.set(bx, altY, 0);
          pad.ship.root.rotation.set(-1.48, 0, 0);
          pad.ship.bellyPlasma.visible = true;
          pad.ship.plumeGroup.visible = false;
          pad.ship.fwdFlapL.rotation.y = 0.32;
          pad.ship.fwdFlapR.rotation.y = -0.32;
          pad.ship.aftFlapL.rotation.y = 0.28;
          pad.ship.aftFlapR.rotation.y = -0.28;
          pad.tower.leftArm.rotation.y = 0.42;
          pad.tower.rightArm.rotation.y = -0.42;
        } else if (u < 0.50) {
          // Iconic 3-Raptor Flip Maneuver beside open chopsticks
          const t = (u - 0.28) / 0.22;
          const ease = 1 - Math.pow(1 - t, 2.2);
          const bx = pad.tower.padOffsetX + 7.2 - ease * 4.2;
          altY = 46 - ease * (46 - 29.5);
          let rx: number;
          if (t <= 0.78) {
            const s = t / 0.78;
            rx = -1.48 + (1.48 + 0.12) * (1 - Math.pow(1 - s, 2.2));
          } else {
            const r = (t - 0.78) / 0.22;
            rx = 0.12 * (1 - r * r * (3 - 2 * r));
          }
          pad.ship.root.visible = true;
          pad.ship.root.position.set(bx, altY, 0);
          pad.ship.root.rotation.set(rx, 0, 0);
          pad.ship.bellyPlasma.visible = false;
          pad.ship.plumeGroup.visible = true;
          pad.ship.plumeGroup.scale.set(1.05, 1.12 * flicker, 1.05);
          pad.ship.sideFlare.scale.setScalar(0.95 * flicker);
          const tuck = 1 - Math.min(1, t * 1.4);
          pad.ship.fwdFlapL.rotation.y = 0.05 + 0.27 * tuck;
          pad.ship.fwdFlapR.rotation.y = -0.05 - 0.27 * tuck;
          pad.ship.aftFlapL.rotation.y = 0.05 + 0.23 * tuck;
          pad.ship.aftFlapR.rotation.y = -0.05 - 0.23 * tuck;
          pad.tower.leftArm.rotation.y = 0.42;
          pad.tower.rightArm.rotation.y = -0.42;
          burn = 1.0;
        } else if (u < 0.72) {
          // Lateral translation cleanly between open chopsticks -> settle forward pins at y = 22.6 + 14.3 = 36.9 m
          const f = (u - 0.5) / 0.22;
          const easeOut = 1 - Math.pow(1 - f, 2.35);
          const bx = pad.tower.padOffsetX + 3.0 * (1 - easeOut);
          altY = 29.5 - easeOut * (29.5 - 22.6);
          const rz = -0.09 * (1 - easeOut);
          const throttle = f < 0.88 ? 1.0 : Math.max(0.15, (1 - f) / 0.12);
          pad.ship.root.visible = true;
          pad.ship.root.position.set(bx, altY, 0);
          pad.ship.root.rotation.set(0, 0, rz);
          pad.ship.bellyPlasma.visible = false;
          pad.ship.plumeGroup.visible = true;
          pad.ship.plumeGroup.scale.set(0.82 + throttle * 0.22, (0.52 + throttle * 0.52) * flicker, 0.82 + throttle * 0.22);
          pad.ship.sideFlare.scale.setScalar((0.5 + throttle * 0.5) * flicker);
          pad.ship.fwdFlapL.rotation.y = 0.05;
          pad.ship.fwdFlapR.rotation.y = -0.05;
          pad.ship.aftFlapL.rotation.y = 0.05;
          pad.ship.aftFlapR.rotation.y = -0.05;
          if (f >= 0.68) {
            const closeT = Math.min(1, (f - 0.68) / 0.32);
            const armAng = 0.42 - closeT * (0.42 - 0.05);
            pad.tower.leftArm.rotation.y = armAng;
            pad.tower.rightArm.rotation.y = -armAng;
          } else {
            pad.tower.leftArm.rotation.y = 0.42;
            pad.tower.rightArm.rotation.y = -0.42;
          }
          burn = throttle;
        } else if (u < 0.92) {
          // Caught and suspended upright inside Mechazilla chopsticks
          altY = 22.6;
          pad.ship.root.visible = true;
          pad.ship.root.position.set(pad.tower.padOffsetX, altY, 0);
          pad.ship.root.rotation.set(0, 0, 0);
          pad.ship.bellyPlasma.visible = false;
          pad.ship.plumeGroup.visible = false;
          pad.ship.fwdFlapL.rotation.y = 0.05;
          pad.ship.fwdFlapR.rotation.y = -0.05;
          pad.ship.aftFlapL.rotation.y = 0.05;
          pad.ship.aftFlapR.rotation.y = -0.05;
          pad.tower.leftArm.rotation.y = 0.05;
          pad.tower.rightArm.rotation.y = -0.05;
          cryoVent = true;
        } else {
          // Reset arms open before next cycle
          const rt = (u - 0.92) / 0.08;
          pad.ship.root.visible = false;
          pad.ship.bellyPlasma.visible = false;
          pad.ship.plumeGroup.visible = false;
          const armAng = 0.05 + rt * (0.42 - 0.05);
          pad.tower.leftArm.rotation.y = armAng;
          pad.tower.rightArm.rotation.y = -armAng;
          activeVisible = false;
        }
        padEvent = { kind: 'ship_land', padName, label: 'SHIP CATCH', relDist: Math.round(rel) };
      }

      if (activeVisible && rel >= 18 && rel <= 175) {
        if (!closestEvent || rel < closestEvent.relDist) {
          closestEvent = padEvent;
        }
      }

      if (isFullStackLaunch && burn > 0.25 && altY < 105 && rel > -18 && rel < 155) {
        const distFactor = Math.max(0, 1 - Math.abs(rel - 38) / 118);
        const altFactor = Math.max(0, 1 - Math.max(0, altY - 3.6) / 95);
        maxFullStackRumble = Math.max(maxFullStackRumble, burn * distFactor * altFactor);
      }

      const proximityGlow = burn * Math.max(0, 1 - Math.max(0, altY - 8) / 72);
      const glowMat = pad.padGlow.material as THREE.SpriteMaterial;
      glowMat.opacity = 0.16 + proximityGlow * 0.76;
      const gs = 15 + proximityGlow * 26;
      pad.padGlow.scale.set(gs, gs, 1);
      pad.padGlow.position.set(glowLocalX, Math.min(28, Math.max(3.8, altY)), 0);
      if (isLeft && rel > 10 && rel < 220) {
        maxGlow = Math.max(maxGlow, proximityGlow);
      }

      // Soft steam / deluge / landing dust & methalox cryo vapor clouds
      const spawnVapor = (burn > 0.28 && altY < 42) || cryoVent;
      if (spawnVapor && rel > 20 && rel < 155 && Math.random() < (burn > 0.28 ? 0.3 : 0.14)) {
        const vx = (isLeft ? -1 : 1) * (1.5 + Math.random() * 2.5);
        this.spawnParticle(
          vaporWorldX + (Math.random() - 0.5) * 2.6,
          1.2 + Math.random() * 2.2,
          Z(rel) + (Math.random() - 0.5) * 2.6,
          vx,
          2.2 + Math.random() * 3.4,
          (Math.random() - 0.5) * 2.2,
          0.95,
          2.2,
          7.8,
          burn > 0.28 ? 0.34 : 0.22,
          burn > 0.28 ? (choreo === 2 ? '#e2d4f0' : '#e6d8ff') : '#cfe7ff',
          false,
        );
      }
    }
    this.activeStarbaseEvent = closestEvent;
    this.launchRumbleTarget = maxFullStackRumble;
    this.oceanMat.uniforms.uLaunchGlow.value = maxGlow;
  }

  private updateSigns(state: Run): void {
    const dist = state.player.dist;
    const starbase = this.biome === 'starbase';
    for (let i = 0; i < this.gantries.length; i++) {
      const g = this.gantries[i];
      const s = state.signs[i];
      if (!s) {
        g.group.visible = false;
        continue;
      }
      g.group.visible = true;
      g.group.position.set(0, 0, Z(s.z - dist));
      g.panelL.material = this.getSignMat(starbase, s.textIndex);
      g.panelR.material = this.getSignMat(starbase, s.textIndex2);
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

  private trafficFor(i: number, type: VehicleType, variant: number): THREE.Group {
    const { key, group } = this.getTrafficTemplate(type, variant);
    const existing = this.trafficPool[i];
    if (existing && existing.key === key) {
      existing.group.visible = true;
      return existing.group;
    }
    if (existing) {
      this.scene.remove(existing.group);
    }
    const clone = group.clone();
    this.scene.add(clone);
    this.trafficPool[i] = { key, group: clone };
    return clone;
  }

  private boltFor(i: number): THREE.Group {
    if (!this.boltMeshes[i]) {
      const g = this.boltTemplate.clone();
      this.scene.add(g);
      this.boltMeshes[i] = g;
    }
    this.boltMeshes[i].visible = true;
    return this.boltMeshes[i];
  }

  private discFor(i: number): THREE.Group {
    if (!this.discMeshes[i]) {
      const g = this.getDisc2xTemplate().clone();
      this.scene.add(g);
      this.discMeshes[i] = g;
    }
    this.discMeshes[i].visible = true;
    return this.discMeshes[i];
  }

  private airCanisterFor(i: number): THREE.Group {
    if (!this.airCanisterMeshes[i]) {
      const g = this.getAirCanisterTemplate().clone();
      this.scene.add(g);
      this.airCanisterMeshes[i] = g;
    }
    this.airCanisterMeshes[i].visible = true;
    return this.airCanisterMeshes[i];
  }

  private orbitalRingFor(i: number): THREE.Group {
    if (!this.orbitalRingMeshes[i]) {
      const g = this.getOrbitalRingTemplate().clone();
      this.scene.add(g);
      this.orbitalRingMeshes[i] = g;
    }
    this.orbitalRingMeshes[i].visible = true;
    return this.orbitalRingMeshes[i];
  }

  private hasVehicleBehindPickup(vehicles: Run['vehicles'], lane: number, z: number): boolean {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v.flying && v.lane === lane && v.z > z && v.z - z < 38) return true;
    }
    return false;
  }

  private powerupFor(i: number, kind: PowerupKind): THREE.Group {
    const existing = this.powerupPool[i];
    if (existing && existing.kind === kind) {
      existing.group.visible = true;
      return existing.group;
    }
    if (existing) {
      this.scene.remove(existing.group);
    }
    let tmpl = this.powerupTemplates[kind];
    if (!tmpl) {
      tmpl = buildPowerupMesh(kind);
      this.powerupTemplates[kind] = tmpl;
    }
    const clone = tmpl.clone();
    this.scene.add(clone);
    this.powerupPool[i] = { kind, group: clone };
    return clone;
  }

  private updateTraffic(state: Run): void {
    const dist = state.player.dist;
    const night = this.nightMode;
    let n = 0;
    let tailN = 0;
    let headN = 0;
    for (const v of state.vehicles) {
      const rel = v.z - dist;
      if (rel > this.viewDist) continue;
      const spec = VEHICLE[v.type];
      const mesh = this.trafficFor(n, v.type, v.variant);
      const isRidden = state.player.ridingStarshipId >= 0 && state.player.ridingStarshipId === v.id;
      const bob = v.flying && !isRidden ? Math.sin(rel * 0.25 + v.id) * 0.14 : 0;
      mesh.position.set(v.x, v.y + bob, Z(rel));
      if (v.type === 'starship') {
        mesh.rotation.x = isRidden ? 0.04 : 0.14 + Math.sin(rel * 0.1 + v.id) * 0.03;
        mesh.rotation.z = isRidden ? Math.sin(rel * 0.14 + v.id) * 0.025 : Math.sin(rel * 0.14 + v.id) * 0.09;
      } else {
        mesh.rotation.x = 0;
        mesh.rotation.z = v.flying ? Math.sin(rel * 0.18 + v.id) * 0.05 : 0;
      }

      const sh = this.shadowFor(this.trafficShadows, n);
      sh.visible = true;
      const fade = v.flying ? 0.55 : 1;
      sh.scale.set(spec.w * 1.2 * fade, 1, spec.d * 1.04 * fade);
      sh.position.set(v.x, 0.025, Z(rel));

      if (night && !v.flying && rel > -2 && rel < 82 && tailN < this.trafficTailGlows.length) {
        const tg = this.trafficTailGlows[tailN++];
        tg.visible = true;
        tg.position.set(v.x, Math.min(1.12, spec.h * 0.44), Z(rel - spec.d * 0.52));
        tg.scale.set(spec.w * 1.22, 0.56, 1);
      }
      if (night && !v.flying && rel > -4 && rel < 78 && headN < this.trafficHeadGlows.length) {
        const hg = this.trafficHeadGlows[headN++];
        hg.visible = true;
        hg.position.set(v.x, 0.04, Z(rel + spec.d * 0.5 + 7.8));
      }
      n++;
    }
    for (let i = n; i < this.trafficPool.length; i++) {
      this.trafficPool[i].group.visible = false;
    }
    for (let i = n; i < this.trafficShadows.length; i++) {
      this.trafficShadows[i].visible = false;
    }
    for (let i = tailN; i < this.trafficTailGlows.length; i++) {
      this.trafficTailGlows[i].visible = false;
    }
    for (let i = headN; i < this.trafficHeadGlows.length; i++) {
      this.trafficHeadGlows[i].visible = false;
    }
  }

  private updatePickups(state: Run, now: number): void {
    const dist = state.player.dist;
    let n = 0;
    for (const b of state.bolts) {
      const rel = b.z - dist;
      if (rel > this.viewDist * 0.85) continue;
      const mesh = this.boltFor(n++);
      mesh.position.set(b.x, b.y + Math.sin(now * 0.004 + b.z) * 0.12, Z(rel));
      mesh.rotation.y = now * 0.0032 + b.z * 0.18;
    }
    for (let i = n; i < this.boltMeshes.length; i++) {
      this.boltMeshes[i].visible = false;
    }

    n = 0;
    for (const d of state.discs) {
      const rel = d.z - dist;
      if (rel > this.viewDist) continue;
      const mesh = this.discFor(n);
      mesh.position.set(d.x, d.y + Math.sin(now * 0.003) * 0.24, Z(rel));
      mesh.rotation.y = Math.sin(now * 0.0024 + d.id) * 0.42;
      const beacon = mesh.getObjectByName('groundBeacon');
      if (beacon) beacon.position.y = -(mesh.position.y - 0.05);

      if (!this.discGlows[n]) {
        this.discGlows[n] = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.discGlowTex,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
          }),
        );
        this.scene.add(this.discGlows[n]);
      }
      const gl = this.discGlows[n];
      gl.visible = true;
      gl.scale.set(2.4, 2.4, 1);
      gl.material.opacity = this.hasVehicleBehindPickup(state.vehicles, d.lane, d.z) ? 0.07 : 0.28;
      gl.position.copy(mesh.position).z += 0.2;
      n++;
    }
    for (let i = n; i < this.discMeshes.length; i++) {
      this.discMeshes[i].visible = false;
      this.discGlows[i].visible = false;
    }

    // Subway-Surfers powerup pickups
    n = 0;
    for (const pu of state.powerups) {
      const rel = pu.z - dist;
      if (rel > this.viewDist) continue;
      const mesh = this.powerupFor(n, pu.kind);
      mesh.position.set(pu.x, pu.y + Math.sin(now * 0.0038 + pu.z * 0.2) * 0.2, Z(rel));
      const beacon = mesh.getObjectByName('groundBeacon');
      if (beacon) beacon.position.y = -(mesh.position.y - 0.05);
      const spin = mesh.getObjectByName('spin');
      if (spin) spin.rotation.y = now * 0.0026 + pu.id;
      const ring = mesh.getObjectByName('ring');
      if (ring) {
        ring.rotation.x = Math.sin(now * 0.0022 + pu.id) * 0.45;
        ring.rotation.y = now * 0.0018;
      }

      if (!this.powerupGlows[n]) {
        this.powerupGlows[n] = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTex,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
          }),
        );
        this.scene.add(this.powerupGlows[n]);
      }
      const gl = this.powerupGlows[n];
      gl.material.color.set(POWERUP_COLORS[pu.kind]);
      gl.material.opacity = this.hasVehicleBehindPickup(state.vehicles, pu.lane, pu.z) ? 0.07 : 0.24;
      gl.visible = true;
      const s = 1.85 + Math.sin(now * 0.006 + pu.id) * 0.14;
      gl.scale.set(s, s, 1);
      gl.position.copy(mesh.position).z += 0.15;
      n++;
    }
    for (let i = n; i < this.powerupPool.length; i++) {
      this.powerupPool[i].group.visible = false;
    }
    for (let i = n; i < this.powerupGlows.length; i++) {
      this.powerupGlows[i].visible = false;
    }

    // Pressurized SpaceX COPV Cold-Gas Air Canister refills
    n = 0;
    for (const c of state.airCanisters) {
      const rel = c.z - dist;
      if (rel > this.viewDist) continue;
      const mesh = this.airCanisterFor(n);
      mesh.position.set(c.x, c.y + Math.sin(now * 0.0042 + c.z * 0.18) * 0.18, Z(rel));
      const beacon = mesh.getObjectByName('groundBeacon');
      if (beacon) beacon.position.y = -(mesh.position.y - 0.05);
      const spin = mesh.getObjectByName('spin');
      if (spin) spin.rotation.y = now * 0.0028 + c.id;
      const ring = mesh.getObjectByName('ring');
      if (ring) {
        ring.rotation.x = Math.sin(now * 0.0024 + c.id) * 0.45;
        ring.rotation.y = now * 0.002;
      }

      if (!this.airCanisterGlows[n]) {
        this.airCanisterGlows[n] = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTex,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
          }),
        );
        this.scene.add(this.airCanisterGlows[n]);
      }
      const gl = this.airCanisterGlows[n];
      gl.material.color.set('#38bdf8');
      gl.material.opacity = this.hasVehicleBehindPickup(state.vehicles, c.lane, c.z) ? 0.07 : 0.24;
      gl.visible = true;
      const s = 1.75 + Math.sin(now * 0.006 + c.id) * 0.12;
      gl.scale.set(s, s, 1);
      gl.position.copy(mesh.position).z += 0.15;
      n++;
    }
    for (let i = n; i < this.airCanisterMeshes.length; i++) {
      this.airCanisterMeshes[i].visible = false;
    }
    for (let i = n; i < this.airCanisterGlows.length; i++) {
      this.airCanisterGlows[i].visible = false;
    }
  }

  private updateOrbitalRings(state: Run, now: number): void {
    const dist = state.player.dist;
    let n = 0;
    for (const ring of state.rings) {
      const rel = ring.z - dist;
      if (rel > this.viewDist || rel < -25) continue;
      const mesh = this.orbitalRingFor(n++);
      mesh.position.set(ring.x, ring.y + Math.sin(now * 0.0028 + ring.id) * 0.16, Z(rel));
      const inner = mesh.getObjectByName('innerSpin');
      if (inner) inner.rotation.z = now * 0.0022 + ring.id;
    }
    for (let i = n; i < this.orbitalRingMeshes.length; i++) {
      this.orbitalRingMeshes[i].visible = false;
    }
  }

  private updatePlayer(state: Run, now: number, isMenu: boolean): void {
    const p = state.player;
    const isDead = state.state === 'dead';
    const isRolling = p.rollT > 0 && !isDead;
    const rollProgress = isRolling ? Math.max(0, Math.min(1, 1 - p.rollT / ROLL.duration)) : 0;
    const jetOn = state.powers.jetpack > 0 && !isDead && !isMenu;
    const hoverOn = state.powers.hoverboard > 0 && !isDead && !isMenu;
    const magnetOn = state.powers.magnet > 0 && !isDead && !isMenu;
    const sneakersOn = state.powers.sneakers > 0 && !isDead && !isMenu;
    const flamesOn = !isMenu && !isDead && (p.thrusting || state.accelerating || isRolling || jetOn || p.y > 0.25);

    const bob = p.grounded && !isMenu && !isDead ? Math.sin(now * 0.022) * 0.008 : 0;
    const hoverLift = hoverOn ? 0.2 + Math.sin(now * 0.008) * 0.04 : 0;
    const corkX = isRolling ? Math.sin(rollProgress * Math.PI * 2) * 0.36 * -p.rollDir : 0;
    const drawX = p.x + corkX;
    const drawY = Math.max(0, p.y + p.suspOffset + hoverLift + bob);
    this.playerCar.root.position.set(drawX, drawY, Z(0));

    // Wheel rotation & front wheel steering angle (cached wheel spins)
    const wheelAngle = isMenu ? 0 : -p.wheelSpin;
    for (let i = 0; i < this.wheelSpins.length; i++) {
      this.wheelSpins[i].rotation.x = wheelAngle;
    }
    for (const fw of this.playerCar.frontWheels) {
      fw.rotation.y = p.steerAngle;
    }

    // HDR taillight brightness flare during acceleration
    const tailMat = this.playerCar.tailBar.material as THREE.MeshBasicMaterial;
    const tailGlow = 2.3 + p.boostBlend * 1.1;
    tailMat.color.setRGB(tailGlow, 0.08, 0.1, THREE.LinearSRGBColorSpace);

    if (isDead) {
      const k = Math.min(1, state.deathT / 0.75);
      this.playerRollPivot.rotation.set(
        -k * 2.4,
        k * 0.45 * (p.rollDir || 1),
        -p.rollAngle,
      );
      this.playerCar.rollTrails.visible = false;
    } else {
      const pitch = p.bodyPitch + (isRolling ? Math.sin(rollProgress * Math.PI) * 0.24 : 0);
      const yaw = -p.tilt * 0.14 + (isRolling ? Math.sin(rollProgress * Math.PI) * 0.12 * -p.rollDir : 0);
      this.playerRollPivot.rotation.set(pitch, yaw, -p.rollAngle - p.bodyRoll);
      this.playerCar.rollTrails.visible = isRolling;
      if (isRolling) {
        const sTrail = 0.75 + Math.sin(rollProgress * Math.PI) * 0.65;
        this.playerCar.rollTrails.scale.set(1, 1, sTrail);
      }
    }

    // Powerup attachments
    this.playerCar.jetpack.visible = jetOn;
    if (jetOn) {
      const jf = 0.92 + Math.sin(now * 0.06) * 0.18;
      this.playerCar.jetFlames.scale.set(1, 1, jf);
    }
    this.playerCar.hoverboard.visible = hoverOn;
    this.playerCar.magnet.visible = magnetOn;
    if (magnetOn) {
      this.playerCar.magnet.rotation.y = now * 0.004;
      this.playerCar.magnet.position.y = 1.42 + Math.sin(now * 0.008) * 0.05;
    }
    this.playerCar.sneakers.visible = sneakersOn;
    if (sneakersOn) {
      const sp = 1 + Math.sin(now * 0.014) * 0.08;
      this.playerCar.sneakers.scale.set(1, sp, 1);
    }

    // Energy shield for invuln (never blinks car off)
    this.playerCar.root.visible = true;
    const shieldOn = state.invuln > 0 && !isMenu && !isDead;
    this.playerCar.shield.visible = shieldOn;
    if (shieldOn) {
      this.playerCar.shield.rotation.y = now * 0.0022;
      const shMat = this.playerCar.shield.material as THREE.MeshBasicMaterial;
      shMat.opacity = 0.09 + Math.sin(now * 0.012) * 0.035;
    }

    // Rear cold-gas plumes + downward hover jets
    this.playerCar.flames.visible = flamesOn;
    if (flamesOn) {
      const flicker = 0.88 + Math.sin(now * 0.055) * 0.16;
      const zScale = jetOn ? 1.35 : state.accelerating ? 1.25 : p.thrusting ? 1.08 : isRolling ? 0.96 : 0.68;
      this.playerCar.flames.scale.set(1, 1, zScale * flicker);
    }
    const hoverJetsOn = !isMenu && !isDead && (p.thrusting || jetOn);
    this.hoverJets.visible = hoverJetsOn;
    if (hoverJetsOn) {
      const hf = 0.85 + Math.sin(now * 0.07) * 0.18;
      this.hoverJets.scale.set(1, hf, 1);
    }

    // Shadow shrinks + fades with altitude: makes the hop arc readable.
    const kShadow = Math.max(0.22, 1 - drawY / 14);
    this.carShadow.scale.set(PLAYER.width * 1.2 * kShadow, 1, PLAYER.depth * 0.98 * kShadow);
    this.carShadow.position.set(drawX, 0.03, Z(0));

    this.thrustGlow.visible = flamesOn;
    if (flamesOn) {
      const s = (state.accelerating || jetOn ? 1.35 : 1.05) + Math.sin(now * 0.05) * 0.12;
      this.thrustGlow.scale.set(s * 1.2, s * 0.48, 1);
      this.thrustGlow.position.set(drawX, Math.max(0.18, drawY + 0.25), Z(-PLAYER.depth / 2 - 1.35));
    }

    // Zero-postprocess red LED bar halo & road-projected night/dusk headlights
    this.tailBarGlow.visible = !isDead;
    if (!isDead) {
      this.tailBarGlow.scale.set(2.3 + p.boostBlend * 0.75, 0.42 + p.boostBlend * 0.14, 1);
      this.tailGlowMat.opacity = isMenu ? 0.55 : 0.68 + p.boostBlend * 0.28;
    }
    const baseBeam = this.nightMode ? 0.58 : this.biome === 'starbase' ? 0.24 : 0;
    const beamOpacity = isDead ? 0 : baseBeam * Math.max(0, 1 - drawY / 6);
    this.headlightBeam.visible = beamOpacity > 0.02;
    if (this.headlightBeam.visible) {
      this.headlightMat.opacity = beamOpacity;
      this.headlightBeam.position.set(drawX, 0.045, Z(13.2));
    }

    const dropAlpha = !isMenu && !isDead && drawY > 1.3 ? Math.min(0.68, 0.18 + (drawY - 1.3) * 0.08) : 0;
    this.altitudeDropBeam.visible = dropAlpha > 0.01;
    this.landingReticle.visible = dropAlpha > 0.01;
    if (dropAlpha > 0.01) {
      this.dropBeamMat.opacity = dropAlpha;
      this.landingReticleMat.opacity = dropAlpha;
      const leadZ = drawY > 4.0 ? Math.min(14.5, (drawY - 4.0) * 1.05) : 0;
      const dy = Math.max(0.01, drawY - 0.045);
      const len = Math.hypot(dy, leadZ);
      this.altitudeDropBeam.scale.set(1, len, 1);
      this.altitudeDropBeam.position.set(drawX, 0.045 + dy * 0.5, Z(leadZ * 0.5));
      this.altitudeDropBeam.rotation.x = Math.atan2(leadZ, dy);
      const retPulse = 1 + Math.sin(now * 0.008) * 0.04;
      this.landingReticle.scale.set(retPulse, 1, retPulse);
      this.landingReticle.position.set(drawX, 0.045, Z(leadZ));
    }
  }

  private spawnStuntSparkBurst(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      this.spawnParticle(
        x + Math.cos(ang) * 0.35,
        y,
        0,
        Math.cos(ang) * 3.6,
        2.4 + Math.random() * 2.2,
        Math.sin(ang) * 2.4,
        0.36,
        0.24,
        0.82,
        0.86,
        i % 2 === 0 ? '#fbbf24' : '#38bdf8',
        true,
      );
    }
  }

  private updateParticles(state: Run, dt: number, isMenu: boolean): void {
    const p = state.player;
    const isDead = state.state === 'dead';
    const jetOn = state.powers.jetpack > 0;

    // Detect run reset
    if (state.landEventCount < this.prevLandCount) this.prevLandCount = state.landEventCount;
    if (state.hoverboardBreakCount < this.prevBreakCount) this.prevBreakCount = state.hoverboardBreakCount;
    if (state.powerupEventCount < this.prevPowerupCount) this.prevPowerupCount = state.powerupEventCount;
    if (state.airRefillEventCount < this.prevAirRefillCount) this.prevAirRefillCount = state.airRefillEventCount;
    if (state.nearMissCount < this.prevNearMissCount) this.prevNearMissCount = state.nearMissCount;
    if (state.ringEventCount < this.prevRingCount) this.prevRingCount = state.ringEventCount;
    if (state.roofBounceEventCount < this.prevRoofBounceCount) this.prevRoofBounceCount = state.roofBounceEventCount;
    if (state.gantryVaultEventCount < this.prevGantryVaultCount) this.prevGantryVaultCount = state.gantryVaultEventCount;

    if (state.ringEventCount > this.prevRingCount) {
      this.prevRingCount = state.ringEventCount;
      this.nearMissFov = Math.max(this.nearMissFov, 2.8);
      this.camShake = Math.max(this.camShake, 0.16);
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        this.spawnParticle(
          p.x + Math.cos(ang) * 0.9,
          p.y + 0.6 + Math.sin(ang) * 0.7,
          0,
          Math.cos(ang) * 5.2,
          Math.sin(ang) * 3.8 + 0.8,
          2.5 + Math.random() * 2.0,
          0.44,
          0.34,
          1.15,
          0.88,
          i % 2 === 0 ? '#38bdf8' : '#D95338',
          true,
        );
      }
    }

    if (state.roofBounceEventCount > this.prevRoofBounceCount) {
      this.prevRoofBounceCount = state.roofBounceEventCount;
      this.camShake = Math.max(this.camShake, 0.14);
      this.spawnStuntSparkBurst(p.x, p.y + 0.35);
    }

    if (state.gantryVaultEventCount > this.prevGantryVaultCount) {
      this.prevGantryVaultCount = state.gantryVaultEventCount;
      this.spawnStuntSparkBurst(p.x, p.y + 0.5);
    }

    if (state.airRefillEventCount > this.prevAirRefillCount) {
      this.prevAirRefillCount = state.airRefillEventCount;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        this.spawnParticle(
          p.x,
          p.y + 0.65,
          0,
          Math.cos(ang) * 4.2,
          1.4 + Math.random() * 2.2,
          Math.sin(ang) * 2.6,
          0.38,
          0.32,
          1.0,
          0.78,
          i % 2 === 0 ? '#38bdf8' : '#e0f2fe',
          true,
        );
      }
    }

    if (state.nearMissCount > this.prevNearMissCount) {
      this.prevNearMissCount = state.nearMissCount;
      this.nearMissFov = 2.4;
      const sx = p.x + (state.nearMissPan > 0 ? 1.15 : -1.15);
      for (let i = 0; i < 6; i++) {
        this.spawnParticle(
          sx + (Math.random() - 0.5) * 0.25,
          p.y + 0.5 + (Math.random() - 0.3) * 0.4,
          0.35 + Math.random() * 0.5,
          (state.nearMissPan > 0 ? -1.4 : 1.4) + (Math.random() - 0.5) * 1.4,
          1.2 + Math.random() * 1.8,
          3.2 + Math.random() * 2.2,
          0.34,
          0.26,
          0.95,
          0.9,
          i % 2 === 0 ? '#7dd3fc' : '#ffd166',
          true,
        );
      }
    }

    // One-shot particle bursts & camera shake triggers
    if (state.state === 'dead' && this.prevState === 'running') {
      this.camShake = Math.max(this.camShake, 0.42);
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        this.spawnParticle(
          p.x + Math.cos(ang) * 0.6,
          p.y + 0.6,
          0,
          Math.cos(ang) * 5,
          2 + Math.random() * 4,
          Math.sin(ang) * 3,
          0.55,
          0.45,
          1.4,
          0.6,
          i % 2 === 0 ? '#ff7a33' : '#9aa2b0',
          i % 2 === 0,
        );
      }
    }
    this.prevState = state.state;

    if (state.lastRampVehicleId !== this.prevRampId && state.lastRampVehicleId >= 0) {
      this.prevRampId = state.lastRampVehicleId;
      this.camShake = Math.max(this.camShake, 0.22);
    } else if (state.lastRampVehicleId < 0) {
      this.prevRampId = -1;
    }

    if (state.nearMissFlash > 0.3) {
      this.camShake = Math.max(this.camShake, 0.14);
    }

    if (state.landEventCount > this.prevLandCount) {
      this.prevLandCount = state.landEventCount;
      this.camShake = Math.max(this.camShake, 0.12);
      for (const sx of [-0.9, 0.9]) {
        for (let k = 0; k < 3; k++) {
          this.spawnParticle(
            p.x + sx + (Math.random() - 0.5) * 0.3,
            0.18,
            1.2 + Math.random() * 0.4,
            sx * (1.2 + Math.random() * 1.4),
            0.6 + Math.random() * 1.0,
            2 + Math.random() * 2,
            0.38,
            0.35,
            1.15,
            0.42,
            '#dfc4a8',
          );
        }
      }
    }

    if (state.hoverboardBreakCount > this.prevBreakCount) {
      this.prevBreakCount = state.hoverboardBreakCount;
      this.camShake = Math.max(this.camShake, 0.35);
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2;
        this.spawnParticle(
          p.x,
          p.y + 0.4,
          0.3,
          Math.cos(ang) * 6,
          1.5 + Math.random() * 4,
          Math.sin(ang) * 4,
          0.48,
          0.4,
          1.2,
          0.85,
          i % 2 === 0 ? '#22d3ee' : '#ff3d7f',
          true,
        );
      }
    }

    if (state.powerupEventCount > this.prevPowerupCount) {
      this.prevPowerupCount = state.powerupEventCount;
      const kind = state.powerupBanner?.kind;
      const col = kind && kind !== 'hoverboard_break' ? POWERUP_COLORS[kind] : '#38e8ff';
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        this.spawnParticle(
          p.x,
          p.y + 0.7,
          0,
          Math.cos(ang) * 4.5,
          1.2 + Math.random() * 2.5,
          Math.sin(ang) * 3,
          0.42,
          0.35,
          1.05,
          0.75,
          col,
          true,
        );
      }
    }

    // Continuous cold-gas vapor / jetpack smoke during flight
    this.vaporCooldown -= dt;
    if (!isMenu && !isDead && (p.thrusting || jetOn) && this.vaporCooldown <= 0) {
      this.vaporCooldown = 0.03;
      const col = jetOn ? '#ffba7a' : '#dcefff';
      for (const sx of [-0.36, 0.36]) {
        this.spawnParticle(
          p.x + sx + (Math.random() - 0.5) * 0.16,
          p.y + (jetOn ? 0.95 : 0.3),
          2.2,
          sx * 0.9 + (Math.random() - 0.5) * 0.6,
          -0.8 - Math.random() * 1.4,
          3.5,
          0.36,
          0.35,
          1.35,
          jetOn ? 0.55 : 0.42,
          col,
          false,
        );
      }
    }

    // Metallic sparks + cryo slipstream mist while Starship Surfing atop stainless hull
    this.surfSparkCooldown -= dt;
    if (!isMenu && !isDead && state.starshipSurfActive && this.surfSparkCooldown <= 0) {
      this.surfSparkCooldown = 0.04;
      for (const sx of [-0.74, 0.74]) {
        this.spawnParticle(
          p.x + sx,
          p.y + 0.14,
          1.35,
          sx * (0.9 + Math.random() * 0.8),
          0.9 + Math.random() * 1.4,
          3.8,
          0.32,
          0.24,
          0.8,
          0.85,
          Math.random() < 0.55 ? '#fbbf24' : '#7dd3fc',
          true,
        );
      }
    }

    // Subtle aero slipstream wisps peeling past Roadster front fenders when drafting behind traffic
    this.draftCooldown -= dt;
    if (!isMenu && !isDead && state.draftActive && this.draftCooldown <= 0) {
      this.draftCooldown = 0.065;
      for (const sx of [-0.95, 0.95]) {
        this.spawnParticle(
          p.x + sx,
          p.y + 0.55,
          -1.6,
          sx * 0.45,
          0.18 + Math.random() * 0.25,
          5.5,
          0.28,
          0.18,
          0.62,
          0.42,
          '#bae6fd',
          true,
        );
      }
    }

    // Subtle radial inward shimmer streaks while Coin Magnet is active
    this.magnetShimmerCooldown -= dt;
    if (!isMenu && !isDead && state.powers.magnet > 0 && this.magnetShimmerCooldown <= 0) {
      this.magnetShimmerCooldown = 0.08;
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.6 + Math.random() * 1.4;
      const sx = Math.cos(ang) * rad;
      const sy = Math.sin(ang) * 0.9 + 0.5;
      this.spawnParticle(
        p.x + sx,
        p.y + sy,
        (Math.random() - 0.5) * 1.4,
        -sx * 2.8,
        (0.9 - sy) * 2.6,
        0,
        0.28,
        0.24,
        0.08,
        0.45,
        Math.random() < 0.5 ? '#fca5a5' : '#93c5fd',
        true,
      );
    }

    const travelSpeed = isMenu ? 0 : state.effectiveSpeed;
    const stepPool = (pool: Particle[]) => {
      for (let i = 0; i < pool.length; i++) {
        const pt = pool[i];
        if (!pt.active) continue;
        pt.age += dt;
        if (pt.age >= pt.life) {
          pt.active = false;
          pt.sprite.visible = false;
          continue;
        }
        const u = pt.age / pt.life;
        pt.x += pt.vx * dt;
        pt.y = Math.max(0.05, pt.y + pt.vy * dt);
        pt.z += (travelSpeed * 0.45 + pt.vz) * dt;
        pt.sprite.position.set(pt.x, pt.y, pt.z);
        const sz = pt.size0 + (pt.size1 - pt.size0) * u;
        pt.sprite.scale.set(sz, sz, 1);
        pt.mat.opacity = pt.alpha0 * (1 - u) * (1 - u);
      }
    };
    stepPool(this.smokeParticles);
    stepPool(this.glowParticles);
  }

  private updateSpeedLines(state: Run, dt: number, isMenu: boolean): void {
    const p = state.player;
    const rollActive = p.rollT > 0 ? 0.9 : 0;
    const accelActive = state.accelerating ? 0.75 : 0;
    const jetActive = state.powers.jetpack > 0 ? 0.85 : 0;
    const flyActive = p.thrusting ? 0.55 : 0;
    const overdriveActive = state.overdriveBlend * 0.65;
    const speedFactor = Math.max(0, (state.speed - 34) / 28) * 0.35;
    const intensity =
      isMenu || state.state === 'dead'
        ? 0
        : Math.min(1, accelActive + jetActive + flyActive + rollActive + overdriveActive + speedFactor);

    this.speedLinesGroup.visible = intensity > 0.03;
    if (!this.speedLinesGroup.visible) return;

    this.speedLineMat.opacity = 0.42 * intensity;
    this.speedLinesGroup.position.set(p.x * 0.65, p.y * 0.72, 0);
    const v = (state.effectiveSpeed + 26) * dt;
    for (const s of this.speedStreaks) {
      s.z += v * s.speedMult;
      if (s.z > 6) s.z = -42 - (s.z % 6);
      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.scale.set(1, 1, s.baseLen * (0.7 + intensity * 0.7));
    }
  }

  private portraitFraming(): number {
    const aspect = Math.max(0.4, this.w || 1280) / Math.max(1, this.h || 720);
    return aspect < 0.85 ? Math.min(1, (0.85 - aspect) / 0.42) : 0;
  }

  private cameraPreset(): { baseY: number; baseZ: number; lookY: number; lookZ: number; baseFov: number } {
    if (this.cameraMode === 'wide') {
      return { baseY: 4.05, baseZ: 8.45, lookY: 1.0, lookZ: -24, baseFov: 60 };
    }
    if (this.cameraMode === 'low') {
      return { baseY: 2.25, baseZ: 6.5, lookY: 0.95, lookZ: -18, baseFov: 55 };
    }
    return { baseY: 3.15, baseZ: 7.35, lookY: 1.05, lookZ: -22, baseFov: 56 };
  }

  /** Immediately align camera to player position (used on revive/restart so view never swings wildly). */
  snapCamera(state: Run): void {
    const p = state.player;
    const jet = state.powers.jetpack > 0 ? 1 : 0;
    const port = this.portraitFraming();
    const preset = this.cameraPreset();
    const highAir = p.flown || p.y > 1.8;
    this.jetBlend = jet;
    this.flyBlend = highAir ? Math.min(1, Math.max(0, (p.y - 0.5) / 5.5)) : 0;
    const f = this.flyBlend;
    const airFollow = highAir || jet > 0 ? 1 : 0;
    const camYFollow = airFollow > 0 ? p.y * 0.88 : p.y * 0.14;
    const lookYFollow = airFollow > 0 ? p.y * 0.72 : p.y * 0.18;
    this.camPos.set(
      p.x * 0.82,
      preset.baseY + camYFollow + f * 2.4 + jet * 1.1 + port * 0.55,
      preset.baseZ + f * 5.0 + jet * 3.2 + port * 1.55,
    );
    this.camLook.set(p.x * 0.88, preset.lookY + lookYFollow, preset.lookZ);
    this.camera.fov =
      preset.baseFov + port * 16 + f * 4 + p.boostBlend * 4.5 + jet * 4 + state.overdriveBlend * 3.8;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.rotation.z = -p.tilt * 0.03;
  }

  private updateCamera(state: Run, dt: number, isMenu = false): void {
    const p = state.player;
    const port = this.portraitFraming();
    this.nearMissFov = Math.max(0, this.nearMissFov - dt * 5.2);

    if (isMenu) {
      this.menuOrbitT += dt;
      const ox = Math.sin(this.menuOrbitT * 0.32) * 1.65;
      const oy = 1.68 + Math.sin(this.menuOrbitT * 0.45) * 0.14;
      const oz = 5.45 + port * 1.15;
      const wantFov = 52 + port * 15;
      if (Math.abs(this.camera.fov - wantFov) > 0.04) {
        this.camera.fov = wantFov;
        this.camera.updateProjectionMatrix();
      }
      const a = 1 - Math.exp(-5 * dt);
      this.camPos.lerp(this.tmpWant.set(ox, oy, oz), a);
      this.camLook.lerp(this.tmpLook.set(0, 0.68, -6), a);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.rotation.z = 0;
      return;
    }

    const jetTarget = state.powers.jetpack > 0 ? 1 : 0;
    this.jetBlend += (jetTarget - this.jetBlend) * (1 - Math.exp(-4 * dt));

    // Blend camera pull-back during real flight or high hops (e.g. Super Sneakers).
    const highAir = p.flown || p.y > 1.8;
    const target = highAir ? Math.min(1, Math.max(0, (p.y - 0.5) / 5.5)) : 0;
    this.flyBlend += (target - this.flyBlend) * (1 - Math.exp(-3.5 * dt));

    const preset = this.cameraPreset();
    const surfActive = state.starshipSurfActive ? 1 : 0;
    const wantFov =
      preset.baseFov +
      port * 16 +
      this.flyBlend * 4 +
      p.boostBlend * 4.5 +
      state.draftBlend * 2.2 +
      this.jetBlend * 4 +
      surfActive * 2.5 +
      state.overdriveBlend * 3.8 +
      this.nearMissFov;
    if (Math.abs(this.camera.fov - wantFov) > 0.04) {
      this.camera.fov = wantFov;
      this.camera.updateProjectionMatrix();
    }

    const f = this.flyBlend;
    const jb = this.jetBlend;
    const airFollow = Math.max(highAir ? 1 : 0, jb);
    const camYFollow = airFollow > 0 ? p.y * 0.88 : p.y * 0.14;
    const lookYFollow = airFollow > 0 ? p.y * 0.72 : p.y * 0.18;

    const want = this.tmpWant.set(
      p.x * 0.82,
      preset.baseY + camYFollow + f * 2.4 + jb * 1.1 + surfActive * 0.65 + port * 0.55 + p.suspOffset * 0.35,
      preset.baseZ + f * 5.0 + jb * 3.2 + surfActive * 0.8 + port * 1.55,
    );
    const look = this.tmpLook.set(
      p.x * 0.88,
      preset.lookY + lookYFollow,
      preset.lookZ,
    );
    if (state.state === 'dead') {
      want.y += 1.2;
      want.z += 2.2;
    }
    const a = 1 - Math.exp(-9 * dt);
    this.camPos.lerp(want, a);
    this.camLook.lerp(look, a);

    // Subtle decaying shake on impacts & near-misses + continuous 33-Raptor launch rumble when nearby
    this.camShake = Math.max(0, this.camShake - dt * 1.8);
    const rumbleWant = state.state !== 'running' || isMenu ? 0 : this.launchRumbleTarget;
    const rumbleTau = rumbleWant > this.launchRumble ? 0.12 : 0.28;
    this.launchRumble += (rumbleWant - this.launchRumble) * (1 - Math.exp(-dt / rumbleTau));
    if (this.launchRumble < 0.004 && rumbleWant === 0) this.launchRumble = 0;

    const sx = this.camShake > 0.005 ? (Math.sin(this.last * 0.085) * 0.28) * this.camShake : 0;
    const sy = this.camShake > 0.005 ? (Math.cos(this.last * 0.11) * 0.22) * this.camShake : 0;
    const rx =
      this.launchRumble > 0.01
        ? (Math.sin(this.last * 0.068) * 0.095 + Math.cos(this.last * 0.145) * 0.055) * this.launchRumble
        : 0;
    const ry =
      this.launchRumble > 0.01
        ? (Math.cos(this.last * 0.082) * 0.075 + Math.sin(this.last * 0.17) * 0.045) * this.launchRumble
        : 0;

    this.camera.position.set(this.camPos.x + sx + rx, this.camPos.y + sy + ry, this.camPos.z);
    this.camera.lookAt(this.camLook);

    const rollBank =
      p.rollT > 0 && state.state !== 'dead'
        ? Math.sin((1 - p.rollT / ROLL.duration) * Math.PI) * 0.08 * -p.rollDir
        : 0;
    const rumbleRoll =
      this.launchRumble > 0.01 ? Math.sin(this.last * 0.058) * 0.0055 * this.launchRumble : 0;
    this.camera.rotation.z += -p.tilt * 0.03 + rollBank + rumbleRoll;
  }

  /**
   * Multi-angle studio turntable renderer for asset visual QA (Front 3/4, Side, Rear 3/4, Front/Rear).
   * Pass null to release studio lock and resume live game rendering.
   */
  renderStudioVehicle(target: FleetModel | 'player_roadster' | 'car_carrier' | 'starship' | null, variant = 0): void {
    if (this.disposed) return;
    if (target === null) {
      this.studioHold = false;
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, Math.max(1, this.w), Math.max(1, this.h));
      this.renderer.setClearColor(this.biome === 'starbase' ? (this.nightMode ? ORBITAL_HAZE : STARBASE_HAZE) : this.nightMode ? NIGHT_HAZE : HAZE);
      return;
    }
    this.studioHold = true;
    if (!this.sunsetEnvRT && this.pmrem) {
      try {
        this.sunsetEnvRT = this.bakeEnvRT('#9bb2e6', '#2b222a', '#ffb87e', '#fff5dc');
      } catch {
        // safe fallback
      }
    }
    const w = Math.max(640, this.w || 1280);
    const h = Math.max(480, this.h || 800);
    const studioScene = new THREE.Scene();
    studioScene.background = new THREE.Color('#242933');
    if (this.sunsetEnvRT) studioScene.environment = this.sunsetEnvRT.texture;
    else if (this.nightEnvRT) studioScene.environment = this.nightEnvRT.texture;

    const hemi = new THREE.HemisphereLight('#ffffff', '#3b4250', 1.45);
    const key = new THREE.DirectionalLight('#fff5ea', 2.4);
    key.position.set(-10, 14, -12);
    const fill = new THREE.DirectionalLight('#b4d0ff', 1.2);
    fill.position.set(12, 8, 12);
    const rim = new THREE.DirectionalLight('#ffe4c4', 1.1);
    rim.position.set(0, 6, 14);
    studioScene.add(hemi, key, fill, rim);

    const floorMat = new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.72, metalness: 0.1 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 48).rotateX(-Math.PI / 2), floorMat);
    const grid = new THREE.GridHelper(24, 24, '#444c5c', '#2c323e');
    grid.position.y = 0.004;
    studioScene.add(floor, grid);

    let obj: THREE.Object3D;
    if (target === 'player_roadster') {
      obj = buildRoadster2026('#eef0f3', { detail: 'high', thrusterNozzles: true }).root;
    } else if (target === 'car_carrier') {
      obj = buildTrafficMesh('car_carrier', variant, this.chevronTex, this.rampChevronTex);
    } else if (target === 'starship') {
      obj = buildStarshipBellyflopMesh();
    } else {
      const dim =
        target === 'semi'
          ? VEHICLE.box_truck
          : target === 'cybertruck'
            ? VEHICLE.pickup
            : target === 'modelx' || target === 'modely'
              ? VEHICLE.van
              : target === 'cybercab'
                ? VEHICLE.taxi
                : VEHICLE.sedan;
      obj = buildFleetVehicle(target, variant, dim);
    }
    studioScene.add(obj);

    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y * 1.4, size.z);
    const dist = span * 1.28;

    const hw = Math.floor(w / 2);
    const hh = Math.floor(h / 2);
    const cam = new THREE.PerspectiveCamera(38, hw / Math.max(1, hh), 0.1, 200);

    const showRearFourth = target === 'player_roadster' || target === 'car_carrier' || target === 'starship';
    const views: Array<{ vp: [number, number, number, number]; dir: [number, number, number]; lookY?: number }> = [
      // Top-Left: Front 3/4
      { vp: [0, hh, hw, h - hh], dir: [-0.74, 0.34, -0.78] },
      // Top-Right: Side Profile (shows full silhouette, side windows, pillars, wheels, wheelbase)
      { vp: [hw, hh, w - hw, h - hh], dir: [1.05, 0.14, 0.02] },
      // Bottom-Left: Rear 3/4
      { vp: [0, 0, hw, hh], dir: [0.74, 0.34, 0.78] },
      // Bottom-Right: Dead Rear (for Roadster thruster bay & Launch Ramp!) or Dead Front (for Fleet cars!)
      { vp: [hw, 0, w - hw, hh], dir: showRearFourth ? [0.0, 0.18, 1.0] : [0.0, 0.22, -1.0] },
    ];

    this.renderer.autoClear = false;
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setClearColor('#181c24');
    this.renderer.clear(true, true, false);
    this.renderer.setScissorTest(true);
    for (const vw of views) {
      const [vx, vy, vWidth, vHeight] = vw.vp;
      this.renderer.setViewport(vx, vy, vWidth, vHeight);
      this.renderer.setScissor(vx, vy, vWidth, vHeight);
      this.renderer.clearDepth();
      const vDir = new THREE.Vector3(...vw.dir).normalize();
      cam.position.copy(center).addScaledVector(vDir, dist);
      cam.lookAt(center.x, center.y * 0.9, center.z);
      this.renderer.render(studioScene, cam);
    }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.autoClear = true;

    studioScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !o.userData?.shared) m.geometry.dispose();
    });
  }

  dispose(): void {
    this.disposed = true;
    const disposeGroup = (root: THREE.Object3D): void => {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry && !mesh.geometry.userData?.shared) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) {
          mat.forEach((x) => {
            if (!x.userData?.shared) x.dispose();
          });
        } else if (mat && !mat.userData?.shared) {
          mat.dispose();
        }
      });
    };
    disposeGroup(this.scene);
    Object.values(this.trafficTemplates).forEach((t) => {
      if (t) disposeGroup(t);
    });
    Object.values(this.powerupTemplates).forEach((t) => {
      if (t) disposeGroup(t);
    });
    disposeGroup(this.boltTemplate);
    if (this.disc2xTemplate) disposeGroup(this.disc2xTemplate);
    if (this.airCanisterTemplate) disposeGroup(this.airCanisterTemplate);
    if (this.orbitalRingTemplate) disposeGroup(this.orbitalRingTemplate);
    this.trafficTailGlowMat?.dispose();
    this.trafficHeadGlowMat?.dispose();
    this.boltTex.dispose();
    this.disc2xTex.dispose();
    this.chevronTex.dispose();
    this.rampChevronTex.dispose();
    this.skylineDayTex?.dispose();
    this.skylineNightTex?.dispose();
    this.cloudTex.dispose();
    this.smokeTex.dispose();
    this.raptorGlowTex.dispose();
    this.buildingVariants.forEach((v) => {
      v.map.dispose();
      v.emissive.dispose();
      v.roughness.dispose();
      v.metalness.dispose();
    });
    this.billboardTexs.forEach((t) => t.dispose());
    this.starbaseBillboardTexs.forEach((t) => t.dispose());
    this.billboardMatsCoast.forEach((m) => m.dispose());
    this.billboardMatsStarbase.forEach((m) => m.dispose());
    this.signMats.forEach((m) => m.dispose());
    this.starbaseSignMats.forEach((m) => m.dispose());
    this.sunsetEnvRT?.dispose();
    this.nightEnvRT?.dispose();
    this.pmrem?.dispose();
    this.roadTex?.dispose();
    this.nightRoadTex?.dispose();
    this.roadRoughTex?.dispose();
    this.nightRoadRoughTex?.dispose();
    this.roadBumpTex?.dispose();
    this.roadTex4k?.dispose();
    this.nightRoadTex4k?.dispose();
    this.roadRoughTex4k?.dispose();
    this.nightRoadRoughTex4k?.dispose();
    this.roadBumpTex4k?.dispose();
    this.starsUltra?.geometry.dispose();
    (this.starsUltra?.material as THREE.Material | undefined)?.dispose();
    this.groundTex?.dispose();
    this.nightGroundTex?.dispose();
    this.starbaseDayGroundTex?.dispose();
    this.starbaseNightGroundTex?.dispose();
    this.sunsetHaloTex?.dispose();
    this.nightHaloTex?.dispose();
    this.glowTex.dispose();
    this.discGlowTex.dispose();
    this.lampHaloTex.dispose();
    this.tailGlowTex.dispose();
    this.headlightBeamTex.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
