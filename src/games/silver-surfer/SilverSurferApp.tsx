import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sun,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  AIR_MAX,
  GAME_OVER_HEADLINES,
  GAME_OVER_QUIPS,
  SilverSurfer3DRenderer,
  createInitialSilverSurferState,
  isSilverSurferMuted,
  setSilverSurferMuted,
  loadSilverSurferHighScore,
  saveSilverSurferHighScore,
  stepSilverSurfer,
  stepSilverSurferCrash,
  type SilverSurferState,
} from './index';
import { SPEED } from './logic/constants';
import type { BigAirBanner } from './logic/run';

type GamePhase = 'menu' | 'playing' | 'paused' | 'dead';

interface HudSnapshot {
  score: number;
  distance: number;
  air: number;
  multiplier: number;
  multiplierT: number;
  bolts: number;
  bestCombo: number;
  bigAirBanner: BigAirBanner | null;
  thrusting: boolean;
  accelerating: boolean;
}

const SCORE_POOL = 'silver-surfer';
const CRASH_OVERLAY_DELAY = 0.75;

function makeHud(run: SilverSurferState, accelerating = false): HudSnapshot {
  return {
    score: run.score,
    distance: Math.floor(run.distance),
    air: run.airMeter,
    multiplier: run.multiplier,
    multiplierT: run.multiplierT,
    bolts: run.boltsCollected,
    bestCombo: run.bestCombo,
    bigAirBanner: run.bigAirBanner ? { ...run.bigAirBanner } : null,
    thrusting: run.player.thrusting,
    accelerating,
  };
}

export function SilverSurferApp() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<SilverSurfer3DRenderer | null>(null);

  const [phase, setPhase] = useState<GamePhase>('menu');
  const phaseRef = useRef<GamePhase>('menu');
  const setGamePhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const [bestScore, setBestScore] = useState<number>(() => loadSilverSurferHighScore(SCORE_POOL));
  const bestScoreRef = useRef<number>(bestScore);
  const [isNewBest, setIsNewBest] = useState(false);

  const [muted, setMuted] = useState<boolean>(() => isSilverSurferMuted());
  const mutedRef = useRef<boolean>(muted);
  const [nightMode, setNightMode] = useState(false);

  const [showGameOverPanel, setShowGameOverPanel] = useState(false);
  const showGameOverRef = useRef(false);
  const [gameOverCopy, setGameOverCopy] = useState<{ headline: string; quip: string }>({
    headline: GAME_OVER_HEADLINES[0],
    quip: GAME_OVER_QUIPS[0],
  });

  const runRef = useRef<SilverSurferState>(createInitialSilverSurferState());
  const menuStateRef = useRef<SilverSurferState>(createInitialSilverSurferState(1));
  const [hud, setHud] = useState<HudSnapshot>(() => makeHud(runRef.current));

  const kbHeldRef = useRef({ flyHeld: false, accelerate: false, dive: false });
  const btnHeldRef = useRef({ flyHeld: false, accelerate: false, dive: false });
  const pendingRef = useRef({
    steerLeft: false,
    steerRight: false,
    rollLeft: false,
    rollRight: false,
    hop: false,
  });

  const resetInputs = useCallback(() => {
    kbHeldRef.current = { flyHeld: false, accelerate: false, dive: false };
    btnHeldRef.current = { flyHeld: false, accelerate: false, dive: false };
    pendingRef.current = {
      steerLeft: false,
      steerRight: false,
      rollLeft: false,
      rollRight: false,
      hop: false,
    };
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      setSilverSurferMuted(next);
      runRef.current.muted = next;
      return next;
    });
  }, []);

  const toggleNightMode = useCallback(() => {
    setNightMode((prev) => !prev);
  }, []);

  useEffect(() => {
    rendererRef.current?.setNightMode(nightMode);
  }, [nightMode]);

  const startRun = useCallback(() => {
    resetInputs();
    const fresh = createInitialSilverSurferState(Date.now());
    fresh.muted = mutedRef.current;
    runRef.current = fresh;
    showGameOverRef.current = false;
    setShowGameOverPanel(false);
    setIsNewBest(false);
    setHud(makeHud(fresh));
    setGamePhase('playing');
  }, [resetInputs, setGamePhase]);

  const togglePause = useCallback(() => {
    const p = phaseRef.current;
    if (p === 'playing') {
      resetInputs();
      setGamePhase('paused');
    } else if (p === 'paused') {
      setGamePhase('playing');
    }
  }, [resetInputs, setGamePhase]);

  // Trigger handlers shared by keyboard and on-screen buttons
  const doSteer = useCallback((dir: -1 | 1) => {
    if (phaseRef.current !== 'playing') return;
    if (dir < 0) pendingRef.current.steerLeft = true;
    else pendingRef.current.steerRight = true;
  }, []);

  const doRoll = useCallback((dir: -1 | 1) => {
    if (phaseRef.current !== 'playing') return;
    if (dir < 0) pendingRef.current.rollLeft = true;
    else pendingRef.current.rollRight = true;
  }, []);

  const doHopPress = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    pendingRef.current.hop = true;
    btnHeldRef.current.flyHeld = true;
  }, []);

  // Initialize Three.js renderer + resize + RAF simulation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const renderer = new SilverSurfer3DRenderer(canvas);
    rendererRef.current = renderer;

    // Expose read-only diagnostic handle for inspection & tests
    (window as unknown as Record<string, unknown>).__silverSurfer3D = renderer;
    (window as unknown as Record<string, unknown>).__silverSurferApp = {
      getPhase: () => phaseRef.current,
      getRun: () => runRef.current,
    };

    // Keep menu background clean (sunlit highway + props + gantries without traffic hazards)
    const menuRun = menuStateRef.current;
    menuRun.vehicles = [];
    menuRun.bolts = [];
    menuRun.discs = [];
    menuRun.rings = [];
    menuRun.airCanisters = [];
    menuRun.powerups = [];

    let size = {
      w: Math.max(1, container.clientWidth || window.innerWidth),
      h: Math.max(1, container.clientHeight || window.innerHeight),
    };

    const handleResize = () => {
      size = {
        w: Math.max(1, container.clientWidth || window.innerWidth),
        h: Math.max(1, container.clientHeight || window.innerHeight),
      };
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    ro?.observe(container);
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const curPhase = phaseRef.current;

      if (curPhase === 'menu') {
        menuRun.player.dist += SPEED.start * 0.9 * dt;
        // Cycle menu signs subtly every 260m so overhead signs scroll on the attract highway too
        const base = Math.floor(menuRun.player.dist / 260);
        menuRun.signs = [0, 1, 2].map((i) => ({
          id: i,
          z: (base + i + 1) * 155,
          textIndex: (base + i) % 7,
          textIndex2: (base + i + 1) % 7,
        }));
        renderer.render(menuRun, size.w, size.h, true);
      } else if (curPhase === 'playing') {
        const run = runRef.current;
        const pending = pendingRef.current;
        const kb = kbHeldRef.current;
        const btn = btnHeldRef.current;

        const accelerating = kb.accelerate || btn.accelerate;
        const input = {
          steerLeftTrigger: pending.steerLeft,
          steerRightTrigger: pending.steerRight,
          rollLeftTrigger: pending.rollLeft,
          rollRightTrigger: pending.rollRight,
          hopTrigger: pending.hop,
          flyHeld: kb.flyHeld || btn.flyHeld,
          accelerate: accelerating,
          dive: kb.dive || btn.dive,
        };

        pending.steerLeft = false;
        pending.steerRight = false;
        pending.rollLeft = false;
        pending.rollRight = false;
        pending.hop = false;

        const res = stepSilverSurfer(run, dt, input, mutedRef.current);
        if (res.crashed) {
          const prevBest = bestScoreRef.current;
          const savedBest = saveSilverSurferHighScore(run.score, SCORE_POOL);
          const beatBest = run.score > prevBest;
          bestScoreRef.current = savedBest;
          setBestScore(savedBest);
          setIsNewBest(beatBest);
          setGameOverCopy({
            headline: GAME_OVER_HEADLINES[Math.floor(Math.random() * GAME_OVER_HEADLINES.length)],
            quip: GAME_OVER_QUIPS[Math.floor(Math.random() * GAME_OVER_QUIPS.length)],
          });
          resetInputs();
          setGamePhase('dead');
        }

        setHud(makeHud(run, accelerating));
        renderer.render(run, size.w, size.h, false);
      } else if (curPhase === 'paused') {
        renderer.render(runRef.current, size.w, size.h, false);
      } else {
        // dead phase: animate flip onto hit vehicle then surface Game Over panel
        const run = runRef.current;
        stepSilverSurferCrash(run, dt);
        if (!showGameOverRef.current && run.deathT >= CRASH_OVERLAY_DELAY) {
          showGameOverRef.current = true;
          setShowGameOverPanel(true);
        }
        renderer.render(run, size.w, size.h, false);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      rendererRef.current = null;
      delete (window as unknown as Record<string, unknown>).__silverSurfer3D;
      delete (window as unknown as Record<string, unknown>).__silverSurferApp;
    };
  }, [resetInputs, setGamePhase]);

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      const lower = key.toLowerCase();
      const curPhase = phaseRef.current;

      if (key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (curPhase === 'menu') {
          if (!e.repeat) startRun();
          return;
        }
        if (curPhase === 'dead') {
          if (!e.repeat && showGameOverRef.current) startRun();
          return;
        }
        if (curPhase === 'playing') {
          if (!e.repeat) pendingRef.current.hop = true;
          kbHeldRef.current.flyHeld = true;
        }
        return;
      }

      if (lower === 'p' && !e.repeat) {
        if (curPhase === 'playing' || curPhase === 'paused') {
          e.preventDefault();
          togglePause();
        }
        return;
      }

      if (lower === 'n' && !e.repeat && (curPhase === 'menu' || curPhase === 'playing' || curPhase === 'paused')) {
        e.preventDefault();
        toggleNightMode();
        return;
      }

      if (curPhase !== 'playing') return;

      if (lower === 'a' || key === 'ArrowLeft') {
        e.preventDefault();
        if (!e.repeat) pendingRef.current.steerLeft = true;
      } else if (lower === 'd' || key === 'ArrowRight') {
        e.preventDefault();
        if (!e.repeat) pendingRef.current.steerRight = true;
      } else if (lower === 'q') {
        e.preventDefault();
        if (!e.repeat) pendingRef.current.rollLeft = true;
      } else if (lower === 'e') {
        e.preventDefault();
        if (!e.repeat) pendingRef.current.rollRight = true;
      } else if (lower === 'w' || key === 'ArrowUp' || key === 'Shift') {
        if (key === 'ArrowUp') e.preventDefault();
        kbHeldRef.current.accelerate = true;
      } else if (lower === 's' || key === 'ArrowDown') {
        if (key === 'ArrowDown') e.preventDefault();
        kbHeldRef.current.dive = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key;
      const lower = key.toLowerCase();
      if (key === ' ' || e.code === 'Space') {
        kbHeldRef.current.flyHeld = false;
      } else if (lower === 'w' || key === 'ArrowUp' || key === 'Shift') {
        kbHeldRef.current.accelerate = false;
      } else if (lower === 's' || key === 'ArrowDown') {
        kbHeldRef.current.dive = false;
      }
    };

    const onBlur = () => {
      kbHeldRef.current = { flyHeld: false, accelerate: false, dive: false };
      btnHeldRef.current = { flyHeld: false, accelerate: false, dive: false };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [startRun, toggleNightMode, togglePause]);

  const airPct = Math.max(0, Math.min(100, (hud.air / AIR_MAX) * 100));
  const multiplierActive = hud.multiplier > 1;

  return (
    <div
      ref={containerRef}
      className="relative h-dvh w-screen overflow-hidden select-none bg-[#e89878] text-white font-sans"
    >
      {/* Real-time 3D WebGL sunset freeway canvas */}
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* ================================= MENU OVERLAY */}
      {phase === 'menu' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/25 via-transparent to-black/45 p-5 sm:p-8">
          {/* Top bar */}
          <div className="flex items-start justify-between">
            <div className="rounded-md bg-black/30 px-2.5 py-1 text-[11px] font-semibold tracking-widest text-white/75 backdrop-blur-sm">
              LOADING 100%
            </div>
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={toggleNightMode}
                aria-label={nightMode ? 'Switch to Sunset Mode' : 'Switch to Night Mode'}
                className="flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-3 text-xs font-bold uppercase tracking-wider text-white/90 backdrop-blur-sm transition hover:bg-black/60"
              >
                {nightMode ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
                <span>{nightMode ? 'NIGHT' : 'SUNSET'}</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/35 text-white/90 backdrop-blur-sm transition hover:bg-black/55 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Center Title Lockup (positioned cleanly in sky above the silver car) */}
          <div className="mx-auto -mt-20 flex max-w-xl flex-col items-center text-center sm:-mt-28">
            <h1 className="text-5xl font-black uppercase italic leading-[0.9] tracking-tight text-white drop-shadow-[0_6px_20px_rgba(0,0,0,0.55)] sm:text-7xl">
              SILVER{' '}
              <br />
              SURFER
            </h1>
            <div className="mt-2.5 h-1 w-44 rounded-full bg-gradient-to-r from-transparent via-[#ff3026] to-transparent shadow-[0_0_16px_rgba(255,48,38,0.8)]" />
            <p className="mt-3 text-sm font-medium tracking-wide text-white/95 drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] sm:text-base">
              Traffic is a ground-level problem.
            </p>

            <button
              type="button"
              onClick={startRun}
              className="pointer-events-auto mt-5 rounded-full border border-white/35 bg-black/45 px-7 py-2.5 text-sm font-extrabold uppercase tracking-[0.2em] text-white shadow-lg backdrop-blur-md transition hover:scale-[1.03] hover:bg-black/65 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:text-base"
            >
              PRESS SPACE TO START
            </button>

            <div className="mt-3 rounded-full border border-white/15 bg-black/30 px-4 py-1 text-xs font-bold uppercase tracking-[0.18em] text-[#ffe18d] backdrop-blur-sm tabular-nums">
              BEST {bestScore}
            </div>
          </div>

          {/* Bottom Controls Footer */}
          <div className="mx-auto text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80 drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)] sm:text-xs">
            W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL
          </div>
        </div>
      )}

      {/* ================================= IN-PLAY HUD */}
      {phase !== 'menu' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4 sm:p-6">
          {/* Top Row */}
          <div className="flex items-start justify-between gap-4">
            {/* Top-left Score, Distance & AIR bar */}
            <div className="flex flex-col gap-2 rounded-xl border border-white/15 bg-black/35 px-3.5 py-2.5 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/75">
                  SCORE
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-black tracking-wider ${
                    multiplierActive
                      ? 'bg-[#9333ea] text-white shadow-[0_0_12px_rgba(168,85,247,0.8)]'
                      : 'bg-white/15 text-white/90'
                  }`}
                >
                  x{hud.multiplier}
                </span>
              </div>
              <div className="text-3xl font-black leading-none tracking-tight text-white tabular-nums sm:text-4xl">
                {hud.score}
              </div>
              <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#ffd6a6] tabular-nums">
                {hud.distance} M
              </div>

              {/* AIR Tank Meter */}
              <div className="mt-0.5 flex items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#bae6fd]">
                  AIR
                </span>
                <div className="h-2.5 w-32 overflow-hidden rounded-full bg-white/15 sm:w-36">
                  <div
                    className={`h-full rounded-full transition-[width] duration-75 ${
                      airPct < 22
                        ? 'bg-gradient-to-r from-[#fb7185] to-[#fda4af]'
                        : 'bg-gradient-to-r from-[#38bdf8] via-[#bae6fd] to-white'
                    }`}
                    style={{ width: `${airPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Top-right Bolt Count, Pause & Sound */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-full border border-[#fde047]/35 bg-black/40 px-3.5 py-2 text-sm font-black text-[#fde047] backdrop-blur-md tabular-nums">
                <Zap className="h-4 w-4 fill-[#fde047] text-[#fde047]" aria-hidden="true" />
                <span>{hud.bolts}</span>
              </div>
              <button
                type="button"
                onClick={togglePause}
                aria-label={phase === 'paused' ? 'Resume game' : 'Pause game'}
                className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-md transition hover:bg-black/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {phase === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-md transition hover:bg-black/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Center Big Air Landing Banner */}
          {hud.bigAirBanner && phase === 'playing' && (
            <div className="mx-auto -mt-20 flex flex-col items-center rounded-xl border border-[#fde047]/45 bg-black/50 px-5 py-2.5 text-center backdrop-blur-md shadow-[0_0_24px_rgba(250,204,21,0.3)]">
              <div className="text-lg font-black uppercase italic tracking-wider text-[#fde047] sm:text-2xl">
                BIG AIR {hud.bigAirBanner.seconds.toFixed(1)}S
              </div>
              <div className="text-sm font-extrabold tracking-widest text-white tabular-nums sm:text-base">
                +{hud.bigAirBanner.points}
              </div>
            </div>
          )}

          {/* Bottom On-Screen Controls */}
          {phase === 'playing' && (
            <div className="flex flex-wrap items-end justify-between gap-2 pb-1">
              {/* Left cluster: ROLL L, Steer L/R, ROLL R, DIVE */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onPointerDown={() => doRoll(-1)}
                  className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/20 bg-black/40 px-2.5 py-2 text-[11px] font-extrabold uppercase tracking-wider text-white/95 backdrop-blur-md active:scale-95 hover:bg-black/60 touch-none"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>ROLL L</span>
                </button>
                <button
                  type="button"
                  aria-label="Steer left"
                  onPointerDown={() => doSteer(-1)}
                  className="pointer-events-auto flex h-9 w-10 items-center justify-center rounded-lg border border-white/20 bg-black/40 text-white/95 backdrop-blur-md active:scale-95 hover:bg-black/60 touch-none"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Steer right"
                  onPointerDown={() => doSteer(1)}
                  className="pointer-events-auto flex h-9 w-10 items-center justify-center rounded-lg border border-white/20 bg-black/40 text-white/95 backdrop-blur-md active:scale-95 hover:bg-black/60 touch-none"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onPointerDown={() => doRoll(1)}
                  className="pointer-events-auto flex items-center gap-1 rounded-lg border border-white/20 bg-black/40 px-2.5 py-2 text-[11px] font-extrabold uppercase tracking-wider text-white/95 backdrop-blur-md active:scale-95 hover:bg-black/60 touch-none"
                >
                  <span>ROLL R</span>
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onPointerDown={() => { btnHeldRef.current.dive = true; }}
                  onPointerUp={() => { btnHeldRef.current.dive = false; }}
                  onPointerLeave={() => { btnHeldRef.current.dive = false; }}
                  onPointerCancel={() => { btnHeldRef.current.dive = false; }}
                  className="pointer-events-auto rounded-lg border border-white/20 bg-black/40 px-2.5 py-2 text-[11px] font-extrabold uppercase tracking-wider text-white/95 backdrop-blur-md active:scale-95 hover:bg-black/60 touch-none"
                >
                  DIVE
                </button>
              </div>

              {/* Right cluster: ACCELERATE, FLY */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={() => { btnHeldRef.current.accelerate = true; }}
                  onPointerUp={() => { btnHeldRef.current.accelerate = false; }}
                  onPointerLeave={() => { btnHeldRef.current.accelerate = false; }}
                  onPointerCancel={() => { btnHeldRef.current.accelerate = false; }}
                  className={`pointer-events-auto rounded-lg border px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider backdrop-blur-md active:scale-95 touch-none transition ${
                    hud.accelerating
                      ? 'border-[#fb923c] bg-[#ea580c]/70 text-white'
                      : 'border-white/20 bg-black/40 text-white/95 hover:bg-black/60'
                  }`}
                >
                  ACCELERATE
                </button>
                <button
                  type="button"
                  onPointerDown={doHopPress}
                  onPointerUp={() => { btnHeldRef.current.flyHeld = false; }}
                  onPointerLeave={() => { btnHeldRef.current.flyHeld = false; }}
                  onPointerCancel={() => { btnHeldRef.current.flyHeld = false; }}
                  className={`pointer-events-auto rounded-lg border px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider backdrop-blur-md active:scale-95 touch-none transition ${
                    hud.thrusting
                      ? 'border-[#7dd3fc] bg-[#0284c7]/75 text-white shadow-[0_0_14px_rgba(125,211,252,0.65)]'
                      : 'border-white/25 bg-black/45 text-white hover:bg-black/65'
                  }`}
                >
                  FLY
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================= PAUSE OVERLAY */}
      {phase === 'paused' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm">
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-white/20 bg-[#1a1622]/90 px-7 py-8 text-center shadow-2xl">
            <h2 className="text-4xl font-black uppercase italic tracking-wider text-white">
              PAUSED
            </h2>
            <p className="mt-2 text-sm text-white/80">
              The traffic will wait. It always does.
            </p>
            <button
              type="button"
              onClick={togglePause}
              className="mt-7 w-full rounded-xl bg-white px-6 py-3 text-sm font-black uppercase tracking-[0.2em] text-[#1a1622] transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              RESUME
            </button>
            <button
              type="button"
              onClick={toggleNightMode}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.16em] text-white transition hover:bg-white/20"
            >
              {nightMode ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
              <span>SCENE: {nightMode ? 'NIGHT' : 'SUNSET'}</span>
            </button>
            <div className="mt-3 text-[11px] font-bold uppercase tracking-[0.18em] text-white/65">
              PRESS P TO RESUME • N NIGHT
            </div>
          </div>
        </div>
      )}

      {/* ================================= GAME OVER OVERLAY */}
      {phase === 'dead' && showGameOverPanel && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/55 p-5 backdrop-blur-sm">
          <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-white/20 bg-[#1a1622]/92 px-7 py-7 text-center shadow-2xl">
            <h2 className="text-3xl font-black uppercase italic tracking-wide text-[#ff5648] sm:text-4xl">
              {gameOverCopy.headline}
            </h2>
            <p className="mt-1.5 text-sm text-white/80">
              {gameOverCopy.quip}
            </p>

            {/* Primary Score Display */}
            <div className="mt-5 flex flex-col items-center">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-white/60">
                SCORE
              </div>
              <div className="mt-0.5 text-5xl font-black leading-none text-white tabular-nums">
                {hud.score}
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#ffe18d] tabular-nums">
                {isNewBest && (
                  <span className="rounded bg-[#ff3026] px-2 py-0.5 text-[10px] font-black text-white">
                    NEW BEST
                  </span>
                )}
                <span>BEST {bestScore}</span>
              </div>
            </div>

            {/* Stats Row */}
            <div className="mt-5 grid w-full grid-cols-3 gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-3 text-center">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                  DISTANCE
                </div>
                <div className="mt-0.5 text-base font-black text-white tabular-nums">
                  {hud.distance} M
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                  BOLTS
                </div>
                <div className="mt-0.5 text-base font-black text-[#fde047] tabular-nums">
                  {hud.bolts}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                  BEST COMBO
                </div>
                <div className="mt-0.5 text-base font-black text-[#d8b4fe] tabular-nums">
                  x{hud.bestCombo}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={startRun}
              className="mt-6 w-full rounded-xl bg-white px-6 py-3 text-sm font-black uppercase tracking-[0.2em] text-[#1a1622] transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              RETRY
            </button>
            <div className="mt-3 text-[11px] font-bold uppercase tracking-[0.18em] text-white/65">
              SPACE TO GO AGAIN
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SilverSurferApp;
