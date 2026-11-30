import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Camera,
  Compass,
  Gauge,
  HelpCircle,
  Keyboard,
  ListChecks,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { Deck, SRSCard } from '../types';
import { useOptionalStore } from '../store/StoreContext';
import {
  buildMultipleChoiceOptions,
  checkWrittenAnswer,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { FormattedCardText } from '../components/FormattedCardText';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import { Confetti } from '../components/Confetti';
import { shuffle } from '../lib/util';
import { getRepository, readSetting, writeSetting } from '../lib/repo';
import { haptic } from '../lib/haptics';
import {
  AIR_MAX,
  GAME_OVER_HEADLINES,
  GAME_OVER_QUIPS,
  ORBITAL_RING,
  PHYS,
  POWERUP,
  ROADSTER_PAINTS,
  SIGN_GANTRY,
  STUNT_REWARDS,
  activateHoverboardCharge,
  createInitialSilverSurferState,
  formatCrashReason,
  isSilverSurferFlashcardsEnabled,
  isSilverSurferMuted,
  loadSilverSurferCareerStats,
  loadSilverSurferHighScore,
  playSilverSurferSound,
  recordSilverSurferRunStats,
  resumeSilverSurferFromPause,
  resumeSurferAudio,
  reviveSilverSurfer,
  saveSilverSurferHighScore,
  setSilverSurferFlashcardsEnabled,
  setSilverSurferMuted,
  stepSilverSurfer,
  stepSilverSurferCrash,
  stopSurferThrusterAudio,
  suspendSurferAudio,
  triggerBarrelRoll,
  triggerLaneChange,
  updateSurferThrusterAudio,
  type ActivePowerups,
  type CameraMode,
  type GraphicsQuality,
  type MilestoneBanner,
  type PowerupBanner,
  type RoadsterPaintId,
  type SceneBiome,
  type SilverSurferCareerStats,
  type SilverSurferInputState,
  type SilverSurferState,
  type StarbasePadEvent,
  type StarshipWarning,
  type StuntCallout,
  SilverSurfer3DRenderer,
} from '../games/silver-surfer';

type RadarPip = 'starship' | 'ring' | 'ramp' | 'air' | 'powerup' | 'threat' | null;

const ALTITUDE_TAPE_MAX_M = 22;

const loadStoredPaint = (): RoadsterPaintId => {
  try {
    const raw = readSetting('ss_roadster_paint');
    if (raw && ROADSTER_PAINTS.some((p) => p.id === raw)) return raw as RoadsterPaintId;
  } catch {
    // ignore storage restrictions
  }
  return 'pearl';
};

const loadStoredBiome = (): SceneBiome => {
  try {
    return readSetting('ss_biome_v2') === 'coast' ? 'coast' : 'starbase';
  } catch {
    return 'starbase';
  }
};

const loadStoredQuality = (): GraphicsQuality => {
  try {
    const raw = readSetting('ss_quality');
    if (raw === '4k') return '4k';
    if (raw === 'eco') return 'eco';
    return 'high';
  } catch {
    return 'high';
  }
};

const loadStoredCameraMode = (): CameraMode => {
  try {
    const raw = readSetting('ss_camera_mode');
    if (raw === 'wide' || raw === 'low' || raw === 'chase') return raw;
  } catch {
    // ignore storage restrictions
  }
  return 'chase';
};

/** Vertical editorial altitude tape visualizing 0..22m airspace corridors and current height. */
function AirspaceAltitudeTape({ altitude }: { altitude: number }) {
  const signBottomPct = (SIGN_GANTRY.panelBottomY / ALTITUDE_TAPE_MAX_M) * 100;
  const signTopPct = (SIGN_GANTRY.trussTopY / ALTITUDE_TAPE_MAX_M) * 100;
  const skyTopPct = (PHYS.flyCeiling / ALTITUDE_TAPE_MAX_M) * 100;
  const needlePct = Math.max(0, Math.min(100, (altitude / ALTITUDE_TAPE_MAX_M) * 100));
  const zoneLabel =
    altitude >= PHYS.flyCeiling
      ? 'JET'
      : altitude >= SIGN_GANTRY.trussTopY
        ? 'SKY'
        : altitude >= SIGN_GANTRY.panelBottomY
          ? 'SIGN'
          : 'AIR';
  const zoneAccent =
    altitude >= PHYS.flyCeiling
      ? 'text-amber-300'
      : altitude >= SIGN_GANTRY.trussTopY
        ? 'text-sky-300'
        : altitude >= SIGN_GANTRY.panelBottomY
          ? 'text-[#D95338]'
          : 'text-stone-300';

  return (
    <div
      data-testid="silversurfer-altitude-tape"
      className="pointer-events-none absolute left-3 bottom-16 z-20 flex h-[132px] sm:h-[152px] max-h-[160px] items-stretch gap-2 rounded-md border border-stone-800 bg-[#141413]/85 px-2 py-2 text-[#FAF9F5] transition-opacity duration-150 ease-out sm:backdrop-blur-md"
    >
      <div className="relative w-2.5 h-full rounded-sm overflow-hidden border border-stone-800 bg-stone-950/80">
        {/* Ground corridor: 0 - 7.8m */}
        <div
          style={{ bottom: '0%', height: `${signBottomPct}%` }}
          className="absolute inset-x-0 bg-stone-700/25"
        />
        {/* Sign Gantry hazard band: 7.8 - 11.0m */}
        <div
          style={{ bottom: `${signBottomPct}%`, height: `${signTopPct - signBottomPct}%` }}
          className="absolute inset-x-0 bg-[#D95338]/35 border-y border-[#D95338]/60"
        />
        {/* Sky Corridor: 11.0 - 17.5m */}
        <div
          style={{ bottom: `${signTopPct}%`, height: `${skyTopPct - signTopPct}%` }}
          className="absolute inset-x-0 bg-sky-400/20 border-b border-sky-400/35"
        />
        {/* Jetpack Stratosphere: 17.5 - 22.0m */}
        <div
          style={{ bottom: `${skyTopPct}%`, height: `${100 - skyTopPct}%` }}
          className="absolute inset-x-0 bg-amber-400/20"
        />
        {/* Horizontal altitude needle */}
        <div
          style={{ bottom: `calc(${needlePct}% - 1px)` }}
          className="absolute inset-x-0 h-[2px] bg-[#FAF9F5]"
        />
      </div>

      <div className="flex flex-col justify-between text-[8px] font-mono leading-none tabular-nums">
        <span className="text-amber-300/85">22M</span>
        <div className="flex flex-col gap-0.5">
          <span className={`text-[9px] font-bold tracking-wider uppercase ${zoneAccent}`}>
            {zoneLabel}
          </span>
          <span className="text-[11px] font-extrabold text-[#FAF9F5]">
            {altitude.toFixed(1)}M
          </span>
        </div>
        <span className="text-stone-400">0M</span>
      </div>
    </div>
  );
}

/** Compact editorial Flight Manual overlay explaining airspace corridors, gates, and controls. */
function FlightManualOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div
      data-testid="silversurfer-flight-manual"
      onClick={onClose}
      className="absolute inset-0 z-40 flex items-center justify-center bg-[#141413]/75 p-4 sm:p-6 backdrop-blur-sm transition-opacity duration-200 ease-out"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-md border border-stone-800 bg-[#141413]/95 p-6 text-left text-[#FAF9F5]"
      >
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-stone-800">
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-[#D97757]">
              FLIGHT MANUAL
            </div>
            <h3 className="mt-0.5 text-lg font-serif font-semibold tracking-tight text-[#FAF9F5]">
              Airspace &amp; Stunts Briefing
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Flight Manual"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-stone-800 bg-stone-900/90 text-stone-300 hover:text-[#FAF9F5] hover:bg-stone-800 transition-colors duration-150 ease-out cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-stone-800/80 text-xs font-mono">
          <div className="py-3 space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-stone-400">
              3-TIER AIRSPACE
            </div>
            <div className="flex items-center justify-between text-stone-200 tabular-nums">
              <span>Under Signs</span>
              <span className="text-stone-400">&lt; {SIGN_GANTRY.panelBottomY}m</span>
            </div>
            <div className="flex items-center justify-between text-sky-300 tabular-nums">
              <span>Sky Corridor</span>
              <span>
                {SIGN_GANTRY.trussTopY}–{PHYS.flyCeiling}m
              </span>
            </div>
            <div className="flex items-center justify-between text-amber-300 tabular-nums">
              <span>Jetpack Stratosphere</span>
              <span>{POWERUP.jetpackAltitude}m</span>
            </div>
          </div>

          <div className="py-3 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-emerald-300 font-bold">Orbital Boost Gates</span>
              <span className="text-stone-300 tabular-nums">
                +{ORBITAL_RING.airRefill} AIR · OVERDRIVE
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sky-300 font-bold">Starship Surfing</span>
              <span className="text-stone-300">Land on top hull · +AIR</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-amber-300 font-bold">Roof Bounces</span>
              <span className="text-stone-300 tabular-nums">
                +{STUNT_REWARDS.roofBounceAir} AIR
              </span>
            </div>
          </div>

          <div className="pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-300">
            <span>
              Hoverboard <span className="text-cyan-300 font-bold">[B]</span>
            </span>
            <span>
              Camera <span className="text-[#D97757] font-bold">[C]</span> CHASE / WIDE / LOW
            </span>
            <span>
              Fullscreen <span className="text-[#FAF9F5] font-bold">[F]</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface SilverSurferModeProps {
  deck: Deck;
  onExit?: () => void;
  onBackToStudy?: () => void;
  onSelectSource?: (sourceId: string) => void;
  enableFlashcards?: boolean;
}

/**
 * KeyboardEvent.code, with a fallback derived from KeyboardEvent.key. Hardware keyboards on
 * iPad Safari can report an empty code, which left the game ignoring every key there.
 */
export function keyCodeOf(e: Pick<KeyboardEvent, 'code' | 'key' | 'location'>): string {
  if (e.code) return e.code;
  const k = e.key;
  if (k === ' ' || k === 'Spacebar') return 'Space';
  if (k === 'Shift') return e.location === 2 ? 'ShiftRight' : 'ShiftLeft';
  if (k === 'Up' || k === 'Down' || k === 'Left' || k === 'Right') return `Arrow${k}`;
  if (/^Arrow(Up|Down|Left|Right)$/.test(k) || k === 'Enter' || k === 'Escape') return k;
  if (k === 'Esc') return 'Escape';
  if (/^[a-z]$/i.test(k)) return `Key${k.toUpperCase()}`;
  if (/^[0-9]$/.test(k)) return `Digit${k}`;
  return k;
}

export function SilverSurferMode({
  deck,
  onExit,
  onBackToStudy,
  onSelectSource,
  enableFlashcards: initialEnableFlashcards,
}: SilverSurferModeProps) {
  const optionalStore = useOptionalStore();
  const modeRootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);

  const poolId = deck.id || 'all';

  const [status, setStatus] = useState<
    'start' | 'playing' | 'paused' | 'revive-quiz' | 'gameover'
  >('start');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => loadSilverSurferHighScore(poolId));
  const [newRecord, setNewRecord] = useState(false);
  const [multiplier, setMultiplier] = useState(1);
  const [bestCombo, setBestCombo] = useState(1);
  const [distance, setDistance] = useState(0);
  const [airMeter, setAirMeter] = useState(AIR_MAX);
  const [bolts, setBolts] = useState(0);
  const [_barrelRolls, setBarrelRolls] = useState(0);
  const [bigAirBanner, setBigAirBanner] = useState<{ seconds: number; points: number } | null>(
    null,
  );
  const [rollBanner, setRollBanner] = useState<{ points: number } | null>(null);
  const [powerupBanner, setPowerupBanner] = useState<PowerupBanner | null>(null);
  const [powers, setPowers] = useState<ActivePowerups>({ jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 });
  const [hoverboardCharges, setHoverboardCharges] = useState(0);
  const [isAccelerating, setIsAccelerating] = useState(false);
  const [invulnTimer, setInvulnTimer] = useState(0);
  const poolIdRef = useRef(poolId);
  poolIdRef.current = poolId;
  const highScoreRef = useRef(highScore);
  const lastSavedBestRef = useRef(highScore);

  const [gameOverHeadline, setGameOverHeadline] = useState<(typeof GAME_OVER_HEADLINES)[number]>(
    GAME_OVER_HEADLINES[0],
  );
  const [gameOverQuip, setGameOverQuip] = useState<(typeof GAME_OVER_QUIPS)[number]>(
    GAME_OVER_QUIPS[0],
  );

  const [muted, setMuted] = useState(() => isSilverSurferMuted());
  const statusRef = useRef(status);
  statusRef.current = status;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const [nightMode, setNightMode] = useState(true);
  const nightModeRef = useRef(nightMode);
  nightModeRef.current = nightMode;
  const [biome, setBiome] = useState<SceneBiome>(loadStoredBiome);
  const biomeRef = useRef<SceneBiome>(biome);
  biomeRef.current = biome;
  const [quality, setQuality] = useState<GraphicsQuality>(loadStoredQuality);
  const qualityRef = useRef<GraphicsQuality>(quality);
  qualityRef.current = quality;
  const [cameraMode, setCameraMode] = useState<CameraMode>(loadStoredCameraMode);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const [manualOpen, setManualOpen] = useState(false);
  const manualOpenRef = useRef(manualOpen);
  manualOpenRef.current = manualOpen;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isFullscreenRef = useRef(false);
  isFullscreenRef.current = isFullscreen;
  const hadNativeFullscreenRef = useRef(false);
  const lastLaunchHapticAtRef = useRef(0);
  const [paintId, setPaintId] = useState<RoadsterPaintId>(loadStoredPaint);
  const paintIdRef = useRef<RoadsterPaintId>(paintId);
  paintIdRef.current = paintId;
  const appliedPaintRef = useRef<RoadsterPaintId | null>(null);
  const [mph, setMph] = useState(0);
  const [altitude, setAltitude] = useState(0);
  const [milestoneBanner, setMilestoneBanner] = useState<MilestoneBanner | null>(null);
  const [starshipWarning, setStarshipWarning] = useState<StarshipWarning | null>(null);
  const [starshipSurfActive, setStarshipSurfActive] = useState(false);
  const [airRefillBanner, setAirRefillBanner] = useState<{ amount: number } | null>(null);
  const [maxAltitude, setMaxAltitude] = useState(0);
  const [starshipsSurfed, setStarshipsSurfed] = useState(0);
  const [ringsCollected, setRingsCollected] = useState(0);
  const [roofBounces, setRoofBounces] = useState(0);
  const [overdriveActive, setOverdriveActive] = useState(false);
  const [stuntCallout, setStuntCallout] = useState<StuntCallout | null>(null);
  const [activeStarbaseEvent, setActiveStarbaseEvent] = useState<StarbasePadEvent | null>(null);
  const [distPoints, setDistPoints] = useState(0);
  const [eventPoints, setEventPoints] = useState(0);
  const [nearMissCount, setNearMissCount] = useState(0);
  const [nearMissCallout, setNearMissCallout] = useState<{ streak: number; id: number } | null>(null);
  const [draftActive, setDraftActive] = useState(false);
  const [laneRadar, setLaneRadar] = useState<RadarPip[]>([null, null, null, null, null]);
  const [playerLane, setPlayerLane] = useState(2);
  const [careerStats, setCareerStats] = useState<SilverSurferCareerStats>(() => loadSilverSurferCareerStats());
  const careerRecordedRef = useRef(false);
  const lastStarbaseSoundAtRef = useRef(-10000);
  const lastStarbaseSoundKeyRef = useRef('');
  const [hasSwiped, setHasSwiped] = useState(false);
  const [flashcardsEnabled, setFlashcardsEnabled] = useState(() =>
    initialEnableFlashcards !== undefined
      ? initialEnableFlashcards
      : isSilverSurferFlashcardsEnabled(),
  );
  const [reviveUsed, setReviveUsed] = useState(false);
  const [crashReason, setCrashReason] = useState('');
  const [cardIndex, setCardIndex] = useState(0);
  const [questionSeed, setQuestionSeed] = useState(() => Math.floor(Math.random() * 1_000_000) + 1);
  const [quizInputMode, setQuizInputMode] = useState<'mcq' | 'written'>('mcq');
  const [writtenDraft, setWrittenDraft] = useState('');

  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number }>({
    width: 640,
    height: 480,
  });
  const [isLoaded, setIsLoaded] = useState(false);
  const isLoadedRef = useRef(false);
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const isBreakPausedRef = useRef(false);
  isBreakPausedRef.current = isBreakPaused;

  useEffect(() => {
    const loaded = loadSilverSurferHighScore(poolId);
    highScoreRef.current = loaded;
    lastSavedBestRef.current = loaded;
    setHighScore(loaded);
  }, [poolId]);

  useEffect(() => {
    if (initialEnableFlashcards !== undefined) {
      setFlashcardsEnabled(initialEnableFlashcards);
    }
  }, [initialEnableFlashcards]);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ paused: boolean }>;
      if (custom.detail) {
        setIsBreakPaused(Boolean(custom.detail.paused));
      }
    };
    window.addEventListener('slopcards:game-break-paused', handler);
    return () => window.removeEventListener('slopcards:game-break-paused', handler);
  }, []);

  const activeCards = useMemo(
    () => deck.cards.filter((c) => !c.hidden && c.front.trim() && c.back.trim()),
    [deck.cards],
  );

  const orderedCards = useMemo(() => shuffle(activeCards), [activeCards]);

  const currentCard: SRSCard | null = useMemo(() => {
    if (orderedCards.length === 0) return null;
    return orderedCards[cardIndex % orderedCards.length];
  }, [orderedCards, cardIndex]);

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

  const engineRef = useRef<SilverSurferState>(createInitialSilverSurferState());

  // Input states
  const inputRef = useRef<SilverSurferInputState>({
    steerLeftTrigger: false,
    steerRightTrigger: false,
    accelerate: false,
    dive: false,
    fastFallTrigger: false,
    flyHeld: false,
    hopTrigger: false,
    rollLeftTrigger: false,
    rollRightTrigger: false,
    rollInPlaceTrigger: false,
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const boostTouchIdRef = useRef<number | null>(null);
  const flyTouchIdRef = useRef<number | null>(null);
  const diveTouchIdRef = useRef<number | null>(null);
  const flySuppressedUntilReleaseRef = useRef(false);
  const keysDownRef = useRef<Record<string, boolean>>({});
  const spacePressTimeRef = useRef<number | null>(null);
  const flyButtonPressTimeRef = useRef<number | null>(null);

  const virtualAccelerateRef = useRef(false);
  const virtualDiveRef = useRef(false);
  const gestureBoostRef = useRef(false);
  const gestureFlyRef = useRef(false);
  const gestureDiveRef = useRef(false);
  const lastTapTimeRef = useRef(0);
  const lastTouchEventAtRef = useRef(0);
  const hudCacheRef = useRef({
    score: -1,
    dist: -1,
    mph: -1,
    alt: -1,
    air: -1,
    mult: -1,
    combo: -1,
    bolts: -1,
    rolls: -1,
    accel: false,
    invuln: -1,
    hb: -1,
    bigSecs: -1,
    bigPts: -1,
    rollPts: -1,
    mileDist: -1,
    warnKey: '',
    surfActive: false,
    refillAmt: -1,
    maxAlt: 0,
    surfed: 0,
    rings: 0,
    roofBounces: 0,
    overdriveActive: false,
    stuntKey: '',
    starbaseEventKey: '',
    distPoints: 0,
    eventPoints: 0,
    nearCount: 0,
    nearMissId: 0,
    nearMissOn: false,
    draftActive: false,
    radarKey: '',
    lane: 2,
    hasSwiped: false,
    lastContTime: -1,
  });
  const gestureRef = useRef<{
    active: boolean;
    touchId: number | null;
    startX: number;
    startY: number;
    minY: number;
    startTime: number;
    locked: 'none' | 'h' | 'up' | 'down';
    holdTimer: number | null;
    wasHolding: boolean;
  }>({
    active: false,
    touchId: null,
    startX: 0,
    startY: 0,
    minY: 0,
    startTime: 0,
    locked: 'none',
    holdTimer: null,
    wasHolding: false,
  });

  const resetInputs = useCallback(() => {
    keysDownRef.current = {};
    spacePressTimeRef.current = null;
    flyButtonPressTimeRef.current = null;
    boostTouchIdRef.current = null;
    flyTouchIdRef.current = null;
    diveTouchIdRef.current = null;
    flySuppressedUntilReleaseRef.current = false;
    virtualAccelerateRef.current = false;
    virtualDiveRef.current = false;
    gestureBoostRef.current = false;
    gestureFlyRef.current = false;
    gestureDiveRef.current = false;
    if (gestureRef.current.holdTimer !== null) {
      window.clearTimeout(gestureRef.current.holdTimer);
      gestureRef.current.holdTimer = null;
    }
    gestureRef.current.active = false;
    gestureRef.current.touchId = null;
    gestureRef.current.locked = 'none';
    gestureRef.current.wasHolding = false;
    inputRef.current = {
      steerLeftTrigger: false,
      steerRightTrigger: false,
      accelerate: false,
      dive: false,
      fastFallTrigger: false,
      flyHeld: false,
      hopTrigger: false,
      rollLeftTrigger: false,
      rollRightTrigger: false,
      rollInPlaceTrigger: false,
    };
  }, []);

  const persistHighScore = useCallback((candidate: number, flushNow = false) => {
    const target = Math.max(candidate, highScoreRef.current);
    let wrote = false;
    if (target > lastSavedBestRef.current) {
      const saved = saveSilverSurferHighScore(target, poolIdRef.current);
      lastSavedBestRef.current = saved;
      highScoreRef.current = Math.max(highScoreRef.current, saved);
      setHighScore(highScoreRef.current);
      wrote = true;
    }
    if (flushNow && (wrote || target > 0)) {
      void getRepository().flush();
    }
  }, []);

  const finalizeRunCareer = useCallback((eng: SilverSurferState) => {
    if (careerRecordedRef.current) return;
    careerRecordedRef.current = true;
    setCareerStats(
      recordSilverSurferRunStats({
        distance: eng.distance,
        starshipsSurfed: eng.starshipsSurfed,
        airRefills: eng.airRefillsCollected,
        maxAltitude: eng.maxAltitude,
        ringsCollected: eng.ringsCollected,
        roofBounces: eng.roofBounces,
      }),
    );
  }, []);

  useEffect(() => {
    return () => {
      persistHighScore(engineRef.current?.score ?? 0, true);
    };
  }, [persistHighScore]);

  const syncHudFromEngine = useCallback(
    (eng: SilverSurferState, force = false) => {
      const c = hudCacheRef.current;
      const curScore = eng.score;
      const curDist = Math.floor(eng.distance + 1e-6);
      const curMph = Math.round(eng.effectiveSpeed * 3.15);
      const curAlt = Math.round(eng.altitude * 10) / 10;
      const curAir = Math.round(eng.airMeter);
      const curInvuln = eng.invuln > 0 ? Math.ceil(eng.invuln * 10) / 10 : 0;
      const curAccel = Boolean(eng.accelerating);
      const curSwiped = eng.laneChanges > 0 || curDist > 40;
      const nearMissOn = eng.nearMissFlash > 0;
      const curMileDist = eng.milestoneBanner ? eng.milestoneBanner.dist : -1;
      const curWarnKey = eng.starshipWarning ? `${eng.starshipWarning.lane}:${eng.starshipWarning.dist}` : '';

      if (curSwiped !== c.hasSwiped) {
        c.hasSwiped = curSwiped;
        setHasSwiped(curSwiped);
      }
      if (nearMissOn !== c.nearMissOn || (nearMissOn && eng.nearMissCount !== c.nearMissId)) {
        c.nearMissOn = nearMissOn;
        c.nearMissId = eng.nearMissCount;
        setNearMissCallout(nearMissOn ? { streak: eng.nearMissStreak, id: eng.nearMissCount } : null);
      }

      // Immediate discrete state transitions
      if (eng.multiplier !== c.mult) {
        c.mult = eng.multiplier;
        setMultiplier(eng.multiplier);
      }
      if (eng.bestCombo !== c.combo) {
        c.combo = eng.bestCombo;
        setBestCombo(eng.bestCombo);
      }
      if (eng.boltsCollected !== c.bolts) {
        c.bolts = eng.boltsCollected;
        setBolts(eng.boltsCollected);
      }
      if (eng.barrelRollsCount !== c.rolls) {
        c.rolls = eng.barrelRollsCount;
        setBarrelRolls(eng.barrelRollsCount);
      }
      if (curAccel !== c.accel) {
        c.accel = curAccel;
        setIsAccelerating(curAccel);
      }
      if (eng.hoverboardCharges !== c.hb) {
        c.hb = eng.hoverboardCharges;
        setHoverboardCharges(eng.hoverboardCharges);
      }

      const bigS = eng.bigAirBanner ? eng.bigAirBanner.seconds : -1;
      const bigP = eng.bigAirBanner ? eng.bigAirBanner.points : -1;
      if (bigS !== c.bigSecs || bigP !== c.bigPts) {
        c.bigSecs = bigS;
        c.bigPts = bigP;
        setBigAirBanner(eng.bigAirBanner ? { seconds: bigS, points: bigP } : null);
      }

      const rollP = eng.rollBanner ? eng.rollBanner.points : -1;
      if (rollP !== c.rollPts) {
        c.rollPts = rollP;
        setRollBanner(eng.rollBanner ? { points: rollP } : null);
      }

      setPowerupBanner((prev) => {
        const b = eng.powerupBanner;
        if (!b && !prev) return prev;
        if (b && prev && prev.kind === b.kind && prev.title === b.title && prev.subtitle === b.subtitle) return prev;
        return b ? { ...b } : null;
      });
      setPowers((prev) => {
        const j = Math.ceil(eng.powers.jetpack * 10) / 10;
        const s = Math.ceil(eng.powers.sneakers * 10) / 10;
        const m = Math.ceil(eng.powers.magnet * 10) / 10;
        const h = Math.ceil(eng.powers.hoverboard * 10) / 10;
        if (prev.jetpack === j && prev.sneakers === s && prev.magnet === m && prev.hoverboard === h) return prev;
        return { jetpack: j, sneakers: s, magnet: m, hoverboard: h };
      });

      if (curMileDist !== c.mileDist) {
        c.mileDist = curMileDist;
        setMilestoneBanner(eng.milestoneBanner ? { ...eng.milestoneBanner } : null);
      }
      if (curWarnKey !== c.warnKey) {
        c.warnKey = curWarnKey;
        setStarshipWarning(eng.starshipWarning ? { ...eng.starshipWarning } : null);
      }
      if (Boolean(eng.starshipSurfActive) !== c.surfActive) {
        c.surfActive = Boolean(eng.starshipSurfActive);
        setStarshipSurfActive(c.surfActive);
      }
      if (Boolean(eng.draftActive) !== c.draftActive) {
        c.draftActive = Boolean(eng.draftActive);
        setDraftActive(c.draftActive);
      }
      const refillAmt = eng.airRefillBanner ? eng.airRefillBanner.amount : -1;
      if (refillAmt !== c.refillAmt) {
        c.refillAmt = refillAmt;
        setAirRefillBanner(eng.airRefillBanner ? { amount: eng.airRefillBanner.amount } : null);
      }
      if (eng.starshipsSurfed !== c.surfed) {
        c.surfed = eng.starshipsSurfed;
        setStarshipsSurfed(eng.starshipsSurfed);
      }
      if (eng.ringsCollected !== c.rings) {
        c.rings = eng.ringsCollected;
        setRingsCollected(eng.ringsCollected);
      }
      if (eng.roofBounces !== c.roofBounces) {
        c.roofBounces = eng.roofBounces;
        setRoofBounces(eng.roofBounces);
      }
      const curOverdrive = Boolean(eng.overdriveT > 0);
      if (curOverdrive !== c.overdriveActive) {
        c.overdriveActive = curOverdrive;
        setOverdriveActive(curOverdrive);
      }
      const curStuntKey = eng.stuntCallout
        ? `${eng.stuntCallout.kind}:${eng.stuntCallout.label}:${eng.stuntCallout.detail}`
        : '';
      if (curStuntKey !== c.stuntKey) {
        c.stuntKey = curStuntKey;
        setStuntCallout(eng.stuntCallout ? { ...eng.stuntCallout } : null);
      }
      if (eng.nearMissCount !== c.nearCount) {
        c.nearCount = eng.nearMissCount;
        setNearMissCount(eng.nearMissCount);
      }
      const curMaxAlt = Math.round((eng.maxAltitude ?? 0) * 10) / 10;
      if (curMaxAlt !== c.maxAlt) {
        c.maxAlt = curMaxAlt;
        setMaxAltitude(curMaxAlt);
      }
      if ((curAlt >= 0.6) !== (c.alt >= 0.6)) {
        c.alt = curAlt;
        setAltitude(curAlt);
      }

      // Throttled high-frequency counters (max ~11 Hz unless forced) to avoid React GC churn on mobile
      if (force || eng.time - c.lastContTime >= 0.085 || eng.time < c.lastContTime) {
        c.lastContTime = eng.time;
        const curDistPts = Math.max(0, Math.floor(eng.distPoints + 1e-6));
        const curEventPts = Math.max(0, Math.floor(eng.eventPoints));
        if (curScore !== c.score || curDistPts !== c.distPoints || curEventPts !== c.eventPoints) {
          c.score = curScore;
          c.distPoints = curDistPts;
          c.eventPoints = curEventPts;
          setScore(curScore);
          setDistPoints(curDistPts);
          setEventPoints(curEventPts);
        }
        if (curDist !== c.dist) {
          c.dist = curDist;
          setDistance(curDist);
        }
        if (curMph !== c.mph) {
          c.mph = curMph;
          setMph(curMph);
        }
        if (curAlt !== c.alt) {
          c.alt = curAlt;
          setAltitude(curAlt);
        }
        if (curAir !== c.air) {
          c.air = curAir;
          setAirMeter(curAir);
        }
        if (curInvuln !== c.invuln) {
          c.invuln = curInvuln;
          setInvulnTimer(curInvuln);
        }
        if (eng.player.lane !== c.lane) {
          c.lane = eng.player.lane;
          setPlayerLane(eng.player.lane);
        }
        const pips: RadarPip[] = [null, null, null, null, null];
        const prio: Record<Exclude<RadarPip, null>, number> = {
          starship: 5,
          ring: 4,
          ramp: 3,
          air: 2,
          powerup: 1,
          threat: 0,
        };
        const setPip = (lane: number, kind: Exclude<RadarPip, null>) => {
          if (lane < 0 || lane >= 5) return;
          const prev = pips[lane];
          if (!prev || prio[kind] > prio[prev]) pips[lane] = kind;
        };
        for (const v of eng.vehicles) {
          const dz = v.z - eng.player.dist;
          if (dz >= 16 && dz <= 115) {
            if (v.type === 'starship') setPip(v.lane, 'starship');
            else if (v.type === 'car_carrier' && dz <= 95) setPip(v.lane, 'ramp');
          }
          if (!v.flying && dz >= 14 && dz <= 52) {
            setPip(v.lane, 'threat');
          }
        }
        for (const ring of eng.rings) {
          const dz = ring.z - eng.player.dist;
          if (dz >= 16 && dz <= 115) setPip(ring.lane, 'ring');
        }
        for (const ac of eng.airCanisters) {
          const dz = ac.z - eng.player.dist;
          if (dz >= 16 && dz <= 95) setPip(ac.lane, 'air');
        }
        for (const pu of eng.powerups) {
          const dz = pu.z - eng.player.dist;
          if (dz >= 16 && dz <= 95) setPip(pu.lane, 'powerup');
        }
        const nextRadarKey = pips.map((x) => x ?? '-').join(',');
        if (nextRadarKey !== c.radarKey) {
          c.radarKey = nextRadarKey;
          setLaneRadar(pips);
        }
      }

      if (curScore > highScoreRef.current) {
        highScoreRef.current = curScore;
        setHighScore(curScore);
        setNewRecord(true);
        if (curScore - lastSavedBestRef.current >= 50) {
          persistHighScore(curScore, false);
        }
      }
    },
    [persistHighScore],
  );

  const handleBackToStudy = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('slopcards:close-games-hub'));
    }
    if (onBackToStudy) {
      onBackToStudy();
    } else if (onExit) {
      onExit();
    }
  }, [onBackToStudy, onExit]);

  const handleStartOrRestart = useCallback(() => {
    modeRootRef.current?.focus({ preventScroll: true });
    const nextState = createInitialSilverSurferState();
    engineRef.current = nextState;
    careerRecordedRef.current = false;
    spacePressTimeRef.current = null;
    flyButtonPressTimeRef.current = null;
    keysDownRef.current = {};
    resetInputs();
    setManualOpen(false);
    const renderer = threeRendererRef.current;
    renderer?.setNightMode(nightModeRef.current);
    renderer?.setBiome(biomeRef.current);
    renderer?.setCameraMode(cameraModeRef.current);
    renderer?.snapCamera(nextState);
    setScore(0);
    setMultiplier(1);
    setBestCombo(1);
    setDistance(0);
    setAltitude(0);
    setAirMeter(AIR_MAX);
    setBolts(0);
    setBarrelRolls(0);
    setBigAirBanner(null);
    setRollBanner(null);
    setPowerupBanner(null);
    setMilestoneBanner(null);
    setStarshipWarning(null);
    setStarshipSurfActive(false);
    setAirRefillBanner(null);
    setMaxAltitude(0);
    setStarshipsSurfed(0);
    setRingsCollected(0);
    setRoofBounces(0);
    setOverdriveActive(false);
    setStuntCallout(null);
    setActiveStarbaseEvent(null);
    setDistPoints(0);
    setEventPoints(0);
    setNearMissCount(0);
    setPowers({ jetpack: 0, sneakers: 0, magnet: 0, hoverboard: 0 });
    setHoverboardCharges(0);
    setIsAccelerating(false);
    setInvulnTimer(0);
    setMph(Math.round(nextState.effectiveSpeed * 3.15));
    setNearMissCallout(null);
    setDraftActive(false);
    setLaneRadar([null, null, null, null, null]);
    setPlayerLane(nextState.player.lane);
    setHasSwiped(false);
    lastStarbaseSoundAtRef.current = performance.now() - 10000;
    lastStarbaseSoundKeyRef.current = '';
    hudCacheRef.current = {
      score: 0,
      dist: 0,
      mph: Math.round(nextState.effectiveSpeed * 3.15),
      alt: 0,
      air: AIR_MAX,
      mult: 1,
      combo: 1,
      bolts: 0,
      rolls: 0,
      accel: false,
      invuln: 0,
      hb: 0,
      bigSecs: -1,
      bigPts: -1,
      rollPts: -1,
      mileDist: -1,
      warnKey: '',
      surfActive: false,
      refillAmt: -1,
      maxAlt: 0,
      surfed: 0,
      rings: 0,
      roofBounces: 0,
      overdriveActive: false,
      stuntKey: '',
      starbaseEventKey: '',
      distPoints: 0,
      eventPoints: 0,
      nearCount: 0,
      nearMissId: 0,
      nearMissOn: false,
      draftActive: false,
      radarKey: '',
      lane: nextState.player.lane,
      hasSwiped: false,
      lastContTime: -1,
    };
    setNewRecord(false);
    setReviveUsed(false);
    setCrashReason('');
    setWrittenDraft('');
    if (!mutedRef.current) resumeSurferAudio();
    setStatus('playing');
  }, [resetInputs]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setSilverSurferMuted(next);
      if (next) suspendSurferAudio();
      else if (statusRef.current === 'playing') resumeSurferAudio();
      return next;
    });
  }, []);

  const handleToggleNightMode = useCallback(() => {
    setNightMode((prev) => !prev);
  }, []);

  const handleToggleBiome = useCallback(() => {
    setBiome((prev) => {
      const next: SceneBiome = prev === 'coast' ? 'starbase' : 'coast';
      if (next !== 'starbase') {
        hudCacheRef.current.starbaseEventKey = '';
        setActiveStarbaseEvent(null);
      }
      try {
        writeSetting('ss_biome_v2', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleToggleQuality = useCallback(() => {
    setQuality((prev) => {
      const next: GraphicsQuality = prev === 'high' ? '4k' : prev === '4k' ? 'eco' : 'high';
      try {
        writeSetting('ss_quality', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    setCameraMode((prev) => {
      const next: CameraMode = prev === 'chase' ? 'wide' : prev === 'wide' ? 'low' : 'chase';
      cameraModeRef.current = next;
      threeRendererRef.current?.setCameraMode(next);
      try {
        writeSetting('ss_camera_mode', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const doc =
      typeof document !== 'undefined'
        ? (document as Document & {
            webkitFullscreenElement?: Element;
            webkitExitFullscreen?: () => Promise<void> | void;
          })
        : null;
    const nativeEl = doc?.fullscreenElement ?? doc?.webkitFullscreenElement ?? null;
    const next = !isFullscreenRef.current;
    isFullscreenRef.current = next;
    setIsFullscreen(next);
    if (next) {
      const root = modeRootRef.current as
        | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
        | null;
      const standalone =
        typeof window !== 'undefined' &&
        ((typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
          Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
      // Installed iPad apps ignore element fullscreen; the CSS edge-to-edge layout is the fullscreen there.
      if (!standalone) {
        try {
          const req = root?.requestFullscreen?.() ?? root?.webkitRequestFullscreen?.();
          if (req && typeof (req as Promise<void>).catch === 'function') {
            (req as Promise<void>).catch(() => {});
          }
        } catch {
          // CSS edge-to-edge fixed fallback remains active on iOS / restricted webviews
        }
      }
      // Let the renderer re-measure once the layout switches to edge-to-edge.
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
    } else if (nativeEl && doc) {
      try {
        const ex = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
        if (ex && typeof (ex as Promise<void>).catch === 'function') {
          (ex as Promise<void>).catch(() => {});
        }
      } catch {
        // ignore exit error
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const onFsChange = () => {
      const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (active) {
        hadNativeFullscreenRef.current = true;
        isFullscreenRef.current = true;
        setIsFullscreen(true);
      } else if (hadNativeFullscreenRef.current) {
        hadNativeFullscreenRef.current = false;
        isFullscreenRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        try {
          const ex = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
          if (ex && typeof (ex as Promise<void>).catch === 'function') {
            (ex as Promise<void>).catch(() => {});
          }
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const el = stageWrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(320, Math.floor(rect.height));
      if (w > 0 && h > 0) {
        setCanvasDims((prev) =>
          Math.abs(prev.width - w) > 2 || Math.abs(prev.height - h) > 2 ? { width: w, height: h } : prev,
        );
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isFullscreen]);

  const handleSelectPaint = useCallback((id: RoadsterPaintId) => {
    setPaintId(id);
    try {
      writeSetting('ss_roadster_paint', id);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const handleToggleFlashcards = useCallback(() => {
    setFlashcardsEnabled((prev) => {
      const next = !prev;
      setSilverSurferFlashcardsEnabled(next);
      return next;
    });
  }, []);

  const pauseForTabAway = useCallback(() => {
    resetInputs();
    suspendSurferAudio();
    if (statusRef.current === 'playing') {
      persistHighScore(engineRef.current?.score ?? 0, true);
      setStatus('paused');
    }
  }, [persistHighScore, resetInputs]);

  const handleTogglePause = useCallback(() => {
    if (status === 'playing') {
      resetInputs();
      suspendSurferAudio();
      persistHighScore(engineRef.current?.score ?? 0, true);
      setStatus('paused');
    } else if (status === 'paused') {
      resetInputs();
      setManualOpen(false);
      if (!mutedRef.current) resumeSurferAudio();
      if (engineRef.current) {
        resumeSilverSurferFromPause(engineRef.current);
        syncHudFromEngine(engineRef.current, true);
      }
      setStatus('playing');
    }
  }, [persistHighScore, resetInputs, status, syncHudFromEngine]);

  // Responsive canvas observer
  useEffect(() => {
    const el = stageWrapperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(320, Math.floor(entry.contentRect.height));
        setCanvasDims((prev) =>
          Math.abs(prev.width - w) > 2 || Math.abs(prev.height - h) > 2
            ? { width: w, height: h }
            : prev,
        );
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Take keyboard focus on open so an iPad hardware keyboard drives the game straight away
  useEffect(() => {
    modeRootRef.current?.focus({ preventScroll: true });
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = keyCodeOf(e);
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (isBreakPausedRef.current) return;

      if (code === 'Escape') {
        if (manualOpenRef.current && (status === 'start' || status === 'paused')) {
          setManualOpen(false);
          return;
        }
        if (isFullscreenRef.current && status !== 'revive-quiz') {
          e.preventDefault();
          handleToggleFullscreen();
        }
        return;
      }

      if (code === 'KeyF' && (status === 'start' || status === 'playing' || status === 'paused')) {
        e.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if (code === 'KeyP') {
        e.preventDefault();
        handleTogglePause();
        return;
      }

      if (code === 'KeyN' && (status === 'start' || status === 'playing' || status === 'paused')) {
        e.preventDefault();
        handleToggleNightMode();
        return;
      }

      if (code === 'KeyC' && (status === 'start' || status === 'playing' || status === 'paused')) {
        e.preventDefault();
        handleToggleCameraMode();
        return;
      }

      if (status === 'start') {
        if (code === 'Space' || code === 'Enter') {
          e.preventDefault();
          handleStartOrRestart();
        }
        return;
      }

      if (status === 'paused') {
        if (code === 'Space') {
          e.preventDefault();
          handleTogglePause();
        }
        return;
      }

      if (status === 'gameover') {
        if (code === 'Space' || code === 'Enter' || code === 'KeyR') {
          e.preventDefault();
          handleStartOrRestart();
        }
        return;
      }

      if (status === 'revive-quiz') {
        if (quizInputMode === 'mcq' && mcOptions) {
          const idx = parseInt(e.key, 10) - 1;
          if (idx >= 0 && idx < mcOptions.options.length) {
            e.preventDefault();
            handleReviveAnswer(idx === mcOptions.correctIndex);
          }
        }
        return;
      }

      if (status === 'playing') {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(code)) {
          e.preventDefault();
        }

        const wasDown = Boolean(keysDownRef.current[code]);
        keysDownRef.current[code] = true;

        if (!wasDown) {
          if (code === 'KeyA' || code === 'ArrowLeft') {
            inputRef.current.steerLeftTrigger = true;
          } else if (code === 'KeyD' || code === 'ArrowRight') {
            inputRef.current.steerRightTrigger = true;
          } else if (code === 'KeyQ') {
            inputRef.current.rollLeftTrigger = true;
          } else if (code === 'KeyE') {
            inputRef.current.rollRightTrigger = true;
          } else if (code === 'KeyR') {
            inputRef.current.rollInPlaceTrigger = true;
          } else if (code === 'KeyB') {
            if (activateHoverboardCharge(engineRef.current, muted)) {
              syncHudFromEngine(engineRef.current);
            }
          } else if (code === 'KeyS' || code === 'ArrowDown') {
            flySuppressedUntilReleaseRef.current = true;
            flyButtonPressTimeRef.current = null;
            gestureFlyRef.current = false;
            inputRef.current.fastFallTrigger = true;
            inputRef.current.hopTrigger = false;
            inputRef.current.flyHeld = false;
            if (!engineRef.current.player.grounded || engineRef.current.player.y > 0.05) {
              playSilverSurferSound('dive', muted);
            }
          } else if (code === 'Space') {
            flySuppressedUntilReleaseRef.current = false;
            inputRef.current.hopTrigger = true; // Hop lifts immediately on Space tap
            inputRef.current.flyHeld = true; // hold = fly: thrust + AIR drain from the first frame
            spacePressTimeRef.current = performance.now();
          }
        }

        // Accelerate: W / ArrowUp / Shift / button / gesture hold
        inputRef.current.accelerate = Boolean(
          keysDownRef.current['KeyW'] ||
            keysDownRef.current['ArrowUp'] ||
            keysDownRef.current['ShiftLeft'] ||
            keysDownRef.current['ShiftRight'] ||
            virtualAccelerateRef.current ||
            gestureBoostRef.current,
        );

        // Dive: S / ArrowDown / button / gesture swipe down
        inputRef.current.dive = Boolean(
          keysDownRef.current['KeyS'] ||
            keysDownRef.current['ArrowDown'] ||
            virtualDiveRef.current ||
            gestureDiveRef.current,
        );
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = keyCodeOf(e);
      keysDownRef.current[code] = false;

      if (status === 'playing' && code === 'Space') {
        e.preventDefault();
        spacePressTimeRef.current = null;
        flySuppressedUntilReleaseRef.current = false;
        inputRef.current.flyHeld = Boolean(
          flyButtonPressTimeRef.current || (flyTouchIdRef.current !== null && !flySuppressedUntilReleaseRef.current) || gestureFlyRef.current,
        );
      }

      inputRef.current.accelerate = Boolean(
        keysDownRef.current['KeyW'] ||
          keysDownRef.current['ArrowUp'] ||
          keysDownRef.current['ShiftLeft'] ||
          keysDownRef.current['ShiftRight'] ||
          virtualAccelerateRef.current ||
          gestureBoostRef.current,
      );

      inputRef.current.dive = Boolean(
        keysDownRef.current['KeyS'] ||
          keysDownRef.current['ArrowDown'] ||
          virtualDiveRef.current ||
          gestureDiveRef.current,
      );
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', pauseForTabAway);
    window.addEventListener('pagehide', pauseForTabAway);

    const onVisibilityChange = () => {
      if (document.hidden) pauseForTabAway();
    };
    const onMouseRelease = () => {
      if (boostTouchIdRef.current === null) virtualAccelerateRef.current = false;
      if (diveTouchIdRef.current === null) virtualDiveRef.current = false;
      if (flyTouchIdRef.current === null) {
        flyButtonPressTimeRef.current = null;
        flySuppressedUntilReleaseRef.current = false;
      }
      inputRef.current.flyHeld =
        !flySuppressedUntilReleaseRef.current &&
        Boolean(keysDownRef.current['Space'] || flyTouchIdRef.current !== null || flyButtonPressTimeRef.current || gestureFlyRef.current);
      inputRef.current.accelerate = Boolean(
        keysDownRef.current['KeyW'] ||
          keysDownRef.current['ArrowUp'] ||
          keysDownRef.current['ShiftLeft'] ||
          keysDownRef.current['ShiftRight'] ||
          virtualAccelerateRef.current ||
          gestureBoostRef.current,
      );
      inputRef.current.dive = Boolean(
        keysDownRef.current['KeyS'] ||
          keysDownRef.current['ArrowDown'] ||
          virtualDiveRef.current ||
          gestureDiveRef.current,
      );
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('mouseup', onMouseRelease);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', pauseForTabAway);
      window.removeEventListener('pagehide', pauseForTabAway);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('mouseup', onMouseRelease);
    };
  }, [
    handleStartOrRestart,
    handleToggleCameraMode,
    handleToggleFullscreen,
    handleToggleNightMode,
    handleTogglePause,
    mcOptions,
    muted,
    pauseForTabAway,
    quizInputMode,
    resetInputs,
    status,
    syncHudFromEngine,
  ]);

  // Three.js renderer instance
  const threeRendererRef = useRef<SilverSurfer3DRenderer | null>(null);

  useEffect(() => {
    return () => {
      stopSurferThrusterAudio();
      suspendSurferAudio();
      if (threeRendererRef.current) {
        threeRendererRef.current.dispose();
        threeRendererRef.current = null;
      }
    };
  }, []);

  // Main 60fps game loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (typeof document !== 'undefined' && document.hidden) {
        suspendSurferAudio();
        lastTime = now;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const eng = engineRef.current;
      if (typeof window !== 'undefined') {
        (window as any).__silverSurferEngine = eng;
        (window as any).__silverSurfer3D = threeRendererRef.current;
      }

      if (status === 'playing' && !isBreakPausedRef.current) {
        // Space / Fly button / Swipe-up hold evaluation (suppressed after swipe-down/DIVE until finger lifts)
        if (!flySuppressedUntilReleaseRef.current) {
          if (spacePressTimeRef.current !== null && keysDownRef.current['Space']) {
            inputRef.current.flyHeld = true;
          }
          if (flyButtonPressTimeRef.current !== null && flyButtonPressTimeRef.current > 0) {
            inputRef.current.flyHeld = true;
          }
          if (gestureFlyRef.current) {
            inputRef.current.flyHeld = true;
          }
        } else {
          inputRef.current.flyHeld = false;
        }
        // Re-sync continuous accelerate & dive holds every frame so keyboard, button, and touch holds never drop
        inputRef.current.accelerate = Boolean(
          keysDownRef.current['KeyW'] ||
            keysDownRef.current['ArrowUp'] ||
            keysDownRef.current['ShiftLeft'] ||
            keysDownRef.current['ShiftRight'] ||
            virtualAccelerateRef.current ||
            gestureBoostRef.current,
        );
        inputRef.current.dive = Boolean(
          keysDownRef.current['KeyS'] ||
            keysDownRef.current['ArrowDown'] ||
            virtualDiveRef.current ||
            gestureDiveRef.current,
        );

        const result = stepSilverSurfer(eng, dt, inputRef.current, muted);
        updateSurferThrusterAudio({
          active: eng.state === 'running',
          flying: Boolean(eng.player.thrusting),
          accelerating: Boolean(eng.accelerating),
          muted,
          speed: eng.effectiveSpeed,
          grounded: eng.player.grounded,
          jetpack: eng.powers.jetpack > 0,
          surfing: Boolean(eng.starshipSurfActive),
          drafting: Boolean(eng.draftActive),
          boost: eng.player.boostBlend,
        });

        // Reset one-frame triggers
        inputRef.current.steerLeftTrigger = false;
        inputRef.current.steerRightTrigger = false;
        inputRef.current.rollLeftTrigger = false;
        inputRef.current.rollRightTrigger = false;
        inputRef.current.rollInPlaceTrigger = false;
        inputRef.current.hopTrigger = false;
        inputRef.current.fastFallTrigger = false;

        syncHudFromEngine(eng, result.crashed);

        if (result.crashed) {
          resetInputs();
          persistHighScore(eng.score, true);
          const reason =
            eng.crashHumanReason ||
            (result.crashVehicle
              ? formatCrashReason(result.crashVehicle.type)
              : 'Collided with traffic!');
          setCrashReason(reason);

          // Select random headline and quip for game over
          const randHead =
            GAME_OVER_HEADLINES[Math.floor(Math.random() * GAME_OVER_HEADLINES.length)];
          const randQ = GAME_OVER_QUIPS[Math.floor(Math.random() * GAME_OVER_QUIPS.length)];
          setGameOverHeadline(randHead);
          setGameOverQuip(randQ);

          if (flashcardsEnabled && !reviveUsed && activeCards.length > 0) {
            setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
            setStatus('revive-quiz');
          } else {
            finalizeRunCareer(eng);
            setStatus('gameover');
          }
        }
      } else {
        updateSurferThrusterAudio({ active: false, flying: false, accelerating: false, muted });
        if (status === 'gameover' || status === 'revive-quiz') {
          // Keep the tumble-onto-traffic crash animation playing under the overlay.
          stepSilverSurferCrash(eng, dt);
        }
      }

      // Render Three.js 3D scene
      const canvas = canvasRef.current;
      if (canvas) {
        if (!threeRendererRef.current) {
          try {
            threeRendererRef.current = new SilverSurfer3DRenderer(canvas);
          } catch {
            // safe in non-webgl test setups
          }
        }
        const renderer = threeRendererRef.current;
        if (renderer) {
          if (appliedPaintRef.current !== paintIdRef.current) {
            const pSpec = ROADSTER_PAINTS.find((p) => p.id === paintIdRef.current) ?? ROADSTER_PAINTS[0];
            renderer.setPlayerPaint(pSpec.hex, pSpec.metalness);
            appliedPaintRef.current = pSpec.id;
          }
          renderer.setNightMode(nightModeRef.current);
          renderer.setBiome(biomeRef.current);
          renderer.setGraphicsQuality(qualityRef.current);
          renderer.setCameraMode(cameraModeRef.current);
          renderer.render(
            eng,
            canvasDims.width,
            canvasDims.height,
            status === 'start',
          );
          if (renderer.isLoaded && !isLoadedRef.current) {
            isLoadedRef.current = true;
            setIsLoaded(true);
          }
        }

        // Event-driven Starbase pad telemetry, launch haptic rumble & synced Raptor / Mechazilla audio
        const launchRumble = renderer?.getLaunchRumble() ?? 0;
        if (
          status === 'playing' &&
          !isBreakPausedRef.current &&
          eng.state === 'running' &&
          launchRumble > 0.42 &&
          now - lastLaunchHapticAtRef.current >= 220
        ) {
          lastLaunchHapticAtRef.current = now;
          haptic('light');
        }
        const rawPadEvent =
          status === 'playing' &&
          !isBreakPausedRef.current &&
          eng.state === 'running' &&
          biomeRef.current === 'starbase'
            ? renderer?.getActiveStarbaseEvent() ?? null
            : null;
        const padEventKey = rawPadEvent
          ? `${rawPadEvent.kind}:${rawPadEvent.padName}:${rawPadEvent.label}`
          : '';
        if (padEventKey !== hudCacheRef.current.starbaseEventKey) {
          hudCacheRef.current.starbaseEventKey = padEventKey;
          setActiveStarbaseEvent(rawPadEvent ? { ...rawPadEvent } : null);
        }
        if (rawPadEvent && rawPadEvent.relDist <= 155) {
          if (
            !muted &&
            padEventKey !== lastStarbaseSoundKeyRef.current &&
            now - lastStarbaseSoundAtRef.current >= 10000
          ) {
            lastStarbaseSoundAtRef.current = now;
            lastStarbaseSoundKeyRef.current = padEventKey;
            const soundEffect =
              rawPadEvent.kind === 'booster_catch'
                ? 'booster_catch'
                : rawPadEvent.kind === 'ship_land'
                  ? 'ship_flip'
                  : 'starship_launch';
            playSilverSurferSound(soundEffect, false);
          }
        } else if (!rawPadEvent) {
          lastStarbaseSoundKeyRef.current = '';
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    activeCards.length,
    canvasDims.height,
    canvasDims.width,
    flashcardsEnabled,
    muted,
    resetInputs,
    reviveUsed,
    status,
    syncHudFromEngine,
  ]);

  // Flashcard revive handler
  function handleReviveAnswer(isCorrect: boolean) {
    if (currentCard && !isCorrect) {
      optionalStore?.recordCardMiss(currentCard.id, 'game');
    }
    setCardIndex((i) => i + 1);
    setQuestionSeed((s) => s + Math.floor(Math.random() * 1000) + 1);
    setWrittenDraft('');
    setReviveUsed(true);

    const eng = engineRef.current;
    if (isCorrect) {
      reviveSilverSurfer(eng);
      threeRendererRef.current?.snapCamera(eng);
      playSilverSurferSound('shield', muted);
      syncHudFromEngine(eng, true);
      setStatus('playing');
    } else {
      syncHudFromEngine(eng, true);
      finalizeRunCareer(eng);
      setStatus('gameover');
    }
  }

  if (typeof window !== 'undefined') {
    (window as any).__silverSurferHandleReviveAnswer = handleReviveAnswer;
  }

  const handleWrittenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedPrompt || !writtenDraft.trim()) return;
    const result = checkWrittenAnswer(writtenDraft, resolvedPrompt.answerText);
    handleReviveAnswer(result.correct);
  };

  // Subway-Surfers-style touch gesture recognizer:
  // - 18 px directional lock: 1 flick L/R = exactly 1 lane snap (never slides multiple lanes on a single flick)
  // - Swipe Up = instant Jump (quick flick) or Flight (hold), with mid-swipe Down cancellation into fast-fall slam
  // - Swipe Down = latched fast-fall dive / slam (overrides active hop/fly/roll — never barrel-rolls upward!)
  // - Hold stationary >= 150 ms = Boost; smoothly yields to a dodge flick if finger moves >= 18 px
  // - Double-tap = Hoverboard shield (or Barrel Roll); Two fingers on stage = Fly
  const beginStageGesture = (x: number, y: number, id: number | null, touchCount: number, target: EventTarget | null) => {
    if (statusRef.current !== 'playing' || isBreakPausedRef.current) return;
    if (target instanceof Element && target.closest('button, a, input, [role="button"]')) return;
    const g = gestureRef.current;
    if (g.holdTimer !== null) {
      window.clearTimeout(g.holdTimer);
      g.holdTimer = null;
    }
    if (
      touchCount >= 2 &&
      boostTouchIdRef.current === null &&
      flyTouchIdRef.current === null &&
      diveTouchIdRef.current === null
    ) {
      if (!gestureFlyRef.current) inputRef.current.hopTrigger = true;
      gestureFlyRef.current = true;
      inputRef.current.flyHeld = true;
      g.active = true;
      g.locked = 'up';
      return;
    }
    g.active = true;
    g.touchId = id;
    g.startX = x;
    g.startY = y;
    g.minY = y;
    g.startTime = performance.now();
    g.locked = 'none';
    g.wasHolding = false;
    g.holdTimer = window.setTimeout(() => {
      const cur = gestureRef.current;
      if (!cur.active || cur.locked !== 'none') return;
      cur.wasHolding = true;
      gestureBoostRef.current = true;
      inputRef.current.accelerate = true;
    }, 150);
  };

  const moveStageGesture = (x: number, y: number) => {
    if (statusRef.current !== 'playing') return;
    const g = gestureRef.current;
    if (!g.active) return;

    if (g.locked === 'up') {
      g.minY = Math.min(g.minY, y);
      if (y - g.minY >= 26) {
        g.locked = 'down';
        flySuppressedUntilReleaseRef.current = true;
        flyButtonPressTimeRef.current = null;
        gestureFlyRef.current = false;
        inputRef.current.hopTrigger = false;
        inputRef.current.flyHeld = false;
        gestureDiveRef.current = true;
        inputRef.current.dive = true;
        inputRef.current.fastFallTrigger = true;
        if (
          !engineRef.current.player.grounded ||
          engineRef.current.player.y > 0.05 ||
          engineRef.current.player.ridingStarshipId >= 0
        ) {
          playSilverSurferSound('dive', mutedRef.current);
        }
        haptic('light');
      }
      return;
    }
    if (g.locked !== 'none') return;

    const dx = x - g.startX;
    const dy = y - g.startY;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const SWIPE_PX = 18;

    if (adx >= SWIPE_PX && adx >= ady * 1.12) {
      if (g.holdTimer !== null) {
        window.clearTimeout(g.holdTimer);
        g.holdTimer = null;
      }
      g.locked = 'h';
      if (triggerLaneChange(engineRef.current, dx < 0 ? -1 : 1)) {
        haptic('selection');
      }
      return;
    }
    if (dy <= -SWIPE_PX && ady > adx * 1.05) {
      if (g.holdTimer !== null) {
        window.clearTimeout(g.holdTimer);
        g.holdTimer = null;
      }
      g.locked = 'up';
      g.minY = y;
      flySuppressedUntilReleaseRef.current = false;
      gestureDiveRef.current = false;
      inputRef.current.dive = false;
      inputRef.current.fastFallTrigger = false;
      inputRef.current.hopTrigger = true;
      gestureFlyRef.current = true;
      inputRef.current.flyHeld = true;
      haptic('light');
      return;
    }
    if (dy >= SWIPE_PX && ady > adx * 1.05) {
      if (g.holdTimer !== null) {
        window.clearTimeout(g.holdTimer);
        g.holdTimer = null;
      }
      g.locked = 'down';
      flySuppressedUntilReleaseRef.current = true;
      flyButtonPressTimeRef.current = null;
      gestureFlyRef.current = false;
      inputRef.current.hopTrigger = false;
      inputRef.current.flyHeld = false;
      gestureDiveRef.current = true;
      inputRef.current.dive = true;
      inputRef.current.fastFallTrigger = true;
      if (
        !engineRef.current.player.grounded ||
        engineRef.current.player.y > 0.05 ||
        engineRef.current.player.ridingStarshipId >= 0
      ) {
        playSilverSurferSound('dive', mutedRef.current);
      }
      haptic('light');
    }
  };

  const endStageGesture = (x: number, y: number, releasedId: number | null, remainingTouches: number) => {
    const g = gestureRef.current;
    if (g.touchId !== null && releasedId !== null && releasedId !== g.touchId && remainingTouches > 0) {
      return;
    }
    if (g.active && g.locked === 'none' && !g.wasHolding && statusRef.current === 'playing') {
      const elapsed = performance.now() - g.startTime;
      const moved = Math.hypot(x - g.startX, y - g.startY);
      if (elapsed < 220 && moved < 16) {
        const now = performance.now();
        if (now - lastTapTimeRef.current < 280) {
          lastTapTimeRef.current = 0;
          if (activateHoverboardCharge(engineRef.current, mutedRef.current)) {
            syncHudFromEngine(engineRef.current, true);
          } else {
            inputRef.current.rollInPlaceTrigger = true;
          }
        } else {
          lastTapTimeRef.current = now;
        }
      }
    }
    if (g.holdTimer !== null) {
      window.clearTimeout(g.holdTimer);
      g.holdTimer = null;
    }
    g.active = false;
    g.touchId = null;
    g.locked = 'none';
    gestureBoostRef.current = false;
    gestureFlyRef.current = false;
    gestureDiveRef.current = false;
    inputRef.current.dive = Boolean(
      keysDownRef.current['KeyS'] || keysDownRef.current['ArrowDown'] || virtualDiveRef.current,
    );
    inputRef.current.flyHeld =
      !flySuppressedUntilReleaseRef.current &&
      Boolean(keysDownRef.current['Space'] || flyTouchIdRef.current !== null || flyButtonPressTimeRef.current);
  };

  const gestureHandlersRef = useRef({
    begin: beginStageGesture,
    move: moveStageGesture,
    end: endStageGesture,
  });
  gestureHandlersRef.current = {
    begin: beginStageGesture,
    move: moveStageGesture,
    end: endStageGesture,
  };

  // Native non-passive touch listeners ensure iOS Safari & Android Chrome never delay or scroll-hijack swipes.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      lastTouchEventAtRef.current = performance.now();
      const targetBtn = e.target instanceof Element && Boolean(e.target.closest('button, a, input, [role="button"]'));
      if (!targetBtn && statusRef.current === 'playing' && e.cancelable) {
        e.preventDefault();
      }
      const list = Array.from(e.changedTouches ?? e.touches ?? []);
      const nonBtn = list.filter(
        (it) =>
          it.identifier !== boostTouchIdRef.current &&
          it.identifier !== flyTouchIdRef.current &&
          it.identifier !== diveTouchIdRef.current,
      );
      const t = nonBtn[0];
      if (t) {
        gestureHandlersRef.current.begin(
          t.clientX,
          t.clientY,
          t.identifier ?? null,
          e.touches?.length ?? 1,
          e.target,
        );
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      lastTouchEventAtRef.current = performance.now();
      if (gestureRef.current.active && e.cancelable) {
        e.preventDefault();
      }
      const g = gestureRef.current;
      if (!g.active) return;
      const touches = e.touches?.length ? Array.from(e.touches) : Array.from(e.changedTouches ?? []);
      const t =
        (g.touchId !== null ? touches.find((it) => it.identifier === g.touchId) : undefined) ??
        touches.find(
          (it) =>
            it.identifier !== boostTouchIdRef.current &&
            it.identifier !== flyTouchIdRef.current &&
            it.identifier !== diveTouchIdRef.current,
        );
      if (t) gestureHandlersRef.current.move(t.clientX, t.clientY);
    };

    const onTouchEnd = (e: TouchEvent) => {
      lastTouchEventAtRef.current = performance.now();
      const g = gestureRef.current;
      const changed = Array.from(e.changedTouches ?? []);
      const match = g.touchId !== null ? changed.find((it) => it.identifier === g.touchId) : changed[0];
      const t = match ?? changed[0];
      gestureHandlersRef.current.end(
        t ? t.clientX : g.startX,
        t ? t.clientY : g.startY,
        t?.identifier ?? null,
        e.touches?.length ?? 0,
      );
    };

    const onTouchCancel = (e: TouchEvent) => {
      const g = gestureRef.current;
      const changed = Array.from(e.changedTouches ?? []);
      const t = (g.touchId !== null ? changed.find((it) => it.identifier === g.touchId) : undefined) ?? changed[0];
      gestureHandlersRef.current.end(
        t ? t.clientX : g.startX,
        t ? t.clientY : g.startY,
        t?.identifier ?? null,
        e.touches?.length ?? 0,
      );
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  const distContribution = Math.max(0, distPoints);
  const boltContribution = Math.min(Math.max(0, eventPoints), bolts * 10);
  const stuntContribution = Math.max(0, eventPoints - boltContribution);
  const totalContribution = Math.max(1, distContribution + boltContribution + stuntContribution);
  const distPct = (distContribution / totalContribution) * 100;
  const boltPct = (boltContribution / totalContribution) * 100;
  const stuntPct = Math.max(0, 100 - distPct - boltPct);
  const cameraLabel = `CAM: ${cameraMode.toUpperCase()}`;

  return (
    <div
      ref={modeRootRef}
      data-testid="silver-surfer-mode"
      // Focusable so hardware keyboards (iPad) deliver key events to the game after a tap
      tabIndex={-1}
      onPointerDown={(e) => {
        const t = e.target as HTMLElement;
        if (!t.closest('input, textarea, select, [contenteditable="true"]')) {
          modeRootRef.current?.focus({ preventScroll: true });
        }
      }}
      style={{ touchAction: 'none', outline: 'none' }}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[100] w-screen h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between p-0 bg-[#141413] text-[#FAF9F5]'
          : 'relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-0 pb-0 sm:px-4 sm:pb-3 bg-[#141413] text-[#FAF9F5]'
      }
    >
      {/* Top Header bar: Exit, Pool Selector, Break Timer, Pure Arcade toggle, Fullscreen, Mute */}
      {!isFullscreen && (
        <header
          className="relative shrink-0 w-full max-w-5xl mx-auto z-40 px-2 sm:px-0"
          style={{
            paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.25rem)',
          }}
        >
        <div className="flex flex-nowrap items-center justify-between gap-1 sm:gap-2 rounded-md px-1.5 sm:px-3.5 py-1 sm:py-1.5 bg-[#141413]/90 border border-stone-800 text-stone-200 sm:backdrop-blur-md">
          {/* Left: Back to Study / Games Hub */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(onExit || onBackToStudy) && (
              <button
                type="button"
                data-testid="silversurfer-header-exit"
                onClick={onExit ?? handleBackToStudy}
                className="inline-flex h-9 w-9 sm:w-auto sm:min-h-[36px] sm:h-9 px-0 sm:px-3.5 gap-1.5 shrink-0 items-center justify-center rounded-full border border-stone-700 bg-stone-800/80 text-xs font-semibold text-stone-200 hover:text-white hover:bg-stone-700 active:scale-95 transition-all cursor-pointer"
                aria-label="Back to Study"
                title="Back to Study"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Back to Study</span>
              </button>
            )}
            <div className="hidden sm:flex flex-col min-w-0 pl-0.5">
              <span className="text-[10px] sm:text-[11px] font-mono font-bold tracking-wider uppercase text-stone-300 whitespace-nowrap">
                <span className="sm:hidden">SURFER</span>
                <span className="hidden sm:inline">SILVER SURFER</span>
              </span>
              <span className="hidden sm:inline text-[10px] text-stone-400 font-mono">
                5-LANE FREEWAY
              </span>
            </div>
          </div>

          {/* Right: Pool Selector, Break Timer, Pure Arcade toggle, Mute */}
          <div className="flex items-center gap-1 sm:gap-1.5 text-xs min-w-0 flex-1 sm:flex-initial justify-end">
            {onSelectSource && (
              <div
                data-testid="silversurfer-pool-selector"
                className="min-w-0 max-sm:[&_button[aria-haspopup='listbox']]:!bg-stone-800/90 max-sm:[&_button[aria-haspopup='listbox']]:!text-stone-100 max-sm:[&_button[aria-haspopup='listbox']]:!border-stone-700"
              >
                <StudySourceSelector
                  currentDeckId={deck.id}
                  currentDeckName={deck.name}
                  onSelectSource={onSelectSource}
                  compact
                  align="right"
                />
              </div>
            )}

            <GameBreakTimerBar onBackToStudy={handleBackToStudy} onPauseStateChange={setIsBreakPaused} />

            <button
              type="button"
              data-testid="silversurfer-flashcards-toggle"
              onClick={handleToggleFlashcards}
              className={`inline-flex h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3.5 items-center justify-center gap-1 sm:gap-1.5 rounded-full border text-xs font-semibold active:scale-95 transition-all cursor-pointer shrink-0 ${
                flashcardsEnabled
                  ? 'border-emerald-600/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-amber-600/60 bg-amber-950/40 text-amber-300'
              }`}
              aria-label={
                flashcardsEnabled
                  ? 'Flashcards active (Click for Pure Arcade mode)'
                  : 'Pure Arcade active (Click to enable Flashcards)'
              }
              title={
                flashcardsEnabled
                  ? 'Cards on revive · 1 revive per run'
                  : 'Pure Arcade mode'
              }
            >
              <Zap className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {flashcardsEnabled ? 'Cards on revive' : 'Pure Arcade'}
              </span>
              <span className="sm:hidden">{flashcardsEnabled ? 'Cards' : 'Arcade'}</span>
            </button>

            <button
              type="button"
              data-testid="silversurfer-header-fullscreen-toggle"
              onClick={handleToggleFullscreen}
              className="inline-flex h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 items-center justify-center rounded-full border border-stone-800 bg-stone-900 text-stone-300 hover:text-white active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              data-testid="silversurfer-mute-toggle"
              onClick={handleToggleMute}
              className="inline-flex h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 items-center justify-center rounded-full border border-stone-800 bg-stone-900 text-stone-300 hover:text-white active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
        </header>
      )}

      {/* Main Viewport */}
      <div
        ref={stageWrapperRef}
        className={
          isFullscreen
            ? 'relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center'
            : 'relative z-10 flex-1 min-h-0 w-full max-w-5xl mx-auto my-0 sm:my-1.5 flex flex-col items-center justify-center'
        }
      >
        <div
          ref={stageRef}
          data-testid="silversurfer-stage"
          onPointerDown={(e) => {
            if (e.pointerType !== 'touch') return;
            if (gestureRef.current.active || performance.now() - lastTouchEventAtRef.current < 60) return;
            beginStageGesture(e.clientX, e.clientY, e.pointerId ?? null, 1, e.target);
          }}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch' || performance.now() - lastTouchEventAtRef.current < 60) return;
            moveStageGesture(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (e.pointerType !== 'touch' || performance.now() - lastTouchEventAtRef.current < 60) return;
            endStageGesture(e.clientX, e.clientY, e.pointerId ?? null, 0);
          }}
          onPointerCancel={(e) => {
            if (e.pointerType !== 'touch' || performance.now() - lastTouchEventAtRef.current < 60) return;
            endStageGesture(e.clientX, e.clientY, e.pointerId ?? null, 0);
          }}
          className={`relative w-full h-full bg-[#090d16] overflow-hidden shadow-2xl flex items-center justify-center touch-none ${
            isFullscreen ? 'rounded-none border-0' : 'rounded-none sm:rounded-xl border-0 sm:border border-stone-800'
          }`}
        >
          <canvas
            ref={canvasRef}
            data-testid="silver-surfer-canvas"
            style={{ width: '100%', height: '100%', touchAction: 'none' }}
            className="w-full h-full block touch-none select-none"
          />

          {/* Section 9 HUD in play */}
          {status === 'playing' && (
            <>
              {/* Top-Left: Carbon editorial telemetry plate (SCORE, x1/x2, M, MPH, AIR bar) */}
              <div className="absolute top-3 left-3 z-20 flex flex-col gap-1 pointer-events-none">
                <div className="rounded-md border border-stone-200/15 bg-[#141413]/80 px-2 sm:px-2.5 py-1.5 sm:py-2 max-w-[162px] sm:max-w-none text-[#FAF9F5] sm:backdrop-blur-md">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[10px] font-mono font-bold tracking-[0.14em] uppercase text-stone-400">
                      SCORE
                    </span>
                    <span
                      data-testid="silversurfer-multiplier"
                      className={`text-[11px] font-mono font-extrabold ${
                        multiplier > 1 ? 'text-fuchsia-300' : 'text-amber-300'
                      }`}
                    >
                      x{multiplier}
                    </span>
                  </div>
                  <div
                    data-testid="silversurfer-score"
                    className="text-2xl sm:text-3xl font-mono font-black tracking-tight tabular-nums leading-none mt-0.5 text-[#FAF9F5]"
                  >
                    {score.toLocaleString()}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:gap-2 text-[10px] sm:text-[11px] font-mono font-semibold text-stone-200 tracking-wide tabular-nums">
                    <span data-testid="silversurfer-distance">{distance.toLocaleString()} M</span>
                    <span className="text-stone-600">·</span>
                    <span data-testid="silversurfer-speed" className="text-stone-300">{mph} MPH</span>
                    {altitude >= 0.6 && (
                      <>
                        <span className="text-stone-600">·</span>
                        <span data-testid="silversurfer-altitude" className="text-sky-300">
                          ALT {altitude.toFixed(1)}M
                        </span>
                      </>
                    )}
                  </div>

                  {/* AIR meter: thin bar; crisp ivory when high, terracotta-crimson when low */}
                  <div
                    data-testid="silversurfer-air-meter"
                    className="mt-1.5 flex items-center gap-1.5 w-28 sm:w-40"
                  >
                    <span
                      className={`text-[10px] font-mono font-bold tracking-wider ${
                        airMeter <= 20 && altitude >= 0.6 ? 'text-[#D95338] animate-pulse' : 'text-stone-300'
                      }`}
                    >
                      AIR
                    </span>
                    <div className="relative flex-1 h-1.5 bg-white/10 rounded-sm overflow-hidden border border-white/15">
                      <div
                        data-testid="silversurfer-air-fill"
                        style={{ width: `${Math.max(0, Math.min(100, airMeter))}%` }}
                        className={`h-full transition-all duration-75 ${
                          airMeter <= 25 ? 'bg-[#D95338]' : 'bg-[#FAF9F5]'
                        }`}
                      />
                    </div>
                  </div>
                </div>
                {starshipSurfActive && (
                  <div
                    data-testid="silversurfer-surf-badge"
                    className="inline-flex w-fit items-center gap-1.5 rounded-md border border-sky-400/75 bg-[#141413]/90 px-2 py-0.5 text-[10px] font-mono font-extrabold tracking-wider text-sky-200 sm:backdrop-blur-md"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-300 animate-pulse" />
                    <span>★ STARSHIP SURF · +AIR</span>
                  </div>
                )}
                {draftActive && !starshipSurfActive && (
                  <div
                    data-testid="silversurfer-draft-badge"
                    className="inline-flex w-fit items-center gap-1.5 rounded-md border border-sky-400/60 bg-[#141413]/90 px-2 py-0.5 text-[10px] font-mono font-extrabold tracking-wider text-sky-200 sm:backdrop-blur-md"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                    <span>DRAFT · +AIR</span>
                  </div>
                )}
                {invulnTimer > 0 && (
                  <div
                    data-testid="silversurfer-invuln-badge"
                    className="inline-flex w-fit items-center gap-1 rounded-md border border-cyan-400/50 bg-[#141413]/90 px-2 py-0.5 text-[10px] font-mono font-extrabold tracking-wider text-cyan-200 sm:backdrop-blur-md"
                  >
                    <span>SHIELD {invulnTimer.toFixed(1)}S</span>
                  </div>
                )}
                {(isAccelerating || overdriveActive) && (
                  <div className="flex flex-wrap items-center gap-1">
                    {isAccelerating && (
                      <div
                        data-testid="silversurfer-boost-badge"
                        className="inline-flex w-fit items-center gap-1.5 rounded-md border border-[#D95338]/70 bg-[#141413]/90 px-2 py-0.5 text-[10px] font-mono font-extrabold tracking-wider text-[#FAF9F5] sm:backdrop-blur-md"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-[#D95338] animate-pulse" />
                        <span>BOOST</span>
                      </div>
                    )}
                    {overdriveActive && (
                      <div
                        data-testid="silversurfer-overdrive-badge"
                        className="inline-flex w-fit items-center gap-1.5 rounded-md border border-emerald-400/70 bg-[#141413]/90 px-2 py-0.5 text-[10px] font-mono font-extrabold tracking-wider text-emerald-300 sm:backdrop-blur-md"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span>OVERDRIVE</span>
                      </div>
                    )}
                  </div>
                )}
                {[
                  { key: 'jetpack' as const, label: 'JETPACK', val: powers.jetpack, max: POWERUP.jetpackSeconds, bar: 'bg-amber-400', text: 'text-amber-300' },
                  { key: 'sneakers' as const, label: 'SNEAKERS', val: powers.sneakers, max: POWERUP.sneakersSeconds, bar: 'bg-emerald-400', text: 'text-emerald-300' },
                  { key: 'magnet' as const, label: 'MAGNET', val: powers.magnet, max: POWERUP.magnetSeconds, bar: 'bg-rose-400', text: 'text-rose-300' },
                  { key: 'hoverboard' as const, label: 'BOARD', val: powers.hoverboard, max: POWERUP.hoverboardSeconds, bar: 'bg-cyan-400', text: 'text-cyan-300' },
                ]
                  .filter((pw) => pw.val > 0)
                  .map((pw) => (
                    <div
                      key={pw.key}
                      data-testid={`silversurfer-powerup-${pw.key}`}
                      className="flex flex-col gap-0.5 w-36 sm:w-44 rounded-md border border-stone-200/15 bg-[#141413]/85 px-2 py-1 sm:backdrop-blur-md"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono font-bold tracking-wider uppercase tabular-nums">
                        <span className={pw.text}>{pw.label}</span>
                        <span className="text-stone-200">{pw.val.toFixed(1)}S</span>
                      </div>
                      <div className="h-1 w-full rounded-sm bg-white/15 overflow-hidden">
                        <div
                          style={{ width: `${Math.max(0, Math.min(100, (pw.val / pw.max) * 100))}%` }}
                          className={`h-full transition-all duration-75 ${pw.bar}`}
                        />
                      </div>
                    </div>
                  ))}
                {hoverboardCharges > 0 && powers.hoverboard <= 0 && (
                  <button
                    type="button"
                    data-testid="silversurfer-hoverboard-btn"
                    onClick={() => {
                      if (activateHoverboardCharge(engineRef.current, muted)) {
                        syncHudFromEngine(engineRef.current, true);
                      }
                    }}
                    className="pointer-events-auto inline-flex w-fit items-center gap-1.5 rounded-md border border-cyan-400/50 bg-[#141413]/90 px-2.5 py-1 text-[10px] font-mono font-bold tracking-wider uppercase text-cyan-200 hover:bg-cyan-950/80 active:scale-95 transition cursor-pointer sm:backdrop-blur-md"
                  >
                    <span>BOARD x{hoverboardCharges}</span>
                    <span className="text-cyan-400/80">[B]</span>
                  </button>
                )}
              </div>

              {/* Vertical Airspace Altitude Tape */}
              {(altitude >= 0.6 || powers.jetpack > 0) && (
                <AirspaceAltitudeTape altitude={altitude} />
              )}

              {/* Top-Right: Carbon ⚡ + bolt count, Pause button & live Starbase pad telemetry whisper */}
              <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-none">
                <div className="flex items-center gap-1.5 pointer-events-auto">
                  <div
                    data-testid="silversurfer-bolts-count"
                    className="inline-flex min-h-[40px] h-10 sm:min-h-[36px] sm:h-9 items-center gap-1 rounded-md bg-[#141413]/85 border border-stone-200/15 px-3 text-xs font-mono font-bold tabular-nums text-amber-400 sm:backdrop-blur-md"
                  >
                    <span>⚡</span>
                    <span>{bolts}</span>
                  </div>

                  <button
                    type="button"
                    data-testid="silversurfer-hud-fullscreen-toggle"
                    onClick={handleToggleFullscreen}
                    className="min-h-[40px] min-w-[40px] h-10 w-10 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] flex items-center justify-center hover:bg-stone-800 active:scale-95 transition cursor-pointer sm:backdrop-blur-md"
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                    title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
                  >
                    {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </button>

                  <button
                    type="button"
                    data-testid="silversurfer-pause-toggle"
                    onClick={handleTogglePause}
                    className="min-h-[40px] min-w-[40px] h-10 w-10 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] flex items-center justify-center hover:bg-stone-800 active:scale-95 transition cursor-pointer sm:backdrop-blur-md"
                    aria-label="Pause Game"
                  >
                    <Pause className="h-4 w-4" />
                  </button>
                </div>

                {biome === 'starbase' && activeStarbaseEvent && (
                  <div
                    data-testid="silversurfer-starbase-event"
                    className="inline-flex max-w-[185px] sm:max-w-none items-center gap-1.5 rounded-md border border-stone-800 bg-[#141413]/85 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-stone-300 transition-opacity duration-200 ease-out sm:backdrop-blur-md"
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        activeStarbaseEvent.kind === 'launch'
                          ? 'bg-[#D97757]'
                          : activeStarbaseEvent.kind === 'booster_catch'
                            ? 'bg-amber-400'
                            : 'bg-sky-300'
                      }`}
                    />
                    <span className="truncate">
                      {activeStarbaseEvent.padName} ·{' '}
                      <span className="text-[#FAF9F5]">{activeStarbaseEvent.label}</span>
                    </span>
                  </div>
                )}
              </div>

              {/* Minimalist 5-lane tactical horizon radar for approaching Starships, rings, ramps, COPV refills, powerups & threats */}
              <div
                data-testid="silversurfer-lane-radar"
                className="pointer-events-none absolute top-[116px] sm:top-7 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 rounded-md border border-stone-200/15 bg-[#141413]/80 px-1.5 py-0.5 sm:backdrop-blur-md"
              >
                {laneRadar.map((pip, idx) => {
                  const isHere = idx === playerLane;
                  return (
                    <div
                      key={`radar-${idx}`}
                      className={`flex items-center justify-center w-3.5 h-3.5 rounded-sm font-mono text-[9px] font-black leading-none border-b ${
                        isHere ? 'border-[#FAF9F5] bg-white/10' : 'border-stone-500/30'
                      }`}
                    >
                      {pip === 'starship' ? (
                        <span className="text-sky-300">★</span>
                      ) : pip === 'ring' ? (
                        <span className="text-emerald-300">◎</span>
                      ) : pip === 'ramp' ? (
                        <span className="text-[#D97757]">▲</span>
                      ) : pip === 'air' ? (
                        <span className="text-cyan-300">●</span>
                      ) : pip === 'powerup' ? (
                        <span className="text-amber-300">◆</span>
                      ) : pip === 'threat' ? (
                        <span className="text-[#D95338]/85">▪</span>
                      ) : (
                        <span className="text-stone-600">·</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Upper-center Bellyflop Starship aerial obstacle alert */}
              {starshipWarning && !bigAirBanner && (
                <div
                  data-testid="silversurfer-starship-warning"
                  className="pointer-events-none absolute top-[22%] sm:top-[13%] inset-x-0 z-30 flex items-center justify-center"
                >
                  <div className="inline-flex items-center gap-2 rounded-md border border-[#D95338]/80 bg-[#141413]/90 px-3 py-1 text-[11px] font-mono font-bold tracking-[0.14em] uppercase text-[#FAF9F5]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D95338] animate-pulse" />
                    <span>
                      ▲ STARSHIP BELLYFLOP · {starshipWarning.lane <= 1 ? 'LEFT' : starshipWarning.lane === 2 ? 'CENTER' : 'RIGHT'} · SURF TOP
                    </span>
                  </div>
                </div>
              )}

              {/* Subtle first-run mobile gesture cue */}
              {!hasSwiped && (
                <div className="sm:hidden pointer-events-none absolute bottom-16 inset-x-0 z-20 flex justify-center">
                  <div className="rounded-md border border-stone-200/15 bg-[#141413]/75 px-2.5 py-1 text-[10px] font-mono tracking-wider uppercase text-stone-300">
                    ‹ SWIPE LANES · UP FLY · DOWN DIVE ›
                  </div>
                </div>
              )}

              {/* Unified Editorial Upper-Center Toast Slot (strict single-callout priority) */}
              {bigAirBanner ? (
                <div
                  data-testid="silversurfer-big-air-banner"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex flex-col items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="rounded-md bg-[#141413]/95 border border-amber-400/75 px-5 py-2 text-center transition-all duration-200 ease-out sm:backdrop-blur-md">
                    <div className="text-xs font-mono font-black uppercase text-amber-300 tracking-[0.18em]">
                      BIG AIR {bigAirBanner.seconds}S
                    </div>
                    <div className="text-base font-mono font-extrabold text-[#FAF9F5] tabular-nums">
                      +{bigAirBanner.points}
                    </div>
                  </div>
                </div>
              ) : powerupBanner ? (
                <div
                  data-testid="silversurfer-powerup-banner"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="inline-flex items-center gap-2.5 rounded-md bg-[#141413]/95 border border-stone-200/20 px-4 py-1.5 text-center sm:backdrop-blur-md">
                    <span className="text-[11px] font-mono font-extrabold text-[#FAF9F5] tracking-[0.2em] uppercase">
                      {powerupBanner.title}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-amber-300 tracking-wider uppercase">
                      {powerupBanner.subtitle}
                    </span>
                  </div>
                </div>
              ) : stuntCallout ? (
                <div
                  data-testid="silversurfer-stunt-callout"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div
                    className={`inline-flex items-center gap-2 rounded-md bg-[#141413]/95 border px-3.5 py-1.5 text-[11px] font-mono font-bold tracking-[0.16em] uppercase text-[#FAF9F5] sm:backdrop-blur-md ${
                      stuntCallout.kind === 'ring'
                        ? 'border-emerald-400/75'
                        : stuntCallout.kind === 'roof_bounce' || stuntCallout.kind === 'starship_launch'
                          ? 'border-amber-400/75'
                          : 'border-sky-400/75'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        stuntCallout.kind === 'ring'
                          ? 'bg-emerald-400'
                          : stuntCallout.kind === 'roof_bounce' || stuntCallout.kind === 'starship_launch'
                            ? 'bg-amber-400'
                            : 'bg-sky-300'
                      }`}
                    />
                    <span>{stuntCallout.label}</span>
                    <span className="text-stone-500">·</span>
                    <span
                      className={`tabular-nums ${
                        stuntCallout.kind === 'ring'
                          ? 'text-emerald-300'
                          : stuntCallout.kind === 'roof_bounce' || stuntCallout.kind === 'starship_launch'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                      }`}
                    >
                      {stuntCallout.detail}
                    </span>
                  </div>
                </div>
              ) : rollBanner ? (
                <div
                  data-testid="silversurfer-roll-banner"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="inline-flex items-center gap-2.5 rounded-md bg-[#141413]/90 border border-stone-200/20 px-4 py-1.5 text-center sm:backdrop-blur-md">
                    <span className="text-[11px] font-mono font-extrabold text-[#FAF9F5] tracking-[0.22em]">
                      BARREL ROLL
                    </span>
                    <span className="text-xs font-mono font-bold text-stone-300 tabular-nums">
                      +{rollBanner.points}
                    </span>
                  </div>
                </div>
              ) : !starshipWarning && nearMissCallout ? (
                <div
                  data-testid="silversurfer-nearmiss-badge"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="inline-flex items-center gap-2 rounded-md border border-[#D95338]/75 bg-[#141413]/90 px-3 py-1 text-[11px] font-mono font-bold tracking-[0.16em] uppercase text-[#FAF9F5]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D95338]" />
                    <span>CLOSE CALL{nearMissCallout.streak > 1 ? ` ×${nearMissCallout.streak}` : ''}</span>
                    <span className="text-sky-300">+AIR</span>
                  </div>
                </div>
              ) : !starshipWarning && milestoneBanner ? (
                <div
                  data-testid="silversurfer-milestone-banner"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="inline-flex items-center gap-2 rounded-md border border-stone-200/20 bg-[#141413]/85 px-3 py-1 text-[11px] font-mono font-bold tracking-[0.16em] uppercase text-[#FAF9F5]">
                    <span className="text-[#D97757] tabular-nums">{milestoneBanner.dist.toLocaleString()} M</span>
                    <span className="text-stone-500">·</span>
                    <span>{milestoneBanner.label}</span>
                  </div>
                </div>
              ) : !starshipWarning && airRefillBanner ? (
                <div
                  data-testid="silversurfer-air-refill-banner"
                  className="pointer-events-none absolute top-[29%] sm:top-[19%] inset-x-0 z-30 flex items-center justify-center transition-all duration-200 ease-out"
                >
                  <div className="inline-flex items-center gap-2 rounded-md border border-sky-400/75 bg-[#141413]/90 px-3 py-1 text-[11px] font-mono font-bold tracking-[0.14em] uppercase text-[#FAF9F5]">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
                    <span className="text-sky-300 tabular-nums">+{airRefillBanner.amount} AIR</span>
                    <span className="text-stone-500">·</span>
                    <span>COPV REFILL</span>
                  </div>
                </div>
              ) : null}

              {/* Section 2 & 9 Touch controls (clean mobile ergonomics + desktop button bar) */}
              <div className="absolute bottom-2.5 sm:bottom-3 inset-x-2.5 sm:inset-x-3 z-20 flex items-end justify-between gap-2 pointer-events-none">
                {/* Bottom-left: ROLL L (roll+turn), ROLL (R in-place), DIVE (fast-fall/duck), ◀, ▶ */}
                <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center pointer-events-auto">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-roll-left"
                      onClick={() => triggerBarrelRoll(engineRef.current, -1, muted, true)}
                      title="Barrel roll + steer left (Q)"
                      className="hidden sm:inline-flex min-h-[36px] h-9 px-3 items-center justify-center rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md"
                    >
                      ROLL L
                    </button>
                    <button
                      type="button"
                      data-testid="silversurfer-roll-inplace"
                      onClick={() =>
                        triggerBarrelRoll(
                          engineRef.current,
                          engineRef.current.barrelRollsCount % 2 === 0 ? 1 : -1,
                          muted,
                          false,
                        )
                      }
                      title="Barrel roll in place (R)"
                      className="min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-3 sm:px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-[11px] sm:text-xs font-bold active:scale-95 transition cursor-pointer sm:backdrop-blur-md"
                    >
                      ROLL
                    </button>
                    <button
                      type="button"
                      data-testid="silversurfer-dive-btn"
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'touch') return;
                        e.preventDefault();
                        flySuppressedUntilReleaseRef.current = true;
                        flyButtonPressTimeRef.current = null;
                        gestureFlyRef.current = false;
                        virtualDiveRef.current = true;
                        inputRef.current.fastFallTrigger = true;
                        inputRef.current.hopTrigger = false;
                        inputRef.current.flyHeld = false;
                        inputRef.current.dive = true;
                        if (!engineRef.current.player.grounded || engineRef.current.player.y > 0.05) {
                          playSilverSurferSound('dive', muted);
                        }
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerType === 'touch') return;
                        virtualDiveRef.current = false;
                        inputRef.current.flyHeld =
                          !flySuppressedUntilReleaseRef.current &&
                          Boolean(keysDownRef.current['Space'] || flyTouchIdRef.current !== null || flyButtonPressTimeRef.current || gestureFlyRef.current);
                      }}
                      onPointerCancel={(e) => {
                        if (e.pointerType === 'touch') return;
                        virtualDiveRef.current = false;
                      }}
                      onMouseDown={(e) => {
                        if (performance.now() - lastTouchEventAtRef.current < 120) return;
                        e.preventDefault();
                        flySuppressedUntilReleaseRef.current = true;
                        flyButtonPressTimeRef.current = null;
                        gestureFlyRef.current = false;
                        virtualDiveRef.current = true;
                        inputRef.current.fastFallTrigger = true;
                        inputRef.current.hopTrigger = false;
                        inputRef.current.flyHeld = false;
                        inputRef.current.dive = true;
                      }}
                      onTouchStart={(e) => {
                        lastTouchEventAtRef.current = performance.now();
                        e.stopPropagation();
                        if (e.cancelable) e.preventDefault();
                        const t = e.changedTouches?.[0];
                        diveTouchIdRef.current = t?.identifier ?? null;
                        flySuppressedUntilReleaseRef.current = true;
                        flyButtonPressTimeRef.current = null;
                        virtualDiveRef.current = true;
                        gestureFlyRef.current = false;
                        inputRef.current.fastFallTrigger = true;
                        inputRef.current.hopTrigger = false;
                        inputRef.current.flyHeld = false;
                        inputRef.current.dive = true;
                        if (!engineRef.current.player.grounded || engineRef.current.player.y > 0.05) {
                          playSilverSurferSound('dive', muted);
                        }
                      }}
                      onTouchEnd={(e) => {
                        e.stopPropagation();
                        const changed = Array.from(e.changedTouches ?? []);
                        if (
                          diveTouchIdRef.current === null ||
                          changed.some((t) => t.identifier === diveTouchIdRef.current)
                        ) {
                          diveTouchIdRef.current = null;
                          virtualDiveRef.current = false;
                          inputRef.current.dive = Boolean(
                            keysDownRef.current['KeyS'] || keysDownRef.current['ArrowDown'] || gestureDiveRef.current,
                          );
                          inputRef.current.flyHeld =
                            !flySuppressedUntilReleaseRef.current &&
                            Boolean(keysDownRef.current['Space'] || flyTouchIdRef.current !== null || flyButtonPressTimeRef.current || gestureFlyRef.current);
                        }
                      }}
                      onTouchCancel={(e) => {
                        e.stopPropagation();
                        diveTouchIdRef.current = null;
                        virtualDiveRef.current = false;
                        inputRef.current.dive = Boolean(
                          keysDownRef.current['KeyS'] || keysDownRef.current['ArrowDown'] || gestureDiveRef.current,
                        );
                      }}
                      title="Dive / Fast-fall slam (S / ArrowDown)"
                      className="min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-[11px] sm:text-xs font-bold active:scale-95 transition cursor-pointer sm:backdrop-blur-md"
                    >
                      DIVE
                    </button>
                  </div>
                  <div className="hidden sm:flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-steer-left"
                      onClick={() => triggerLaneChange(engineRef.current, -1)}
                      className="min-h-[36px] min-w-[36px] h-9 w-9 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-base font-bold flex items-center justify-center active:scale-95 transition cursor-pointer backdrop-blur-md"
                      aria-label="Lane Left"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      data-testid="silversurfer-steer-right"
                      onClick={() => triggerLaneChange(engineRef.current, 1)}
                      className="min-h-[36px] min-w-[36px] h-9 w-9 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-base font-bold flex items-center justify-center active:scale-95 transition cursor-pointer backdrop-blur-md"
                      aria-label="Lane Right"
                    >
                      ▶
                    </button>
                  </div>
                </div>

                {/* Bottom-right: ROLL R (roll+turn), ACCELERATE, FLY */}
                <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center pointer-events-auto">
                  <div className="hidden sm:flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-roll-right"
                      onClick={() => triggerBarrelRoll(engineRef.current, 1, muted, true)}
                      title="Barrel roll + steer right (E)"
                      className="min-h-[36px] h-9 px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md"
                    >
                      ROLL R
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-accelerate-btn"
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'touch') return;
                        e.preventDefault();
                        virtualAccelerateRef.current = true;
                        inputRef.current.accelerate = true;
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerType === 'touch') return;
                        virtualAccelerateRef.current = false;
                      }}
                      onPointerCancel={(e) => {
                        if (e.pointerType === 'touch') return;
                        virtualAccelerateRef.current = false;
                      }}
                      onMouseDown={(e) => {
                        if (performance.now() - lastTouchEventAtRef.current < 120) return;
                        e.preventDefault();
                        virtualAccelerateRef.current = true;
                        inputRef.current.accelerate = true;
                      }}
                      onTouchStart={(e) => {
                        lastTouchEventAtRef.current = performance.now();
                        e.stopPropagation();
                        if (e.cancelable) e.preventDefault();
                        const t = e.changedTouches?.[0];
                        boostTouchIdRef.current = t?.identifier ?? null;
                        virtualAccelerateRef.current = true;
                        inputRef.current.accelerate = true;
                      }}
                      onTouchEnd={(e) => {
                        e.stopPropagation();
                        const changed = Array.from(e.changedTouches ?? []);
                        if (
                          boostTouchIdRef.current === null ||
                          changed.some((t) => t.identifier === boostTouchIdRef.current)
                        ) {
                          boostTouchIdRef.current = null;
                          virtualAccelerateRef.current = false;
                        }
                      }}
                      onTouchCancel={(e) => {
                        e.stopPropagation();
                        boostTouchIdRef.current = null;
                        virtualAccelerateRef.current = false;
                      }}
                      className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-3 sm:px-3.5 rounded-md border font-mono text-[11px] sm:text-xs font-bold active:scale-95 transition cursor-pointer sm:backdrop-blur-md ${
                        isAccelerating
                          ? 'border-[#D95338] bg-[#D95338]/30 text-[#FAF9F5]'
                          : 'border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5]'
                      }`}
                    >
                      <ArrowUp
                        className={`h-3.5 w-3.5 shrink-0 ${isAccelerating ? 'text-[#FAF9F5]' : 'text-[#D97757]'}`}
                      />
                      <span className="sm:hidden">BOOST</span>
                      <span className="hidden sm:inline">ACCELERATE</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-testid="silversurfer-fly-btn"
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'touch') return;
                        e.preventDefault();
                        flySuppressedUntilReleaseRef.current = false;
                        if (!flyButtonPressTimeRef.current) inputRef.current.hopTrigger = true;
                        flyButtonPressTimeRef.current = performance.now();
                        inputRef.current.flyHeld = true;
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerType === 'touch') return;
                        flySuppressedUntilReleaseRef.current = false;
                        flyButtonPressTimeRef.current = null;
                        inputRef.current.flyHeld = Boolean(keysDownRef.current['Space'] || gestureFlyRef.current);
                      }}
                      onPointerCancel={(e) => {
                        if (e.pointerType === 'touch') return;
                        flySuppressedUntilReleaseRef.current = false;
                        flyButtonPressTimeRef.current = null;
                        inputRef.current.flyHeld = Boolean(keysDownRef.current['Space'] || gestureFlyRef.current);
                      }}
                      onMouseDown={(e) => {
                        if (performance.now() - lastTouchEventAtRef.current < 120) return;
                        e.preventDefault();
                        flySuppressedUntilReleaseRef.current = false;
                        if (!flyButtonPressTimeRef.current) inputRef.current.hopTrigger = true;
                        flyButtonPressTimeRef.current = performance.now();
                        inputRef.current.flyHeld = true;
                      }}
                      onTouchStart={(e) => {
                        lastTouchEventAtRef.current = performance.now();
                        e.stopPropagation();
                        if (e.cancelable) e.preventDefault();
                        const t = e.changedTouches?.[0];
                        flyTouchIdRef.current = t?.identifier ?? null;
                        flySuppressedUntilReleaseRef.current = false;
                        if (!flyButtonPressTimeRef.current) inputRef.current.hopTrigger = true;
                        flyButtonPressTimeRef.current = performance.now();
                        inputRef.current.flyHeld = true;
                      }}
                      onTouchEnd={(e) => {
                        e.stopPropagation();
                        const changed = Array.from(e.changedTouches ?? []);
                        if (
                          flyTouchIdRef.current === null ||
                          changed.some((t) => t.identifier === flyTouchIdRef.current)
                        ) {
                          flyTouchIdRef.current = null;
                          flyButtonPressTimeRef.current = null;
                          flySuppressedUntilReleaseRef.current = false;
                          inputRef.current.flyHeld = Boolean(keysDownRef.current['Space'] || gestureFlyRef.current);
                        }
                      }}
                      onTouchCancel={(e) => {
                        e.stopPropagation();
                        flyTouchIdRef.current = null;
                        flyButtonPressTimeRef.current = null;
                        flySuppressedUntilReleaseRef.current = false;
                        inputRef.current.flyHeld = Boolean(keysDownRef.current['Space'] || gestureFlyRef.current);
                      }}
                      className="min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-4 sm:px-4 rounded-md bg-[#FAF9F5] text-[#141413] border border-[#FAF9F5] font-mono text-[11px] sm:text-xs font-black active:scale-95 transition cursor-pointer"
                    >
                      FLY
                    </button>
                  </div>
                </div>
              </div>

              {/* Unobtrusive top-centre notice so bottom thrusters & road stay unobstructed */}
              <div
                data-testid="silversurfer-srs-notice"
                className="hidden sm:block absolute top-2.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap text-center text-[9px] leading-tight font-mono text-white/55 [text-shadow:0_1px_3px_rgba(0,0,0,0.65)] pointer-events-none select-none px-2"
              >
                Games do not write ratings into your spaced-repetition (SRS) schedule
              </div>
            </>
          )}

          {/* Section 9 Menu Screen - Unobstructed Showroom Showcase */}
          {status === 'start' && (
            <div
              data-testid="silversurfer-start-screen"
              className="absolute inset-0 z-30 flex flex-col items-center justify-between p-4 sm:p-8 bg-gradient-to-b from-[#141413]/75 via-[#141413]/15 to-[#141413]/90 select-none"
            >
              {/* Header: LOADING 100% + top-right Biome, Scene Lighting, Quality, Sound toggles */}
              <div className="w-full flex items-center justify-between gap-2">
                <div
                  data-testid="silversurfer-loading-label"
                  className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-widest uppercase text-stone-200"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isLoaded ? 'bg-emerald-400' : 'bg-stone-400'
                    }`}
                  />
                  <span>LOADING 100%</span>
                </div>
                <div className="flex items-center gap-1.5 ml-auto flex-wrap justify-end">
                  <button
                    type="button"
                    data-testid="silversurfer-biome-toggle"
                    onClick={handleToggleBiome}
                    className="h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] hover:bg-stone-800 inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-mono font-bold uppercase tracking-wider active:scale-95 transition cursor-pointer"
                    aria-label={biome === 'coast' ? 'Switch to Starbase Biome' : 'Switch to Coast Biome'}
                  >
                    <Compass className="h-3.5 w-3.5 text-[#D97757]" />
                    <span>{biome === 'coast' ? 'COAST' : 'STARBASE'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-night-toggle"
                    onClick={handleToggleNightMode}
                    className="h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] hover:bg-stone-800 inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-mono font-bold uppercase tracking-wider active:scale-95 transition cursor-pointer"
                    aria-label={nightMode ? 'Switch to Sunset Mode' : 'Switch to Night Mode'}
                  >
                    {nightMode ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
                    <span>{nightMode ? 'NIGHT' : 'SUNSET'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-quality-toggle"
                    onClick={handleToggleQuality}
                    className={`h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3 rounded-md border inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-mono font-bold uppercase tracking-wider active:scale-95 transition cursor-pointer ${
                      quality === '4k'
                        ? 'border-[#D97757]/75 bg-[#141413]/90 text-[#FAF9F5] hover:bg-stone-800'
                        : 'border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] hover:bg-stone-800'
                    }`}
                    aria-label={
                      quality === '4k'
                        ? 'Switch to Eco Graphics'
                        : quality === 'high'
                          ? 'Switch to 4K Ultra Graphics'
                          : 'Switch to HD Graphics'
                    }
                  >
                    <Gauge
                      className={`h-3.5 w-3.5 ${
                        quality === '4k'
                          ? 'text-[#D97757]'
                          : quality === 'high'
                            ? 'text-emerald-300'
                            : 'text-stone-400'
                      }`}
                    />
                    <span>{quality === '4k' ? '4K' : quality === 'high' ? 'HD' : 'ECO'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-camera-toggle"
                    onClick={handleToggleCameraMode}
                    className="h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3 rounded-md border border-stone-200/20 bg-[#141413]/85 text-[#FAF9F5] hover:bg-stone-800 inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-mono font-bold uppercase tracking-wider active:scale-95 transition-all duration-150 ease-out cursor-pointer"
                    aria-label={`Cycle Camera Mode (${cameraLabel})`}
                  >
                    <Camera className="h-3.5 w-3.5 text-stone-300" />
                    <span>{cameraLabel}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-manual-toggle"
                    onClick={() => setManualOpen((prev) => !prev)}
                    className={`h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-md border flex items-center justify-center active:scale-95 transition-all duration-150 ease-out cursor-pointer ${
                      manualOpen
                        ? 'border-[#D97757] bg-[#141413] text-[#FAF9F5]'
                        : 'border-stone-200/20 bg-[#141413]/85 text-stone-200 hover:text-white hover:bg-stone-800'
                    }`}
                    aria-label={manualOpen ? 'Close Flight Manual' : 'Open Flight Manual'}
                    aria-expanded={manualOpen}
                    title="Flight Manual"
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                  {isFullscreen && (
                    <button
                      type="button"
                      data-testid="silversurfer-fullscreen-toggle"
                      onClick={handleToggleFullscreen}
                      className={`h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-md border flex items-center justify-center active:scale-95 transition-all duration-150 ease-out cursor-pointer ${
                        isFullscreen
                          ? 'border-[#D97757] bg-[#141413] text-[#FAF9F5]'
                          : 'border-stone-200/20 bg-[#141413]/85 text-stone-200 hover:text-white hover:bg-stone-800'
                      }`}
                      aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                      title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
                    >
                      {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                    </button>
                  )}
                  {isFullscreen && (
                    <button
                      type="button"
                      data-testid="silversurfer-start-mute-toggle"
                      onClick={handleToggleMute}
                      className="h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 rounded-md border border-stone-200/20 bg-[#141413]/85 text-stone-200 hover:text-white flex items-center justify-center active:scale-95 transition cursor-pointer"
                      aria-label={muted ? 'Unmute' : 'Mute'}
                    >
                      {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                  )}
                </div>
              </div>

              {/* Upper Title Lockup leaving center showcase open over the 3D Roadster */}
              <div className="flex flex-col items-center text-center mt-2 sm:mt-4 [text-shadow:0_2px_12px_rgba(0,0,0,0.65)]">
                <div className="text-[10px] font-mono font-bold tracking-[0.26em] uppercase text-[#D97757] mb-1">
                  {biome === 'starbase' ? 'STARBASE · BOCA CHICA' : 'PACIFIC COAST HWY'}
                </div>
                <div className="flex flex-col items-center tracking-tighter">
                  <span className="text-4xl sm:text-6xl font-black text-[#FAF9F5] uppercase font-sans leading-none">
                    SILVER
                  </span>
                  <span className="text-4xl sm:text-6xl font-black text-[#FAF9F5] uppercase font-sans leading-none -mt-1">
                    SURFER
                  </span>
                  <div className="w-28 sm:w-44 h-0.5 bg-[#D95338] mt-2 mb-2" />
                </div>

                <p className="text-xs sm:text-sm font-mono text-stone-200 max-w-sm">
                  Traffic is a ground-level problem.
                </p>
              </div>

              {/* Open 3D Showroom Window */}
              <div className="flex-1" />

              {/* Lower Editorial Action & Telemetry Block */}
              <div className="flex flex-col items-center text-center gap-3 w-full">
                {/* 2026 Roadster Showroom Paint Finish Picker */}
                <div
                  data-testid="silversurfer-paint-picker"
                  className="inline-flex items-center gap-2 rounded-md border border-stone-200/15 bg-[#141413]/80 px-2.5 py-1.5"
                >
                  <span className="text-[10px] font-mono font-bold tracking-wider uppercase text-stone-400">
                    FINISH
                  </span>
                  <div className="flex items-center gap-1.5">
                    {ROADSTER_PAINTS.map((p) => {
                      const active = paintId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          data-testid={`silversurfer-paint-swatch-${p.id}`}
                          onClick={() => handleSelectPaint(p.id)}
                          title={p.label}
                          aria-label={`Select ${p.label} Roadster finish`}
                          style={{ backgroundColor: p.hex }}
                          className={`h-5 w-5 rounded-full border transition cursor-pointer ${
                            active
                              ? 'border-[#FAF9F5] ring-2 ring-[#FAF9F5]/80 scale-110'
                              : 'border-stone-500/75 hover:scale-105'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="hidden sm:inline text-[10px] font-mono font-semibold text-stone-200 min-w-[78px] text-left">
                    {ROADSTER_PAINTS.find((p) => p.id === paintId)?.label ?? 'Pearl White'}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="silversurfer-start-btn"
                  onClick={handleStartOrRestart}
                  className="min-h-[44px] px-8 py-3 rounded-md bg-[#FAF9F5] text-[#141413] border border-[#FAF9F5] font-mono font-bold text-sm tracking-wider uppercase hover:bg-stone-200 active:scale-95 transition-all cursor-pointer"
                >
                  <span className="sm:hidden">TAP TO START</span>
                  <span className="hidden sm:inline">PRESS SPACE TO START</span>
                </button>

                <div
                  data-testid="silversurfer-start-best"
                  className="text-xs font-mono font-bold text-amber-400 uppercase tracking-widest tabular-nums"
                >
                  BEST {highScore.toLocaleString()}
                </div>
                {careerStats.runs > 0 && (
                  <div
                    data-testid="silversurfer-start-career"
                    className="text-[10px] font-mono text-stone-400 uppercase tracking-wider tabular-nums"
                  >
                    RUNS {careerStats.runs} · SURFED {careerStats.totalSurfed} · MAX ALT {careerStats.bestAltitude.toFixed(1)}M
                  </div>
                )}

                <div className="flex flex-col items-center gap-1 text-center pt-1 border-t border-stone-200/10 w-full max-w-lg">
                  <div className="hidden sm:block text-[10px] sm:text-[11px] font-mono text-stone-300 uppercase tracking-wider">
                    W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E ROLL+TURN • R ROLL
                  </div>
                  <div className="sm:hidden text-[10px] font-mono text-stone-300 uppercase tracking-wider">
                    SWIPE L/R LANE • UP JUMP/FLY • DOWN DIVE/SLAM • HOLD BOOST • 2×TAP BOARD
                  </div>
                  <div
                    data-testid="silversurfer-srs-notice"
                    className="text-[10px] font-mono text-stone-400"
                  >
                    Games do not write ratings into your spaced-repetition (SRS) schedule
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Section 9 Pause Screen */}
          {status === 'paused' && (
            <div
              data-testid="silversurfer-pause-overlay"
              className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 bg-[#141413]/90 backdrop-blur-md select-none text-center"
            >
              <div className="flex flex-col items-center max-w-sm space-y-4">
                <div>
                  <h2 className="text-3xl sm:text-4xl font-mono font-black text-[#FAF9F5] tracking-wider">
                    PAUSED
                  </h2>
                  <div className="w-20 h-0.5 bg-[#D95338] mx-auto mt-1.5" />
                </div>

                <p className="text-xs font-mono text-stone-300 italic">
                  The traffic will wait. It always does.
                </p>

                <button
                  type="button"
                  data-testid="silversurfer-resume-btn"
                  onClick={handleTogglePause}
                  className="min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-8 rounded-md bg-[#FAF9F5] text-[#141413] font-mono font-bold text-xs uppercase tracking-wider hover:bg-stone-200 active:scale-95 transition cursor-pointer"
                >
                  RESUME
                </button>

                <button
                  type="button"
                  data-testid="silversurfer-pause-night-toggle"
                  onClick={handleToggleNightMode}
                  className="min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-5 rounded-md border border-stone-200/20 bg-stone-900/90 text-[#FAF9F5] hover:bg-stone-800 inline-flex items-center gap-2 font-mono font-bold text-xs uppercase tracking-wider active:scale-95 transition cursor-pointer"
                >
                  {nightMode ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
                  <span>SCENE: {nightMode ? 'NIGHT' : 'SUNSET'}</span>
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    data-testid="silversurfer-pause-biome-toggle"
                    onClick={handleToggleBiome}
                    className="min-h-[40px] h-10 sm:min-h-[34px] sm:h-8 px-3.5 rounded-md border border-stone-200/20 bg-stone-900/80 text-stone-200 hover:text-white inline-flex items-center gap-1.5 font-mono font-bold text-[11px] uppercase tracking-wider active:scale-95 transition cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#D97757]" />
                    <span>{biome === 'coast' ? 'COAST' : 'STARBASE'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-pause-quality-toggle"
                    onClick={handleToggleQuality}
                    className={`min-h-[40px] h-10 sm:min-h-[34px] sm:h-8 px-3.5 rounded-md border inline-flex items-center gap-1.5 font-mono font-bold text-[11px] uppercase tracking-wider active:scale-95 transition cursor-pointer ${
                      quality === '4k'
                        ? 'border-[#D97757]/75 bg-stone-900/90 text-[#FAF9F5]'
                        : 'border-stone-200/20 bg-stone-900/80 text-stone-200 hover:text-white'
                    }`}
                  >
                    <Gauge
                      className={`h-3.5 w-3.5 ${
                        quality === '4k'
                          ? 'text-[#D97757]'
                          : quality === 'high'
                            ? 'text-emerald-300'
                            : 'text-stone-400'
                      }`}
                    />
                    <span>{quality === '4k' ? '4K' : quality === 'high' ? 'HD' : 'ECO'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="silversurfer-camera-toggle"
                    onClick={handleToggleCameraMode}
                    className="min-h-[40px] h-10 sm:min-h-[34px] sm:h-8 px-3.5 rounded-md border border-stone-200/20 bg-stone-900/80 text-stone-200 hover:text-white inline-flex items-center gap-1.5 font-mono font-bold text-[11px] uppercase tracking-wider active:scale-95 transition-all duration-150 ease-out cursor-pointer"
                    aria-label={`Cycle Camera Mode (${cameraLabel})`}
                  >
                    <Camera className="h-3.5 w-3.5 text-stone-300" />
                    <span>{cameraLabel}</span>
                  </button>
                  {isFullscreen && (
                    <button
                      type="button"
                      data-testid="silversurfer-pause-fullscreen-toggle"
                      onClick={handleToggleFullscreen}
                      className="min-h-[40px] min-w-[40px] h-10 w-10 sm:min-h-[34px] sm:min-w-[34px] sm:h-8 sm:w-8 rounded-md border border-stone-200/20 bg-stone-900/80 text-stone-200 hover:text-white inline-flex items-center justify-center active:scale-95 transition-all duration-150 ease-out cursor-pointer"
                      aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                      title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
                    >
                      {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="silversurfer-manual-toggle"
                    onClick={() => setManualOpen((prev) => !prev)}
                    className="min-h-[40px] min-w-[40px] h-10 w-10 sm:min-h-[34px] sm:min-w-[34px] sm:h-8 sm:w-8 rounded-md border border-stone-200/20 bg-stone-900/80 text-stone-200 hover:text-white inline-flex items-center justify-center active:scale-95 transition-all duration-150 ease-out cursor-pointer"
                    aria-label={manualOpen ? 'Close Flight Manual' : 'Open Flight Manual'}
                    aria-expanded={manualOpen}
                    title="Flight Manual"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="text-[11px] font-mono text-stone-400">
                  PRESS P TO RESUME • N NIGHT • C CAM • F FULLSCREEN
                </div>
              </div>
            </div>
          )}

          {/* Compact Editorial Flight Manual Popover */}
          {manualOpen && (status === 'start' || status === 'paused') && (
            <FlightManualOverlay onClose={() => setManualOpen(false)} />
          )}

          {/* Flashcard Revive Modal */}
          {status === 'revive-quiz' && currentCard && resolvedPrompt && mcOptions && (
            <div
              data-testid="silversurfer-revive-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-md overflow-y-auto"
            >
              <div className="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[94dvh] overflow-y-auto sm:overflow-hidden rounded-2xl p-4 sm:p-6 text-white bg-[#141413] border border-stone-800 shadow-2xl flex flex-col my-auto scrollbar-thin">
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 pb-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 rounded-full sm:rounded-md px-3 sm:px-2.5 py-1 text-xs font-mono font-bold text-amber-400 bg-stone-900 border border-stone-800">
                      <Sparkles className="h-3.5 w-3.5" />
                      Answer 1 Card to Revive (1 revive per run)
                    </span>
                    <span className="text-[11px] font-mono text-emerald-400 pl-0.5">
                      Grants 3s invulnerability &amp; clears traffic ahead
                    </span>
                  </div>

                  <div className="inline-flex items-center rounded-full sm:rounded-lg bg-stone-900 border border-stone-800 p-0.5 text-[11px] shrink-0">
                    <button
                      type="button"
                      onClick={() => setQuizInputMode('mcq')}
                      className={`inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full sm:rounded-md px-3.5 py-2 sm:px-2 sm:py-1 font-semibold transition-colors cursor-pointer ${
                        quizInputMode === 'mcq'
                          ? 'bg-white text-black'
                          : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      <ListChecks className="h-3 w-3" />
                      MCQ
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizInputMode('written')}
                      className={`inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full sm:rounded-md px-3.5 py-2 sm:px-2 sm:py-1 font-semibold transition-colors cursor-pointer ${
                        quizInputMode === 'written'
                          ? 'bg-white text-black'
                          : 'text-stone-400 hover:text-white'
                      }`}
                    >
                      <Keyboard className="h-3 w-3" />
                      Written
                    </button>
                  </div>
                </div>

                {crashReason && (
                  <p className="text-xs font-mono text-stone-400 mb-2">{crashReason}</p>
                )}

                <div
                  className="rounded-2xl sm:rounded-xl bg-stone-900 border border-stone-800 p-4 text-sm sm:text-base font-serif font-medium text-[#FAF9F5] leading-relaxed mb-3"
                  style={{ ['--text-primary' as string]: '#FAF9F5' }}
                >
                  <FormattedCardText text={resolvedPrompt.promptText} className="!text-[#FAF9F5]" />
                </div>

                <div className="sm:flex-1 sm:min-h-0 sm:overflow-y-auto space-y-2 scrollbar-thin">
                  {quizInputMode === 'mcq' ? (
                    mcOptions.options.map((opt, idx) => (
                      <button
                        key={`surfer-revive-${idx}`}
                        type="button"
                        data-testid={`silversurfer-revive-option-${idx}`}
                        onClick={() => handleReviveAnswer(idx === mcOptions.correctIndex)}
                        className="flex w-full min-h-[44px] items-start gap-2.5 rounded-full sm:rounded-lg border border-stone-800 bg-stone-900/60 px-4 py-2.5 sm:p-2.5 text-left text-xs sm:text-sm text-stone-200 hover:border-stone-600 hover:bg-stone-800 transition cursor-pointer"
                      >
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full sm:rounded bg-stone-800 font-mono text-[10px] font-bold text-stone-300 mt-0.5">
                          {idx + 1}
                        </span>
                        <span className="leading-snug break-words">{opt}</span>
                      </button>
                    ))
                  ) : (
                    <form onSubmit={handleWrittenSubmit} className="space-y-2.5 pt-1">
                      <input
                        type="text"
                        value={writtenDraft}
                        onChange={(e) => setWrittenDraft(e.target.value)}
                        placeholder="Type answer to revive..."
                        className="w-full min-h-[44px] px-4 sm:px-3 rounded-full sm:rounded-lg bg-stone-900 border border-stone-800 text-white text-base sm:text-xs font-mono focus:outline-none focus:ring-1 focus:ring-white"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="w-full min-h-[44px] rounded-full sm:rounded-lg bg-white text-black font-semibold py-2 text-xs cursor-pointer shadow-md"
                      >
                        Submit &amp; Revive
                      </button>
                    </form>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-stone-800 mt-3">
                  <span
                    data-testid="silversurfer-srs-notice"
                    className="text-[10px] font-mono text-stone-500"
                  >
                    Games do not write ratings into SRS
                  </span>
                  <button
                    type="button"
                    data-testid="silversurfer-skip-revive"
                    onClick={() => handleReviveAnswer(false)}
                    className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-medium text-stone-400 hover:text-white cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    Skip Revive
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Section 8 & 9 Game-Over Panel (editorial carbon surface, crisp hairline border, terracotta bar) */}
          {status === 'gameover' && (
            <div
              data-testid="silversurfer-gameover-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-[#141413]/55 p-4 select-none"
            >
              {newRecord && <Confetti />}
              <div className="w-full max-w-lg rounded-lg p-7 sm:p-9 text-center space-y-5 text-[#FAF9F5] bg-[#141413]/95 border border-stone-700/70">
                {/* Random headline in white spaced capitals */}
                <div>
                  <h2
                    data-testid="silversurfer-gameover-headline"
                    className="text-3xl sm:text-4xl font-sans font-black uppercase tracking-[0.2em] text-[#FAF9F5]"
                  >
                    {gameOverHeadline}
                  </h2>
                  <div className="w-24 h-0.5 bg-[#D95338] mx-auto mt-2" />
                </div>

                {/* Random quip */}
                <p className="text-xs sm:text-sm font-mono text-stone-300 italic">
                  "{gameOverQuip}"
                </p>

                {/* Large score */}
                <div>
                  <div
                    data-testid="silversurfer-gameover-score"
                    className="text-4xl sm:text-5xl font-mono font-black tracking-tight tabular-nums text-[#FAF9F5]"
                  >
                    {score.toLocaleString()}
                  </div>
                  {newRecord && (
                    <div
                      data-testid="silversurfer-gameover-new-best"
                      className="text-xs sm:text-sm font-mono font-black text-[#D95338] mt-1.5 uppercase tracking-[0.22em]"
                    >
                      NEW BEST
                    </div>
                  )}
                  {highScore > 0 && (
                    <div
                      data-testid="silversurfer-gameover-best"
                      className="text-xs font-mono font-bold text-stone-400 mt-1 uppercase tracking-widest tabular-nums"
                    >
                      BEST {highScore.toLocaleString()}
                    </div>
                  )}
                </div>

                {/* Bottom row of three figures: " DISTANCE M", " BOLTS", "x BEST COMBO" */}
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-stone-800 text-[11px] font-mono tabular-nums">
                  <div className="flex flex-col items-center">
                    <span data-testid="silversurfer-gameover-distance" className="font-bold text-[#FAF9F5]">
                      {distance}
                    </span>
                    <span className="text-stone-400 text-[10px]">DISTANCE M</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <span data-testid="silversurfer-gameover-bolts" className="font-bold text-amber-400">
                      {bolts}
                    </span>
                    <span className="text-stone-400 text-[10px]">BOLTS</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <span data-testid="silversurfer-gameover-best-combo" className="font-bold text-[#FAF9F5]">
                      x{bestCombo}
                    </span>
                    <span className="text-stone-400 text-[10px]">BEST COMBO</span>
                  </div>
                </div>

                {/* Flight Log Micro-Telemetry Row + Score Contribution Hairline */}
                <div
                  data-testid="silversurfer-gameover-flightlog"
                  className="pt-2.5 border-t border-stone-800/80 space-y-2.5"
                >
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-[10px] font-mono tabular-nums">
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-sky-300">{maxAltitude.toFixed(1)}M</span>
                      <span className="text-stone-500 text-[9px]">MAX ALT</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-[#FAF9F5]">{starshipsSurfed}</span>
                      <span className="text-stone-500 text-[9px]">SURFED</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-emerald-300">{ringsCollected}</span>
                      <span className="text-stone-500 text-[9px]">GATES</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-amber-300">{roofBounces}</span>
                      <span className="text-stone-500 text-[9px]">BOUNCES</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-[#D97757]">{nearMissCount}</span>
                      <span className="text-stone-500 text-[9px]">CLOSE CALLS</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex h-[3px] w-full overflow-hidden rounded-full bg-stone-800 gap-px">
                      {score > 0 && (
                        <>
                          {distContribution > 0 && (
                            <div
                              style={{ width: `${distPct}%` }}
                              className="h-full bg-[#FAF9F5] transition-all duration-200 ease-out"
                            />
                          )}
                          {boltContribution > 0 && (
                            <div
                              style={{ width: `${boltPct}%` }}
                              className="h-full bg-amber-400 transition-all duration-200 ease-out"
                            />
                          )}
                          {stuntContribution > 0 && (
                            <div
                              style={{ width: `${stuntPct}%` }}
                              className="h-full bg-[#D97757] transition-all duration-200 ease-out"
                            />
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center justify-center gap-3 text-[9px] font-mono uppercase tracking-wider text-stone-400 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-[1px] bg-[#FAF9F5]" />
                        DIST {distContribution}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-[1px] bg-amber-400" />
                        BOLTS {boltContribution}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-[1px] bg-[#D97757]" />
                        STUNTS &amp; AIR {stuntContribution}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions: RETRY (underlined) and SPACE TO GO AGAIN */}
                <div className="pt-2 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    data-testid="silversurfer-gameover-retry"
                    onClick={handleStartOrRestart}
                    className="min-h-[44px] px-8 py-2.5 rounded-md bg-[#FAF9F5] text-[#141413] font-mono font-bold text-xs uppercase tracking-wider hover:bg-stone-200 active:scale-95 transition cursor-pointer underline decoration-2 underline-offset-4"
                  >
                    RETRY
                  </button>
                  <div className="text-[10px] font-mono text-stone-400 uppercase tracking-widest">
                    SPACE TO GO AGAIN · [R]
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
