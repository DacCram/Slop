import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  HelpCircle,
  Keyboard,
  ListChecks,
  Pause,
  Sparkles,
  Volume2,
  VolumeX,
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
import { getRepository } from '../lib/repo';
import {
  AIR_MAX,
  GAME_OVER_HEADLINES,
  GAME_OVER_QUIPS,
  createInitialSilverSurferState,
  formatCrashReason,
  isSilverSurferFlashcardsEnabled,
  isSilverSurferMuted,
  loadSilverSurferHighScore,
  playSilverSurferSound,
  reviveSilverSurfer,
  saveSilverSurferHighScore,
  setSilverSurferFlashcardsEnabled,
  setSilverSurferMuted,
  stepSilverSurfer,
  stepSilverSurferCrash,
  triggerBarrelRoll,
  triggerLaneChange,
  type SilverSurferInputState,
  type SilverSurferState,
  SilverSurfer3DRenderer,
} from '../games/silver-surfer';

export interface SilverSurferModeProps {
  deck: Deck;
  onExit?: () => void;
  onBackToStudy?: () => void;
  onSelectSource?: (sourceId: string) => void;
  enableFlashcards?: boolean;
}

export function SilverSurferMode({
  deck,
  onExit,
  onBackToStudy,
  onSelectSource,
  enableFlashcards: initialEnableFlashcards,
}: SilverSurferModeProps) {
  const optionalStore = useOptionalStore();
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
    flyHeld: false,
    hopTrigger: false,
    rollLeftTrigger: false,
    rollRightTrigger: false,
  });

  const keysDownRef = useRef<Record<string, boolean>>({});
  const spacePressTimeRef = useRef<number | null>(null);
  const flyButtonPressTimeRef = useRef<number | null>(null);

  const virtualAccelerateRef = useRef(false);
  const virtualDiveRef = useRef(false);

  const resetInputs = useCallback(() => {
    keysDownRef.current = {};
    spacePressTimeRef.current = null;
    flyButtonPressTimeRef.current = null;
    virtualAccelerateRef.current = false;
    virtualDiveRef.current = false;
    inputRef.current = {
      steerLeftTrigger: false,
      steerRightTrigger: false,
      accelerate: false,
      dive: false,
      flyHeld: false,
      hopTrigger: false,
      rollLeftTrigger: false,
      rollRightTrigger: false,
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

  useEffect(() => {
    return () => {
      persistHighScore(engineRef.current?.score ?? 0, true);
    };
  }, [persistHighScore]);

  const syncHudFromEngine = useCallback(
    (eng: SilverSurferState) => {
      const curScore = eng.score;
      setScore(curScore);
      setMultiplier(eng.multiplier);
      setBestCombo(eng.bestCombo);
      setDistance(Math.floor(eng.distance + 1e-6));
      setAirMeter(Math.round(eng.airMeter));
      setBolts(eng.boltsCollected);
      setBarrelRolls(eng.barrelRollsCount);
      if (eng.bigAirBanner) {
        setBigAirBanner({
          seconds: eng.bigAirBanner.seconds,
          points: eng.bigAirBanner.points,
        });
      } else {
        setBigAirBanner(null);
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
    const nextState = createInitialSilverSurferState(Date.now());
    engineRef.current = nextState;
    spacePressTimeRef.current = null;
    flyButtonPressTimeRef.current = null;
    keysDownRef.current = {};
    resetInputs();
    setScore(0);
    setMultiplier(1);
    setBestCombo(1);
    setDistance(0);
    setAirMeter(AIR_MAX);
    setBolts(0);
    setBarrelRolls(0);
    setBigAirBanner(null);
    setNewRecord(false);
    setReviveUsed(false);
    setCrashReason('');
    setWrittenDraft('');
    setStatus('playing');
  }, [resetInputs]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setSilverSurferMuted(next);
      return next;
    });
  }, []);

  const handleToggleFlashcards = useCallback(() => {
    setFlashcardsEnabled((prev) => {
      const next = !prev;
      setSilverSurferFlashcardsEnabled(next);
      return next;
    });
  }, []);

  const handleTogglePause = useCallback(() => {
    if (status === 'playing') {
      resetInputs();
      persistHighScore(engineRef.current?.score ?? 0, true);
      setStatus('paused');
    } else if (status === 'paused') {
      resetInputs();
      setStatus('playing');
    }
  }, [persistHighScore, resetInputs, status]);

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

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (isBreakPausedRef.current) return;

      if (e.code === 'KeyP') {
        e.preventDefault();
        handleTogglePause();
        return;
      }

      if (status === 'start') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          handleStartOrRestart();
        }
        return;
      }

      if (status === 'paused') {
        if (e.code === 'Space') {
          e.preventDefault();
          handleTogglePause();
        }
        return;
      }

      if (status === 'gameover') {
        if (e.code === 'Space' || e.code === 'Enter') {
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
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
          e.preventDefault();
        }

        const wasDown = Boolean(keysDownRef.current[e.code]);
        keysDownRef.current[e.code] = true;

        if (!wasDown) {
          if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
            inputRef.current.steerLeftTrigger = true;
          } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
            inputRef.current.steerRightTrigger = true;
          } else if (e.code === 'KeyQ') {
            inputRef.current.rollLeftTrigger = true;
          } else if (e.code === 'KeyE') {
            inputRef.current.rollRightTrigger = true;
          } else if (e.code === 'Space') {
            inputRef.current.hopTrigger = true; // Hop lifts immediately on Space tap
            inputRef.current.flyHeld = true; // hold = fly: thrust + AIR drain from the first frame
            spacePressTimeRef.current = performance.now();
          }
        }

        // Accelerate: W / ArrowUp / Shift
        inputRef.current.accelerate = Boolean(
          keysDownRef.current['KeyW'] ||
            keysDownRef.current['ArrowUp'] ||
            keysDownRef.current['ShiftLeft'] ||
            keysDownRef.current['ShiftRight'] ||
            virtualAccelerateRef.current,
        );

        // Dive: S / ArrowDown
        inputRef.current.dive = Boolean(
          keysDownRef.current['KeyS'] ||
            keysDownRef.current['ArrowDown'] ||
            virtualDiveRef.current,
        );
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDownRef.current[e.code] = false;

      if (status === 'playing' && e.code === 'Space') {
        spacePressTimeRef.current = null;
        inputRef.current.flyHeld = false;
      }

      inputRef.current.accelerate = Boolean(
        keysDownRef.current['KeyW'] ||
          keysDownRef.current['ArrowUp'] ||
          keysDownRef.current['ShiftLeft'] ||
          keysDownRef.current['ShiftRight'] ||
          virtualAccelerateRef.current,
      );

      inputRef.current.dive = Boolean(
        keysDownRef.current['KeyS'] ||
          keysDownRef.current['ArrowDown'] ||
          virtualDiveRef.current,
      );
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetInputs);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetInputs);
    };
  }, [
    handleStartOrRestart,
    handleTogglePause,
    mcOptions,
    quizInputMode,
    resetInputs,
    status,
  ]);

  // Three.js renderer instance
  const threeRendererRef = useRef<SilverSurfer3DRenderer | null>(null);

  useEffect(() => {
    return () => {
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
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const eng = engineRef.current;
      if (typeof window !== 'undefined') {
        (window as any).__silverSurferEngine = eng;
        (window as any).__silverSurfer3D = threeRendererRef.current;
      }

      if (status === 'playing' && !isBreakPausedRef.current) {
        // Space / Fly button hold evaluation (activates flight after ~150ms hold)
        if (spacePressTimeRef.current !== null) {
          if (keysDownRef.current['Space']) {
            inputRef.current.flyHeld = true;
          }
        }
        if (flyButtonPressTimeRef.current !== null) {
          if (flyButtonPressTimeRef.current > 0) {
            inputRef.current.flyHeld = true;
          }
        }

        const result = stepSilverSurfer(eng, dt, inputRef.current, muted);

        // Reset one-frame triggers
        inputRef.current.steerLeftTrigger = false;
        inputRef.current.steerRightTrigger = false;
        inputRef.current.rollLeftTrigger = false;
        inputRef.current.rollRightTrigger = false;
        inputRef.current.hopTrigger = false;

        syncHudFromEngine(eng);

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
            setStatus('gameover');
          }
        }
      } else if (status === 'gameover' || status === 'revive-quiz') {
        // Keep the tumble-onto-traffic crash animation playing under the overlay.
        stepSilverSurferCrash(eng, dt);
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
        if (threeRendererRef.current) {
          threeRendererRef.current.render(
            eng,
            canvasDims.width,
            canvasDims.height,
            status === 'start',
          );
          if (threeRendererRef.current.isLoaded && !isLoadedRef.current) {
            isLoadedRef.current = true;
            setIsLoaded(true);
          }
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
      playSilverSurferSound('hop', muted);
      syncHudFromEngine(eng);
      setStatus('playing');
    } else {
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

  return (
    <div
      data-testid="silver-surfer-mode"
      style={{ touchAction: 'none' }}
      className="relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-2 pb-2 sm:px-4 sm:pb-3 bg-[#0a0c10] text-[#f8fafc]"
    >
      {/* Top Header bar: Exit, Pool Selector, Break Timer, Pure Arcade toggle, Mute */}
      <header
        className="relative shrink-0 w-full max-w-5xl mx-auto z-40"
        style={{
          paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.25rem)',
        }}
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 bg-[#141413]/90 border border-stone-800 text-stone-200 backdrop-blur-md">
          {/* Left: Back to Games Hub */}
          <div className="flex items-center gap-2 min-w-0">
            {onExit && (
              <button
                type="button"
                data-testid="silversurfer-header-exit"
                onClick={onExit}
                className="inline-flex min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-stone-700 bg-stone-800/80 text-stone-200 hover:text-white hover:bg-stone-700 active:scale-95 transition-all cursor-pointer"
                aria-label="Exit to Games Hub"
                title="Exit to Games Hub"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-mono font-bold tracking-wider uppercase text-stone-300 truncate">
                SILVER SURFER
              </span>
              <span className="hidden sm:inline text-[10px] text-stone-400 font-mono">
                5-LANE FREEWAY
              </span>
            </div>
          </div>

          {/* Right: Pool Selector, Break Timer, Pure Arcade toggle, Mute */}
          <div className="flex items-center gap-1.5 text-xs shrink-0">
            {onSelectSource && (
              <div data-testid="silversurfer-pool-selector">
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
              className={`inline-flex min-h-[44px] px-2.5 items-center gap-1.5 rounded-lg border text-xs font-semibold active:scale-95 transition-all cursor-pointer ${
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
              data-testid="silversurfer-mute-toggle"
              onClick={handleToggleMute}
              className="inline-flex min-h-[44px] min-w-[44px] h-11 w-11 items-center justify-center rounded-lg border border-stone-800 bg-stone-900 text-stone-300 hover:text-white active:scale-95 transition-all cursor-pointer"
              aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Viewport */}
      <div
        ref={stageWrapperRef}
        className="relative z-10 flex-1 min-h-0 w-full max-w-5xl mx-auto my-1 sm:my-1.5 flex flex-col items-center justify-center"
      >
        <div className="relative w-full h-full rounded-2xl border border-stone-800 bg-[#090d16] overflow-hidden shadow-2xl flex items-center justify-center">
          <canvas
            ref={canvasRef}
            data-testid="silver-surfer-canvas"
            style={{ width: '100%', height: '100%', touchAction: 'none' }}
            className="w-full h-full block touch-none select-none"
          />

          {/* Section 9 HUD in play */}
          {status === 'playing' && (
            <>
              {/* Top-Left: SCORE with x1/x2, large score, M distance, AIR with thin bar */}
              <div className="absolute top-3 left-3 z-20 flex flex-col gap-0.5 text-white pointer-events-none [text-shadow:0_1px_4px_rgba(0,0,0,0.88)]">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-mono font-bold tracking-wider uppercase text-stone-100">
                    SCORE
                  </span>
                  <span
                    data-testid="silversurfer-multiplier"
                    className={`text-xs font-mono font-extrabold ${
                      multiplier > 1 ? 'text-fuchsia-300' : 'text-amber-300'
                    }`}
                  >
                    x{multiplier}
                  </span>
                </div>
                <div
                  data-testid="silversurfer-score"
                  className="text-2xl sm:text-3xl font-mono font-black tracking-tight"
                >
                  {score.toLocaleString()}
                </div>
                <div
                  data-testid="silversurfer-distance"
                  className="text-xs font-mono font-semibold text-stone-100 tracking-wide"
                >
                  {distance.toLocaleString()} M
                </div>

                {/* AIR meter: thin horizontal bar; white when high, red and short when low */}
                <div
                  data-testid="silversurfer-air-meter"
                  className="mt-1 flex items-center gap-1.5 w-36 sm:w-44"
                >
                  <span className="text-[10px] font-mono font-bold tracking-wider text-stone-100">
                    AIR
                  </span>
                  <div className="relative flex-1 h-1.5 bg-black/60 rounded-full overflow-hidden border border-white/20">
                    <div
                      data-testid="silversurfer-air-fill"
                      style={{ width: `${Math.max(0, Math.min(100, airMeter))}%` }}
                      className={`h-full transition-all duration-75 ${
                        airMeter <= 25 ? 'bg-red-500' : 'bg-white'
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Top-Right: ⚡ + bolt count, Pause button, Sound toggle */}
              <div className="absolute top-3 right-3 z-20 flex items-center gap-2 pointer-events-auto">
                <div
                  data-testid="silversurfer-bolts-count"
                  className="inline-flex items-center gap-1 rounded-md bg-black/70 border border-stone-800 px-2.5 py-1 text-xs font-mono font-bold text-amber-400 backdrop-blur-md"
                >
                  <span>⚡</span>
                  <span>{bolts}</span>
                </div>

                <button
                  type="button"
                  data-testid="silversurfer-pause-toggle"
                  onClick={handleTogglePause}
                  className="min-h-[44px] min-w-[44px] h-11 w-11 rounded-lg border border-stone-700 bg-black/70 text-white flex items-center justify-center hover:bg-stone-800 active:scale-95 transition cursor-pointer backdrop-blur-md"
                  aria-label="Pause Game"
                >
                  <Pause className="h-4 w-4" />
                </button>
              </div>

              {/* Centred BIG AIR banner on landing after long flight */}
              {bigAirBanner && (
                <div
                  data-testid="silversurfer-big-air-banner"
                  className="pointer-events-none absolute top-1/4 inset-x-0 z-30 flex flex-col items-center justify-center animate-bounce"
                >
                  <div className="rounded-2xl bg-black/85 border-2 border-amber-400 px-6 py-2.5 text-center shadow-2xl backdrop-blur-md">
                    <div className="text-sm font-mono font-black text-amber-400 tracking-wider">
                      BIG AIR {bigAirBanner.seconds}S
                    </div>
                    <div className="text-lg font-mono font-extrabold text-white">
                      +{bigAirBanner.points}
                    </div>
                  </div>
                </div>
              )}

              {/* Section 2 & 9 Touch controls (compact 2-row corner clusters on phones, single row on sm+) */}
              <div className="absolute bottom-2.5 sm:bottom-3 inset-x-2.5 sm:inset-x-3 z-20 flex items-end justify-between gap-2 pointer-events-none">
                {/* Bottom-left: ROLL L, ◀, ▶ */}
                <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center pointer-events-auto">
                  <button
                    type="button"
                    data-testid="silversurfer-roll-left"
                    onClick={() => triggerBarrelRoll(engineRef.current, -1, muted)}
                    className="min-h-[44px] min-w-[62px] h-11 px-2.5 rounded-lg border border-stone-700 bg-stone-900/90 text-stone-200 font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                  >
                    ROLL L
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-steer-left"
                      onClick={() => triggerLaneChange(engineRef.current, -1)}
                      className="min-h-[44px] min-w-[44px] h-11 w-11 rounded-lg border border-stone-700 bg-stone-900/90 text-white font-mono text-base font-bold flex items-center justify-center active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                      aria-label="Lane Left"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      data-testid="silversurfer-steer-right"
                      onClick={() => triggerLaneChange(engineRef.current, 1)}
                      className="min-h-[44px] min-w-[44px] h-11 w-11 rounded-lg border border-stone-700 bg-stone-900/90 text-white font-mono text-base font-bold flex items-center justify-center active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                      aria-label="Lane Right"
                    >
                      ▶
                    </button>
                  </div>
                </div>

                {/* Bottom-right: ROLL R, DIVE, ACCELERATE, FLY */}
                <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center pointer-events-auto">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-roll-right"
                      onClick={() => triggerBarrelRoll(engineRef.current, 1, muted)}
                      className="min-h-[44px] min-w-[62px] h-11 px-2.5 rounded-lg border border-stone-700 bg-stone-900/90 text-stone-200 font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                    >
                      ROLL R
                    </button>
                    <button
                      type="button"
                      data-testid="silversurfer-dive-btn"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        virtualDiveRef.current = true;
                        inputRef.current.dive = true;
                      }}
                      onPointerUp={() => {
                        virtualDiveRef.current = false;
                        inputRef.current.dive = false;
                      }}
                      onPointerCancel={() => {
                        virtualDiveRef.current = false;
                        inputRef.current.dive = false;
                      }}
                      onLostPointerCapture={() => {
                        virtualDiveRef.current = false;
                        inputRef.current.dive = false;
                      }}
                      className="min-h-[44px] min-w-[54px] h-11 px-2.5 rounded-lg border border-stone-700 bg-stone-900/90 text-stone-200 font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                    >
                      DIVE
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="silversurfer-accelerate-btn"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        virtualAccelerateRef.current = true;
                        inputRef.current.accelerate = true;
                      }}
                      onPointerUp={() => {
                        virtualAccelerateRef.current = false;
                        inputRef.current.accelerate = false;
                      }}
                      onPointerCancel={() => {
                        virtualAccelerateRef.current = false;
                        inputRef.current.accelerate = false;
                      }}
                      onLostPointerCapture={() => {
                        virtualAccelerateRef.current = false;
                        inputRef.current.accelerate = false;
                      }}
                      className="min-h-[44px] min-w-[70px] h-11 px-2.5 rounded-lg border border-stone-700 bg-stone-900/90 text-stone-200 font-mono text-xs font-bold active:scale-95 transition cursor-pointer backdrop-blur-md shadow-lg"
                    >
                      ACCELERATE
                    </button>
                  <button
                    type="button"
                    data-testid="silversurfer-fly-btn"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      inputRef.current.hopTrigger = true; // lifts immediately
                      inputRef.current.flyHeld = true;
                      flyButtonPressTimeRef.current = performance.now();
                    }}
                    onPointerUp={() => {
                      flyButtonPressTimeRef.current = null;
                      inputRef.current.flyHeld = false;
                    }}
                    onPointerCancel={() => {
                      flyButtonPressTimeRef.current = null;
                      inputRef.current.flyHeld = false;
                    }}
                    onLostPointerCapture={() => {
                      flyButtonPressTimeRef.current = null;
                      inputRef.current.flyHeld = false;
                    }}
                    className="min-h-[44px] min-w-[54px] h-11 px-3.5 rounded-lg bg-white text-black font-mono text-xs font-black shadow-xl active:scale-95 transition cursor-pointer"
                  >
                    FLY
                  </button>
                  </div>
                </div>
              </div>

              {/* Bottom centre notice, positioned above touch buttons so it never sits behind them */}
              <div
                data-testid="silversurfer-srs-notice"
                className="absolute bottom-[7.25rem] sm:bottom-16 inset-x-0 z-20 text-center text-[9px] sm:text-[10px] font-mono text-stone-400 pointer-events-none select-none px-4"
              >
                Games do not write ratings into your spaced-repetition (SRS) schedule
              </div>
            </>
          )}

          {/* Section 9 Menu Screen */}
          {status === 'start' && (
            <div
              data-testid="silversurfer-start-screen"
              className="absolute inset-0 z-30 flex flex-col items-center justify-between p-6 sm:p-8 bg-black/60 backdrop-blur-sm select-none"
            >
              {/* Header: LOADING 100% label + top-right Sound toggle */}
              <div className="w-full flex items-center justify-between">
                <div
                  data-testid="silversurfer-loading-label"
                  className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-widest uppercase text-stone-300"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isLoaded ? 'bg-emerald-400' : 'bg-stone-400'
                    }`}
                  />
                  <span>LOADING 100%</span>
                </div>
                <button
                  type="button"
                  data-testid="silversurfer-start-mute-toggle"
                  onClick={handleToggleMute}
                  className="min-h-[44px] min-w-[44px] h-11 w-11 rounded-lg border border-stone-700 bg-stone-900/80 text-stone-300 hover:text-white flex items-center justify-center active:scale-95 transition cursor-pointer"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>

              {/* Title layout mirroring Roadster Rush: "SILVER" in white with "SURFER" and red line */}
              <div className="flex flex-col items-center text-center my-auto">
                <div className="flex flex-col items-center tracking-tighter">
                  <span className="text-4xl sm:text-6xl font-black text-white uppercase font-sans">
                    SILVER
                  </span>
                  <span className="text-4xl sm:text-6xl font-black text-white uppercase font-sans -mt-2 sm:-mt-3">
                    SURFER
                  </span>
                  {/* Red underline */}
                  <div className="w-32 sm:w-48 h-1 bg-red-600 mt-1 mb-3 rounded-full" />
                </div>

                <p className="text-xs sm:text-sm font-mono text-stone-300 max-w-sm mb-6">
                  Traffic is a ground-level problem.
                </p>

                <button
                  type="button"
                  data-testid="silversurfer-start-btn"
                  onClick={handleStartOrRestart}
                  className="min-h-[44px] px-8 py-3 rounded-lg bg-white text-black font-mono font-bold text-sm tracking-wider uppercase hover:bg-stone-200 active:scale-95 transition-all cursor-pointer shadow-xl mb-3"
                >
                  PRESS SPACE TO START
                </button>

                <div
                  data-testid="silversurfer-start-best"
                  className="text-xs font-mono font-bold text-amber-400 uppercase tracking-widest"
                >
                  BEST {highScore.toLocaleString()}
                </div>
              </div>

              {/* Footer controls line & SRS note */}
              <div className="flex flex-col items-center gap-1.5 text-center">
                <div className="text-[10px] sm:text-[11px] font-mono text-stone-400 uppercase tracking-wider">
                  W / UP / SHIFT ACCELERATE • A/D LANES • SPACE HOP AND FLY • Q/E BARREL ROLL
                </div>
                <div
                  data-testid="silversurfer-srs-notice"
                  className="text-[10px] font-mono text-stone-500"
                >
                  Games do not write ratings into your spaced-repetition (SRS) schedule
                </div>
              </div>
            </div>
          )}

          {/* Section 9 Pause Screen */}
          {status === 'paused' && (
            <div
              data-testid="silversurfer-pause-overlay"
              className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 bg-black/80 backdrop-blur-md select-none text-center"
            >
              <div className="flex flex-col items-center max-w-sm space-y-4">
                <div>
                  <h2 className="text-3xl sm:text-4xl font-mono font-black text-white tracking-wider">
                    PAUSED
                  </h2>
                  <div className="w-20 h-1 bg-red-600 mx-auto mt-1 rounded-full" />
                </div>

                <p className="text-xs font-mono text-stone-300 italic">
                  The traffic will wait. It always does.
                </p>

                <button
                  type="button"
                  data-testid="silversurfer-resume-btn"
                  onClick={handleTogglePause}
                  className="min-h-[44px] px-8 py-2.5 rounded-lg bg-white text-black font-mono font-bold text-xs uppercase tracking-wider hover:bg-stone-200 active:scale-95 transition cursor-pointer shadow-xl"
                >
                  RESUME
                </button>

                <div className="text-[11px] font-mono text-stone-400">
                  PRESS P TO RESUME
                </div>
              </div>
            </div>
          )}

          {/* Flashcard Revive Modal */}
          {status === 'revive-quiz' && currentCard && resolvedPrompt && mcOptions && (
            <div
              data-testid="silversurfer-revive-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-md overflow-y-auto"
            >
              <div className="w-full max-w-lg max-h-[94dvh] rounded-2xl p-5 sm:p-6 text-white bg-[#141413] border border-stone-800 shadow-2xl flex flex-col my-auto">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-mono font-bold text-amber-400 bg-stone-900 border border-stone-800">
                      <Sparkles className="h-3.5 w-3.5" />
                      Answer 1 Card to Revive (1 revive per run)
                    </span>
                    <span className="text-[11px] font-mono text-emerald-400 pl-0.5">
                      Grants 3s invulnerability &amp; clears traffic ahead
                    </span>
                  </div>

                  <div className="inline-flex items-center rounded-lg bg-stone-900 border border-stone-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setQuizInputMode('mcq')}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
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
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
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
                  className="rounded-xl bg-stone-900 border border-stone-800 p-4 text-sm sm:text-base font-serif font-medium text-[#FAF9F5] leading-relaxed mb-3"
                  style={{ ['--text-primary' as string]: '#FAF9F5' }}
                >
                  <FormattedCardText text={resolvedPrompt.promptText} className="!text-[#FAF9F5]" />
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 scrollbar-thin">
                  {quizInputMode === 'mcq' ? (
                    mcOptions.options.map((opt, idx) => (
                      <button
                        key={`surfer-revive-${idx}`}
                        type="button"
                        data-testid={`silversurfer-revive-option-${idx}`}
                        onClick={() => handleReviveAnswer(idx === mcOptions.correctIndex)}
                        className="flex w-full min-h-[44px] items-start gap-2.5 rounded-lg border border-stone-800 bg-stone-900/60 p-2.5 text-left text-xs sm:text-sm text-stone-200 hover:border-stone-600 hover:bg-stone-800 transition cursor-pointer"
                      >
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-stone-800 font-mono text-[10px] font-bold text-stone-300 mt-0.5">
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
                        className="w-full min-h-[44px] px-3 rounded-lg bg-stone-900 border border-stone-800 text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-white"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="w-full min-h-[44px] rounded-lg bg-white text-black font-semibold py-2 text-xs cursor-pointer shadow-md"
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

          {/* Section 9 Game-Over Panel */}
          {status === 'gameover' && (
            <div
              data-testid="silversurfer-gameover-modal"
              className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md select-none"
            >
              {newRecord && <Confetti />}
              <div className="w-full max-w-sm rounded-2xl p-6 text-center space-y-4 text-white bg-[#141413]/95 border border-stone-800 shadow-2xl">
                {/* Random headline with red underline */}
                <div>
                  <h2 className="text-2xl font-mono font-black tracking-wider text-white">
                    {gameOverHeadline}
                  </h2>
                  <div className="w-20 h-1 bg-red-600 mx-auto mt-1 rounded-full" />
                </div>

                {/* Random quip */}
                <p className="text-xs font-mono text-stone-300 italic">
                  "{gameOverQuip}"
                </p>

                {/* Large score */}
                <div>
                  <div
                    data-testid="silversurfer-gameover-score"
                    className="text-4xl font-mono font-black tracking-tight text-white"
                  >
                    {score.toLocaleString()}
                  </div>
                  {newRecord && (
                    <div className="text-xs font-mono font-bold text-amber-400 mt-1 uppercase tracking-widest">
                      NEW BEST
                    </div>
                  )}
                  {highScore > 0 && (
                    <div
                      data-testid="silversurfer-gameover-best"
                      className="text-xs font-mono font-bold text-stone-400 mt-1 uppercase tracking-widest"
                    >
                      BEST {highScore.toLocaleString()}
                    </div>
                  )}
                </div>

                {/* Bottom row of three figures: " DISTANCE M", " BOLTS", "x BEST COMBO" */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-800 text-[11px] font-mono">
                  <div className="flex flex-col items-center">
                    <span data-testid="silversurfer-gameover-distance" className="font-bold text-white">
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
                    <span data-testid="silversurfer-gameover-best-combo" className="font-bold text-white">
                      x{bestCombo}
                    </span>
                    <span className="text-stone-400 text-[10px]">BEST COMBO</span>
                  </div>
                </div>

                {/* Actions: RETRY (underlined) and SPACE TO GO AGAIN */}
                <div className="pt-2 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    data-testid="silversurfer-gameover-retry"
                    onClick={handleStartOrRestart}
                    className="min-h-[44px] px-8 py-2.5 rounded-lg bg-white text-black font-mono font-bold text-xs uppercase tracking-wider hover:bg-stone-200 active:scale-95 transition cursor-pointer shadow-lg underline decoration-2 underline-offset-4"
                  >
                    RETRY
                  </button>
                  <div className="text-[10px] font-mono text-stone-400 uppercase tracking-widest">
                    SPACE TO GO AGAIN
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
