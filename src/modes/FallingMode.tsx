import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Crosshair,
  Flame,
  Keyboard,
  ListChecks,
  RotateCcw,
  Shield,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react';
import type { Deck, Rating, SRSCard } from '../types';
import { useOptionalStore } from '../store/StoreContext';
import { readSetting, writeSetting } from '../lib/repo';
import { FormattedCardText } from '../components/FormattedCardText';
import {
  STOPWORDS,
  buildMultipleChoiceOptions,
  checkWrittenAnswer,
} from '../lib/studyQuestions';
import { speak, ttsSupported } from '../lib/tts';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { GameBreakTimerBar } from '../components/GameBreakTimerBar';
import { Confetti } from '../components/Confetti';
import { cx } from '../lib/util';
import {
  getFallingWaveConfig,
  shouldAdvanceWave,
  TERMS_PER_WAVE,
} from '../lib/games/difficultyProgression';

export const FALLING_HIGH_SCORE_KEY = 'recall.falling.highScore';

export type CardSide = 'front' | 'back';
export type PowerUpType = 'freeze' | 'zap' | 'shield';

export interface FallingCapsule {
  id: string;
  card: SRSCard;
  promptSide: CardSide;
  answerSide: CardSide;
  promptText: string;
  answerText: string;
  x: number; // Percentage 16% .. 84% across screen
  y: number; // 0 (top) .. 100 (bottom defense line)
  speed: number; // y percentage per second
  isGold: boolean;
  powerUp?: PowerUpType;
}

export interface Particle {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface FallingModeProps {
  deck: Deck;
  onExit?: () => void;
  onSyncSrs?: (cardId: string, rating: Rating) => void;
  onSwitchMode?: (mode: StudySwitcherMode) => void;
  onSelectSource?: (sourceId: string) => void;
}

export function loadFallingHighScore(): number {
  const raw = readSetting(FALLING_HIGH_SCORE_KEY);
  const parsed = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function saveFallingHighScore(score: number): number {
  const prev = loadFallingHighScore();
  const next = Math.max(prev, Math.floor(score));
  writeSetting(FALLING_HIGH_SCORE_KEY, String(next));
  return next;
}

/**
 * Resolves the concise Term side for the falling capsule and the opposite Definition/Answer side
 * for the 4 Strike options so prompt and options never show the same side of a card.
 */
export function resolveFallingCapsuleSides(card: SRSCard): {
  promptSide: CardSide;
  answerSide: CardSide;
  promptText: string;
  answerText: string;
} {
  const front = card.front.trim();
  const back = card.back.trim();
  // Put the more concise side (the term) in the falling capsule, and the opposite side in the strike options
  const useFrontAsPrompt = front.length <= back.length * 1.15;
  if (useFrontAsPrompt) {
    return {
      promptSide: 'front',
      answerSide: 'back',
      promptText: front,
      answerText: back,
    };
  }
  return {
    promptSide: 'back',
    answerSide: 'front',
    promptText: back,
    answerText: front,
  };
}

const SPAWN_COLUMNS = [22, 40, 60, 78];

function createCapsuleForWave(
  activeCards: SRSCard[],
  wave: number,
  existingCapsules: FallingCapsule[],
  initialY = 6,
): FallingCapsule | null {
  if (activeCards.length === 0) return null;

  // Prefer cards not currently active on screen when possible
  const activeIds = new Set(existingCapsules.map((c) => c.card.id));
  const pool =
    activeCards.length > activeIds.size
      ? activeCards.filter((c) => !activeIds.has(c.id))
      : activeCards;
  const randomCard = pool[Math.floor(Math.random() * pool.length)];
  const resolved = resolveFallingCapsuleSides(randomCard);

  const waveConfig = getFallingWaveConfig(wave);
  const isGold = Math.random() < waveConfig.goldChance;
  const powerUps: PowerUpType[] = ['freeze', 'zap', 'shield'];
  const powerUp = isGold
    ? powerUps[Math.floor(Math.random() * powerUps.length)]
    : undefined;

  // Pick a horizontal column that avoids overlapping capsules near the top
  const upperCapsules = existingCapsules.filter((c) => c.y < 38);
  const availableCols = SPAWN_COLUMNS.filter((col) =>
    upperCapsules.every((c) => Math.abs(c.x - col) > 14),
  );
  const chosenCol =
    availableCols.length > 0
      ? availableCols[Math.floor(Math.random() * availableCols.length)]
      : SPAWN_COLUMNS[Math.floor(Math.random() * SPAWN_COLUMNS.length)];
  const jitter = (Math.random() - 0.5) * 6;

  // Escalating wave fall speed from difficultyProgression
  const speed = waveConfig.fallSpeed * (0.9 + Math.random() * 0.2);

  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    card: randomCard,
    promptSide: resolved.promptSide,
    answerSide: resolved.answerSide,
    promptText: resolved.promptText,
    answerText: resolved.answerText,
    x: Math.max(16, Math.min(84, chosenCol + jitter)),
    y: initialY,
    speed,
    isGold,
    powerUp,
  };
}

export function FallingMode({
  deck,
  onExit,
  onSyncSrs,
  onSwitchMode,
  onSelectSource,
}: FallingModeProps) {
  const optionalStore = useOptionalStore();

  const activeCards = useMemo(
    () => deck.cards.filter((c) => !c.hidden && c.front.trim() && c.back.trim()),
    [deck.cards],
  );

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => loadFallingHighScore());
  const [newRecord, setNewRecord] = useState(false);
  const [wave, setWave] = useState(1);
  const [isShuffled, setIsShuffled] = useState(true);
  const [capsulesCleared, setCapsulesCleared] = useState(0);
  const [shields, setShields] = useState(3);
  const [freezeTimer, setFreezeTimer] = useState(0);
  const [heldFreeze, setHeldFreeze] = useState(1);
  const [heldZap, setHeldZap] = useState(1);
  const [waveBanner, setWaveBanner] = useState<string | null>(null);
  const [comboMultiplier, setComboMultiplier] = useState(1);
  const [comboToast, setComboToast] = useState<{
    text: string;
    kind: 'info' | 'error';
  } | null>(null);
  const [wrongStrikeIndices, setWrongStrikeIndices] = useState<number[]>([]);
  const [shakingStrikeIdx, setShakingStrikeIdx] = useState<number | null>(null);
  const [wrongFeedback, setWrongFeedback] = useState<string | null>(null);
  const [selectedCapsuleId, setSelectedCapsuleId] = useState<string | null>(null);

  const [controlMode, setControlMode] = useState<'strike' | 'type'>('strike');
  const [typedInput, setTypedInput] = useState('');

  // Game State: 'playing' | 'paused' | 'intercept' | 'gameover'
  const [status, setStatus] = useState<'playing' | 'paused' | 'intercept' | 'gameover'>('playing');
  const [interceptCard, setInterceptCard] = useState<{
    card: SRSCard;
    promptText: string;
    answerText: string;
  } | null>(null);

  const [capsules, setCapsules] = useState<FallingCapsule[]>(() => {
    const first = createCapsuleForWave(activeCards, 1, [], 8);
    return first ? [first] : [];
  });
  const [particles, setParticles] = useState<Particle[]>([]);
  const [isBreakPaused, setIsBreakPaused] = useState(false);
  const isBreakPausedRef = useRef(false);
  isBreakPausedRef.current = isBreakPaused;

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

  // Mutable refs for 60fps loop so we never tear down requestAnimationFrame or call setState inside updaters
  const capsulesRef = useRef<FallingCapsule[]>(capsules);
  capsulesRef.current = capsules;
  const waveRef = useRef(wave);
  waveRef.current = wave;
  const freezeTimerRef = useRef(freezeTimer);
  freezeTimerRef.current = freezeTimer;
  const shieldsRef = useRef(shields);
  shieldsRef.current = shields;
  const nextSpawnTimeRef = useRef(2.4);
  const toastTimeoutRef = useRef<number | null>(null);
  const wrongShakeTimeoutRef = useRef<number | null>(null);
  const wrongFeedbackTimeoutRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, durationMs = 1500, kind: 'info' | 'error' = 'info') => {
      if (toastTimeoutRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(toastTimeoutRef.current);
      }
      setComboToast({ text: message, kind });
      if (typeof window !== 'undefined') {
        toastTimeoutRef.current = window.setTimeout(() => {
          setComboToast(null);
        }, durationMs);
      }
    },
    [],
  );

  const showWrongFeedback = useCallback((message: string, durationMs = 2400) => {
    if (wrongFeedbackTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(wrongFeedbackTimeoutRef.current);
    }
    setWrongFeedback(message);
    if (typeof window !== 'undefined') {
      wrongFeedbackTimeoutRef.current = window.setTimeout(() => {
        setWrongFeedback(null);
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(toastTimeoutRef.current);
      }
      if (wrongShakeTimeoutRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wrongShakeTimeoutRef.current);
      }
      if (wrongFeedbackTimeoutRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wrongFeedbackTimeoutRef.current);
      }
    };
  }, []);

  // Re-seed initial capsule ONLY when deck ID changes (never on card answer sync)
  useEffect(() => {
    const initial = createCapsuleForWave(activeCards, 1, [], 8);
    const nextList = initial ? [initial] : [];
    capsulesRef.current = nextList;
    setCapsules(nextList);
    setSelectedCapsuleId(initial?.id ?? null);
    nextSpawnTimeRef.current = 2.4;
  }, [deck.id]);

  const updateScore = useCallback(
    (pts: number) => {
      setScore((prev) => {
        const next = prev + pts;
        if (next > highScore) {
          const saved = saveFallingHighScore(next);
          setHighScore(saved);
          setNewRecord(true);
        }
        return next;
      });
    },
    [highScore],
  );

  const spawnExplosion = useCallback((x: number, y: number, color = '#38bdf8') => {
    const newParticles: Particle[] = [];
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.4;
      const speed = 36 + Math.random() * 68;
      newParticles.push({
        id: `p-${Date.now()}-${i}-${Math.random()}`,
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 === 0 ? color : '#fcd34d',
        life: 0,
        maxLife: 0.35 + Math.random() * 0.2,
        size: 3 + Math.random() * 3,
      });
    }
    setParticles((prev) => [...prev, ...newParticles]);
  }, []);

  // Target capsule: user-selected capsule if still active, otherwise the lowest (most urgent) capsule on screen
  const targetCapsule = useMemo(() => {
    if (capsules.length === 0) return null;
    if (selectedCapsuleId) {
      const explicit = capsules.find((c) => c.id === selectedCapsuleId);
      if (explicit) return explicit;
    }
    return [...capsules].sort((a, b) => b.y - a.y)[0];
  }, [capsules, selectedCapsuleId]);

  const targetCapsuleId = targetCapsule?.id ?? null;
  const targetCapsuleCard = targetCapsule?.card ?? null;
  const targetCapsuleAnswerSide = targetCapsule?.answerSide ?? 'back';

  // Reset per-target wrong Strike marks whenever the locked target changes
  useEffect(() => {
    setWrongStrikeIndices([]);
    setShakingStrikeIdx(null);
    setWrongFeedback(null);
  }, [targetCapsuleId]);

  const waveConfig = useMemo(() => getFallingWaveConfig(wave), [wave]);

  // Multiple Choice Options for the target capsule - depend on stable target identity so 60fps falling motion never rebuilds listeners
  const mcOptions = useMemo(() => {
    if (!targetCapsuleId || !targetCapsuleCard) return null;
    // Deterministic seed per capsule ID
    let hash = 0;
    for (let i = 0; i < targetCapsuleId.length; i++) {
      hash = (hash * 31 + targetCapsuleId.charCodeAt(i)) | 0;
    }
    return buildMultipleChoiceOptions(
      targetCapsuleCard,
      activeCards,
      targetCapsuleAnswerSide,
      Math.abs(hash) + capsulesCleared * 7 + wave * 13,
      waveConfig.distractorCount,
    );
  }, [
    activeCards,
    capsulesCleared,
    targetCapsuleAnswerSide,
    targetCapsuleCard,
    targetCapsuleId,
    wave,
    waveConfig.distractorCount,
  ]);

  // Handle capsule destruction (from Strike tap or Type command)
  const destroyCapsule = useCallback(
    (cap: FallingCapsule, wasCorrect: boolean) => {
      spawnExplosion(cap.x, cap.y, cap.isGold ? '#fbbf24' : '#38bdf8');

      let remainingCaps = capsulesRef.current.filter((c) => c.id !== cap.id);

      if (wasCorrect) {
        const pts = (10 + waveRef.current * 2) * comboMultiplier;
        updateScore(pts);
        setComboMultiplier((m) => Math.min(5, m + 1));

        // Collect or activate power-ups
        if (cap.powerUp === 'freeze') {
          setHeldFreeze((h) => Math.min(3, h + 1));
          showToast('❄️ Freeze Acquired! Press [F] or Tap to Freeze');
        } else if (cap.powerUp === 'zap') {
          setHeldZap((h) => Math.min(3, h + 1));
          showToast('⚡ Zap Acquired! Press [Z] or Tap to Zap');
        } else if (cap.powerUp === 'shield') {
          const nextShields = Math.min(3, shieldsRef.current + 1);
          shieldsRef.current = nextShields;
          setShields(nextShields);
          showToast('+1 Defense Shield Restored!');
        }

        // If the arena was cleared, immediately spawn a fresh capsule so gameplay never stalls
        if (remainingCaps.length === 0) {
          const currentCfg = getFallingWaveConfig(waveRef.current);
          const replacement = createCapsuleForWave(
            activeCards,
            waveRef.current,
            [],
            6,
          );
          if (replacement) {
            remainingCaps = [replacement];
            nextSpawnTimeRef.current = currentCfg.spawnIntervalSec;
          }
        }

        setCapsulesCleared((n) => {
          const next = n + 1;
          if (shouldAdvanceWave(waveRef.current, next)) {
            const targetWave = Math.floor(next / TERMS_PER_WAVE) + 1;
            const nextCfg = getFallingWaveConfig(targetWave);
            waveRef.current = targetWave;
            setWave(targetWave);
            setWaveBanner(nextCfg.label);
            showToast(
              `${nextCfg.label}! Speed ${nextCfg.fallSpeed}%/s · ${nextCfg.optionCount} Strike Choices`,
            );
            if (targetWave % 2 === 0) {
              setHeldFreeze((h) => Math.min(3, h + 1));
            } else {
              setHeldZap((h) => Math.min(3, h + 1));
            }
            if (typeof window !== 'undefined') {
              window.setTimeout(() => setWaveBanner(null), 2400);
            }
          }
          return next;
        });
      } else {
        setComboMultiplier(1);
      }

      capsulesRef.current = remainingCaps;
      setCapsules(remainingCaps);
    },
    [
      activeCards,
      comboMultiplier,
      onSyncSrs,
      optionalStore,
      showToast,
      spawnExplosion,
      updateScore,
    ],
  );

  const triggerFreeze = useCallback(() => {
    if (heldFreeze <= 0 || status !== 'playing' || isBreakPaused) return;
    setHeldFreeze((h) => Math.max(0, h - 1));
    freezeTimerRef.current = 5.0;
    setFreezeTimer(5.0);
    showToast('❄️ FREEZE ENGAGED! All terms halted (5.0s)');
  }, [heldFreeze, isBreakPaused, showToast, status]);

  const triggerZap = useCallback(() => {
    if (heldZap <= 0 || status !== 'playing' || isBreakPaused || capsulesRef.current.length === 0) return;
    setHeldZap((h) => Math.max(0, h - 1));
    const currentList = capsulesRef.current;
    const lowest = [...currentList].sort((a, b) => b.y - a.y)[0];
    if (lowest) {
      spawnExplosion(lowest.x, lowest.y, '#e11d48');
      showToast('⚡ ZAP BLAST! Lowest capsule destroyed');
      destroyCapsule(lowest, true);
    }
  }, [destroyCapsule, heldZap, isBreakPaused, showToast, spawnExplosion, status]);

  // Answering via Multiple-Choice Strike Button
  const handleStrikeOption = useCallback(
    (selectedIndex: number) => {
      if (!targetCapsule || !mcOptions || status !== 'playing' || isBreakPaused) return;
      if (wrongStrikeIndices.includes(selectedIndex)) return;
      const isCorrect = selectedIndex === mcOptions.correctIndex;
      if (isCorrect) {
        setWrongStrikeIndices([]);
        setShakingStrikeIdx(null);
        setWrongFeedback(null);
        destroyCapsule(targetCapsule, true);
      } else {
        setComboMultiplier(1);
        setWrongStrikeIndices((prev) =>
          prev.includes(selectedIndex) ? prev : [...prev, selectedIndex],
        );
        setShakingStrikeIdx(selectedIndex);
        if (wrongShakeTimeoutRef.current !== null && typeof window !== 'undefined') {
          window.clearTimeout(wrongShakeTimeoutRef.current);
        }
        if (typeof window !== 'undefined') {
          wrongShakeTimeoutRef.current = window.setTimeout(() => {
            setShakingStrikeIdx(null);
          }, 380);
        }
        optionalStore?.recordCardMiss(targetCapsule.card.id, 'game');
        const pushed = capsulesRef.current.map((c) =>
          c.id === targetCapsule.id ? { ...c, y: Math.min(82, c.y + 6) } : c,
        );
        capsulesRef.current = pushed;
        setCapsules(pushed);
        showWrongFeedback('Wrong choice: pick another option. Combo reset to 1x.');
        showToast('Strike Missed! Combo Reset (1x)', 1400, 'error');
      }
    },
    [
      destroyCapsule,
      isBreakPaused,
      mcOptions,
      optionalStore,
      showToast,
      showWrongFeedback,
      status,
      targetCapsule,
      wrongStrikeIndices,
    ],
  );

  // Keyboard shortcuts: 1-4 for Strike options, F for Freeze, Z for Zap
  useEffect(() => {
    if (status !== 'playing' || isBreakPaused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        if (heldFreeze > 0) {
          e.preventDefault();
          triggerFreeze();
        }
      } else if (e.key === 'z' || e.key === 'Z') {
        if (heldZap > 0) {
          e.preventDefault();
          triggerZap();
        }
      } else if (controlMode === 'strike') {
        const idx = parseInt(e.key, 10) - 1;
        const maxOptions = mcOptions?.options.length ?? 4;
        if (idx >= 0 && idx < maxOptions) {
          e.preventDefault();
          handleStrikeOption(idx);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [controlMode, handleStrikeOption, heldFreeze, heldZap, isBreakPaused, mcOptions, status, triggerFreeze, triggerZap]);

  // Answering via Type Command Bar
  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = typedInput.trim();
    if (!raw || capsulesRef.current.length === 0 || status !== 'playing' || isBreakPaused) return;
    const query = raw.toLowerCase();
    const isMeaningfulSubstring = query.length >= 4 && !STOPWORDS.has(query);

    // Check targetCapsule first, then any active capsule using fuzzy written check or meaningful prefix/substring match
    const ordered = targetCapsule
      ? [
          targetCapsule,
          ...capsulesRef.current.filter((c) => c.id !== targetCapsule.id),
        ]
      : capsulesRef.current;

    const match = ordered.find((c) => {
      const promptLower = c.promptText.toLowerCase();
      const answerLower = c.answerText.toLowerCase();
      if (
        checkWrittenAnswer(raw, c.promptText).correct ||
        checkWrittenAnswer(raw, c.answerText).correct
      ) {
        return true;
      }
      if (isMeaningfulSubstring) {
        return (
          promptLower.startsWith(query) ||
          answerLower.startsWith(query) ||
          promptLower.includes(query)
        );
      }
      return promptLower === query || answerLower === query;
    });

    if (match) {
      setWrongFeedback(null);
      destroyCapsule(match, true);
      setTypedInput('');
    } else {
      setComboMultiplier(1);
      if (targetCapsule) {
        optionalStore?.recordCardMiss(targetCapsule.card.id, 'game');
      }
      showWrongFeedback(`No match for "${raw}". Combo reset to 1x.`);
      showToast('No matching term found!', 1400, 'error');
      setTypedInput('');
    }
  };

  // Main 60fps Arcade Physics Loop (ref-driven, no nested state updaters)
  useEffect(() => {
    if (status !== 'playing' || activeCards.length === 0) return;

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      if (isBreakPausedRef.current) {
        lastTime = now;
        rafId = requestAnimationFrame(loop);
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // 1. Update freeze timer
      if (freezeTimerRef.current > 0) {
        const nextFreeze = Math.max(0, freezeTimerRef.current - dt);
        freezeTimerRef.current = nextFreeze;
        setFreezeTimer(nextFreeze);
      }

      // 2. Spawn capsules on cadence from wave difficulty curve
      let workingCapsules = [...capsulesRef.current];
      const activeWaveCfg = getFallingWaveConfig(waveRef.current);
      const maxConcurrent = activeWaveCfg.maxConcurrent;

      if (workingCapsules.length === 0) {
        const immediate = createCapsuleForWave(
          activeCards,
          waveRef.current,
          [],
          6,
        );
        if (immediate) {
          workingCapsules.push(immediate);
          nextSpawnTimeRef.current = activeWaveCfg.spawnIntervalSec;
        }
      } else {
        nextSpawnTimeRef.current -= dt;
        if (
          nextSpawnTimeRef.current <= 0 &&
          workingCapsules.length < maxConcurrent
        ) {
          const spawned = createCapsuleForWave(
            activeCards,
            waveRef.current,
            workingCapsules,
            4,
          );
          if (spawned) {
            workingCapsules.push(spawned);
          }
          nextSpawnTimeRef.current = activeWaveCfg.spawnIntervalSec;
        }
      }

      // 3. Advance capsule fall positions when not frozen
      let breachedCapsule: FallingCapsule | null = null;
      if (freezeTimerRef.current <= 0) {
        const updatedCapsules: FallingCapsule[] = [];
        for (const cap of workingCapsules) {
          const nextY = cap.y + cap.speed * dt;
          if (nextY >= 88 && !breachedCapsule) {
            breachedCapsule = cap;
          } else {
            updatedCapsules.push({ ...cap, y: nextY });
          }
        }
        workingCapsules = updatedCapsules;
      }

      capsulesRef.current = workingCapsules;
      setCapsules(workingCapsules);

      // 4. Advance particle explosions
      setParticles((prev) =>
        prev.length === 0
          ? prev
          : prev
              .map((p) => ({
                ...p,
                life: p.life + dt,
                x: p.x + (p.vx * dt) / 8,
                y: p.y + (p.vy * dt) / 8,
              }))
              .filter((p) => p.life < p.maxLife),
      );

      // 5. Handle defense line breach cleanly outside state updaters
      if (breachedCapsule) {
        setComboMultiplier(1);
        const nextShields = Math.max(0, shieldsRef.current - 1);
        shieldsRef.current = nextShields;
        setShields(nextShields);

        optionalStore?.recordCardMiss(breachedCapsule.card.id, 'game');

        if (nextShields <= 0) {
          setStatus('gameover');
          return;
        } else {
          setInterceptCard({
            card: breachedCapsule.card,
            promptText: breachedCapsule.promptText,
            answerText: breachedCapsule.answerText,
          });
          setStatus('intercept');
          return;
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeCards, onSyncSrs, status]);

  const handleResumeFromIntercept = () => {
    setInterceptCard(null);
    if (capsulesRef.current.length === 0) {
      const nextCap = createCapsuleForWave(
        activeCards,
        waveRef.current,
        [],
        6,
      );
      if (nextCap) {
        capsulesRef.current = [nextCap];
        setCapsules([nextCap]);
      }
    }
    setStatus('playing');
  };

  const handleRestart = () => {
    const first = createCapsuleForWave(activeCards, 1, [], 8);
    const initialList = first ? [first] : [];
    capsulesRef.current = initialList;
    waveRef.current = 1;
    freezeTimerRef.current = 0;
    shieldsRef.current = 3;
    nextSpawnTimeRef.current = 2.4;

    setScore(0);
    setNewRecord(false);
    setWave(1);
    setCapsulesCleared(0);
    setShields(3);
    setFreezeTimer(0);
    setComboMultiplier(1);
    setComboToast(null);
    setWrongStrikeIndices([]);
    setShakingStrikeIdx(null);
    setWrongFeedback(null);
    setCapsules(initialList);
    setSelectedCapsuleId(first?.id ?? null);
    setParticles([]);
    setInterceptCard(null);
    setTypedInput('');
    setStatus('playing');
  };

  if (activeCards.length === 0) {
    return (
      <div className="relative w-full h-dvh max-h-dvh overflow-hidden flex flex-col">
        <header
          className="shrink-0 px-3 sm:px-6 pb-2"
          style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
        >
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Exit Falling Terms"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
        </header>
        <div className="mx-auto my-auto max-w-2xl p-4 text-center">
          <div className="glass-panel rounded-3xl p-8">
            <p className="text-base font-medium text-[var(--text-primary)]">
              No cards available for Falling Terms in this set.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="falling-mode"
      className="relative w-full h-dvh max-h-dvh overflow-hidden flex flex-col justify-between px-3 pb-3 sm:px-6 sm:pb-5"
    >
      {/* Safe-Area Top Header */}
      <header
        className="relative shrink-0 w-full max-w-4xl mx-auto z-50"
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.4rem)' }}
      >
        <div className="glass-panel relative !overflow-visible flex flex-col gap-2 rounded-full sm:rounded-2xl px-2 py-1.5 sm:px-5 sm:py-2.5">
          {onSwitchMode && (
            <div className="hidden md:flex items-center justify-center pb-2 border-b border-[var(--border-subtle)]/60">
              <StudyModeSwitcher
                currentMode="falling"
                onSelectMode={onSwitchMode}
                compact
                includeAllGames
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-1 sm:gap-2">
            <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1 sm:flex-initial">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-9 w-9 sm:min-h-[36px] sm:min-w-[36px] sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Exit Falling Terms"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <span className="hidden md:inline-flex min-h-[36px] h-9 items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-3 text-[11px] font-semibold tracking-wider text-amber-800 dark:text-amber-300 uppercase shrink-0">
                <Flame className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span className="hidden sm:inline">Falling Terms</span>
              </span>
              {onSelectSource && (
                <StudySourceSelector
                  currentDeckId={deck.id}
                  currentDeckName={deck.name}
                  onSelectSource={onSelectSource}
                  compact
                />
              )}
            </div>

            <div className="flex items-center gap-1 sm:gap-2 text-xs tabular-nums shrink-0">
              <GameBreakTimerBar onBackToStudy={onExit} onPauseStateChange={setIsBreakPaused} />
              <span
                data-testid="falling-wave-badge"
                className="hidden sm:inline-flex min-h-[36px] h-9 items-center gap-1 rounded-full border border-indigo-500/35 bg-indigo-500/15 px-3 font-bold text-indigo-600 dark:text-indigo-200"
                title={`${waveConfig.label} · Speed ${waveConfig.fallSpeed}%/s · ${waveConfig.optionCount} Strike Choices`}
              >
                <span>{waveConfig.label}</span>
              </span>
              <span
                data-testid="falling-shields"
                className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 sm:px-3 font-bold text-cyan-700 dark:text-cyan-300"
                title="Defense Shields: absorbs 1 capsule impact before defeat. Each breached capsule costs 1 shield."
              >
                <Shield className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
                {shields}
              </span>
              <span className="inline-flex h-9 sm:min-h-[36px] sm:h-9 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 sm:px-3 font-bold text-[var(--text-primary)]">
                <span className="hidden sm:inline mr-1">Score:</span><span data-testid="falling-score">{score}</span>
              </span>
              <span className="hidden sm:inline-flex min-h-[36px] h-9 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 font-bold text-amber-600 dark:text-amber-300">
                <Trophy className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                <span data-testid="falling-high-score">{highScore}</span>
              </span>
              <button
                type="button"
                data-testid="falling-shuffle-toggle"
                onClick={() => setIsShuffled((v) => !v)}
                className={`inline-flex h-9 w-9 sm:min-h-[36px] sm:min-w-0 sm:h-9 sm:w-auto px-0 sm:px-3 items-center justify-center gap-1.5 rounded-full border text-xs font-semibold transition-colors duration-150 cursor-pointer shrink-0 ${
                  isShuffled
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                aria-label="Toggle Shuffle Capsules"
                title="Toggle Shuffle Capsules"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Shuffle</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="hidden sm:inline-flex sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 items-center justify-center rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                aria-label="Restart Falling Terms"
                title="Restart Falling Terms"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Falling Arcade Arena */}
      <div className="relative z-10 flex-1 min-h-0 w-full max-w-4xl mx-auto my-1.5 sm:my-2 flex flex-col justify-between">
        <div className="relative w-full flex-1 min-h-0 rounded-2xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[#efe8d8] dark:bg-[#07090e] dark:bg-gradient-to-b dark:from-[#07090e] dark:via-[#0f1422] dark:to-[#0a0d17] overflow-hidden shadow-2xl flex flex-col">
          {/* Top Status HUD: Structural non-overlapping header bar sitting above the falling arena */}
          <div className="shrink-0 w-full px-2 sm:px-3 py-1.5 sm:py-2 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 dark:bg-[#090d16]/90 backdrop-blur-md flex items-center justify-between gap-1 sm:gap-2 z-20 text-xs">
            <span className="inline-flex h-8 sm:h-auto items-center rounded-full bg-indigo-500/20 dark:bg-indigo-950/90 border border-indigo-400/40 px-2.5 py-0 sm:py-0.5 font-bold text-indigo-900 dark:text-indigo-100 tabular-nums text-[11px] shrink-0">
              {waveConfig.label}
              <span className="hidden sm:inline"> · {capsulesCleared} cleared</span>
            </span>

            {/* Power-up Inventory & Activation Buttons */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="falling-powerup-freeze"
                onClick={triggerFreeze}
                disabled={heldFreeze <= 0}
                title="Freeze power-up: halts all falling capsules for 5 seconds (Hotkey: F)"
                className={cx(
                  'inline-flex h-8 sm:h-auto items-center gap-1 rounded-full border px-2.5 sm:px-2 py-0 sm:py-0.5 text-[11px] font-mono font-bold transition-all cursor-pointer',
                  heldFreeze > 0
                    ? 'border-cyan-500/60 bg-cyan-500/25 dark:bg-cyan-950/90 text-cyan-900 dark:text-cyan-100 hover:bg-cyan-500/40 hover:scale-105 shadow-md shadow-cyan-500/20'
                    : 'border-[var(--border-subtle)] bg-stone-200/85 dark:border-white/15 dark:bg-[#141a28] text-stone-700 dark:text-slate-300 cursor-not-allowed',
                )}
              >
                <span>❄️ <span className="hidden sm:inline">[F] </span>Freeze</span>
                <span className="rounded-full bg-cyan-500/30 dark:bg-cyan-800/80 px-1.5 py-0.2 text-[10px] text-cyan-950 dark:text-white">
                  {heldFreeze}
                </span>
              </button>

              <button
                type="button"
                data-testid="falling-powerup-zap"
                onClick={triggerZap}
                disabled={heldZap <= 0}
                title="Zap power-up: vaporizes lowest falling capsule instantly (Hotkey: Z)"
                className={cx(
                  'inline-flex h-8 sm:h-auto items-center gap-1 rounded-full border px-2.5 sm:px-2 py-0 sm:py-0.5 text-[11px] font-mono font-bold transition-all cursor-pointer',
                  heldZap > 0
                    ? 'border-amber-500/60 bg-amber-500/25 dark:bg-amber-950/90 text-amber-900 dark:text-amber-100 hover:bg-amber-500/40 hover:scale-105 shadow-md shadow-amber-500/20'
                    : 'border-[var(--border-subtle)] bg-stone-200/85 dark:border-white/15 dark:bg-[#141a28] text-stone-700 dark:text-slate-300 cursor-not-allowed',
                )}
              >
                <span>⚡ <span className="hidden sm:inline">[Z] </span>Zap</span>
                <span className="rounded-full bg-amber-500/30 dark:bg-amber-800/80 px-1.5 py-0.2 text-[10px] text-amber-950 dark:text-white">
                  {heldZap}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                data-testid="falling-combo-formula"
                className="hidden sm:inline-flex text-[10px] font-mono text-cyan-700 dark:text-cyan-300 font-semibold"
                title="Scoring formula: 12 base pts × combo multiplier (+1x per hit up to 5x, resets on miss)"
              >
                12 base × combo (+1x per hit to 5x)
              </span>

              {freezeTimer > 0 ? (
                <span className="inline-flex h-8 sm:h-auto items-center rounded-full bg-cyan-500/25 border border-cyan-400/40 px-2.5 py-0 sm:py-0.5 font-bold text-cyan-800 dark:text-cyan-200 animate-pulse text-[11px]">
                  Frozen ({freezeTimer.toFixed(1)}s)
                </span>
              ) : comboMultiplier > 1 ? (
                <span className="inline-flex h-8 sm:h-auto items-center rounded-full bg-amber-500/25 border border-amber-400/40 px-2.5 py-0 sm:py-0.5 font-bold text-amber-800 dark:text-amber-300 text-[11px]">
                  {comboMultiplier}x Combo!
                </span>
              ) : null}
            </div>
          </div>

          {/* Falling Term Capsules */}
          <div
            style={{ touchAction: 'none' }}
            className="relative flex-1 min-h-[160px] w-full overflow-hidden touch-none select-none"
          >
            {/* Centered Arena Toast (non-clipping on mobile and desktop) */}
            {comboToast && (
              <div
                data-testid="falling-toast"
                role={comboToast.kind === 'error' ? 'alert' : 'status'}
                className={cx(
                  'pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full border px-3 py-1 text-center text-[11px] font-bold shadow-lg backdrop-blur-md transition-all',
                  comboToast.kind === 'error'
                    ? 'border-rose-500/70 bg-rose-950/90 text-rose-100'
                    : 'border-emerald-400/50 bg-emerald-950/85 text-emerald-100',
                )}
              >
                {comboToast.text}
              </div>
            )}

            {/* Frozen Screen Overlay */}
            {freezeTimer > 0 && (
              <div className="pointer-events-none absolute inset-0 bg-cyan-950/20 backdrop-blur-[1px] border-2 border-cyan-400/40 z-20 flex items-center justify-center">
                <span className="rounded-full bg-cyan-950/80 border border-cyan-400/60 px-4 py-1.5 text-sm font-mono font-bold text-cyan-200 shadow-xl animate-pulse">
                  ❄️ FROZEN: {freezeTimer.toFixed(1)}s
                </span>
              </div>
            )}

            {/* Wave Announcement Banner */}
            {waveBanner && (
              <div
                data-testid="falling-wave-banner"
                className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-xs"
              >
                <div className="rounded-3xl border-2 border-cyan-400 bg-[#081226]/90 px-8 py-5 text-center shadow-2xl animate-bounce">
                  <span className="text-3xl sm:text-4xl font-mono font-black text-white tracking-widest uppercase">
                    {waveBanner}
                  </span>
                  <p className="mt-1 text-xs font-mono text-cyan-300">
                    SPEED {waveConfig.fallSpeed}%/S · {waveConfig.optionCount} STRIKE CHOICES · POWER-UP ONLINE
                  </p>
                </div>
              </div>
            )}
            {capsules.map((cap) => {
              const isTarget = targetCapsule?.id === cap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  data-testid="falling-capsule"
                  onClick={() => setSelectedCapsuleId(cap.id)}
                  className={cx(
                    'absolute -translate-x-1/2 rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2 font-bold shadow-xl border backdrop-blur-xl transition-colors duration-100 text-left cursor-pointer max-w-[192px] sm:max-w-[272px]',
                    cap.promptText.length > 90 ? 'text-[10px]' : 'text-[11px] sm:text-xs',
                    cap.isGold
                      ? 'border-amber-500/90 bg-amber-500/25 text-amber-900 dark:text-amber-100 shadow-amber-500/20 sepia:text-amber-950 sepia:bg-amber-100/90'
                      : isTarget
                        ? 'border-cyan-500/90 bg-cyan-500/25 text-cyan-950 dark:text-cyan-50 ring-2 ring-cyan-400/45 shadow-cyan-500/25 z-10 sepia:text-cyan-950 sepia:bg-cyan-100/90'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-md dark:border-white/20 dark:bg-slate-900/80 dark:text-slate-100 hover:border-cyan-400 sepia:text-stone-900 sepia:bg-[#f6f1e5]',
                  )}
                  style={{
                    left: `clamp(100px, ${cap.x}%, calc(100% - 100px))`,
                    top: `${cap.y}%`,
                  }}
                >
                  <div className="flex items-start gap-1.5">
                    {cap.isGold ? (
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-300 animate-spin" />
                    ) : isTarget ? (
                      <Crosshair className="h-3.5 w-3.5 shrink-0 mt-0.5 text-cyan-300" />
                    ) : null}
                    <span className="whitespace-normal break-words leading-snug">
                      {cap.promptText}
                    </span>
                    {cap.powerUp && (
                      <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-[#141413] text-amber-300 border border-amber-400/40 font-mono">
                        {cap.powerUp === 'freeze'
                          ? 'FREEZE'
                          : cap.powerUp === 'zap'
                            ? 'ZAP'
                            : '+1 SHIELD'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {/* Particle Explosions */}
            {particles.map((p) => (
              <div
                key={p.id}
                className="absolute rounded-full pointer-events-none"
                style={{
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  backgroundColor: p.color,
                  opacity: Math.max(0, 1 - p.life / p.maxLife),
                  transform: 'translate(-50%, -50%)',
                }}
              />
            ))}

            {/* Glowing Bottom Defense Line */}
            <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-cyan-500 via-rose-500 to-cyan-500 shadow-[0_0_12px_rgba(244,63,94,0.8)]" />
          </div>

          {/* Bottom Controls Stage: Locked Target Prompt + Strike 4-Choice Buttons or Type Bar */}
          <div className="shrink-0 p-2 sm:p-4 border-t border-[var(--border-subtle)] bg-[var(--surface-card)] dark:bg-slate-950/85 backdrop-blur-2xl space-y-1.5 sm:space-y-2.5">
            <div
              data-testid="falling-rules-bar"
              className="hidden sm:flex flex-wrap items-center justify-between text-[10px] font-mono text-[var(--text-tertiary)] dark:text-slate-400 sepia:text-stone-800 border-b border-[var(--border-subtle)]/40 pb-1.5"
            >
              <span>Rules: 12 base × combo multiplier (+1x per hit up to 5x, resets on miss)</span>
              <span>Freeze [F] halts 5s · Zap [Z] destroys lowest · Breaches cost 1 shield</span>
            </div>
            <div className="hidden sm:block text-center text-[10px] font-mono text-[var(--text-muted)] sepia:text-stone-700 select-none">
              Games do not change SRS intervals; misses are listed in Weak Spots
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
              <div className="contents sm:flex sm:items-center sm:gap-2 sm:min-w-0 sm:flex-1">
                <span className="order-1 sm:order-none inline-flex h-7 sm:h-auto items-center gap-1 rounded-full sm:rounded-md bg-cyan-500/15 border border-cyan-400/30 px-2.5 sm:px-2 py-0 sm:py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-800 dark:text-cyan-300 shrink-0">
                  <Crosshair className="h-3 w-3" />
                  Locked Target
                </span>
                {targetCapsule && (
                  <span
                    data-testid="falling-target-prompt"
                    className={cx(
                      'order-3 sm:order-none w-full sm:w-auto sm:flex-1 font-semibold text-[var(--text-primary)] dark:text-white whitespace-normal break-words leading-snug select-text max-h-20 sm:max-h-28 overflow-y-auto scrollbar-none',
                      targetCapsule.promptText.length > 120
                        ? 'text-[11px] sm:text-xs'
                        : 'text-xs sm:text-sm',
                    )}
                  >
                    {targetCapsule.promptText}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  setControlMode((m) => (m === 'strike' ? 'type' : 'strike'))
                }
                className="order-2 sm:order-none inline-flex h-7 sm:h-auto items-center gap-1.5 rounded-full sm:rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] dark:border-white/15 dark:bg-white/[0.06] hover:bg-[var(--surface-subtle)] dark:hover:bg-white/[0.12] px-2.5 py-0 sm:py-1 text-[11px] font-medium text-[var(--text-primary)] dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                {controlMode === 'strike' ? (
                  <>
                    <Keyboard className="h-3 w-3" />
                    <span className="sm:hidden">Type-In</span><span className="hidden sm:inline">Switch to Type-In</span>
                  </>
                ) : (
                  <>
                    <ListChecks className="h-3 w-3" />
                    <span className="sm:hidden">Strike</span><span className="hidden sm:inline">Switch to 4-Choice Strike</span>
                  </>
                )}
              </button>
            </div>

            {wrongFeedback && (
              <div
                data-testid="falling-wrong-feedback"
                role="alert"
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 py-1.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200"
              >
                <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                <span className="whitespace-normal break-words">{wrongFeedback}</span>
              </div>
            )}

            {controlMode === 'strike' ? (
              <div
                className={cx(
                  'grid gap-1.5 sm:gap-2',
                  (mcOptions?.options.length ?? 4) >= 5
                    ? 'grid-cols-2 sm:grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-2',
                )}
              >
                {mcOptions ? (
                  mcOptions.options.map((opt, idx) => {
                    const isWrong = wrongStrikeIndices.includes(idx);
                    const isShaking = shakingStrikeIdx === idx;
                    return (
                      <button
                        key={`strike-opt-${idx}`}
                        type="button"
                        disabled={isWrong}
                        aria-invalid={isWrong || undefined}
                        data-testid={`falling-strike-option-${idx}`}
                        onClick={() => handleStrikeOption(idx)}
                        className={cx(
                          'flex items-start gap-1.5 sm:gap-2 rounded-2xl sm:rounded-xl border px-3 py-2 sm:p-2.5 text-left text-xs transition-all min-h-[44px]',
                          isWrong
                            ? 'border-rose-500/60 bg-rose-500/15 text-rose-800 dark:text-rose-200 cursor-not-allowed opacity-85'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] dark:border-white/15 dark:bg-white/[0.06] hover:bg-[var(--surface-subtle)] dark:hover:bg-white/[0.12] hover:border-cyan-500 dark:hover:border-cyan-400 text-[var(--text-primary)] dark:text-slate-100 cursor-pointer',
                          isShaking && 'bouncematch-shake',
                        )}
                      >
                        <span
                          className={cx(
                            'inline-flex h-5 w-5 shrink-0 mt-0.5 items-center justify-center rounded-full sm:rounded-md border text-[10px] font-mono font-bold tabular-nums',
                            isWrong
                              ? 'border-rose-500/50 bg-rose-500/20 text-rose-700 dark:text-rose-300'
                              : 'bg-[var(--surface-subtle)] dark:bg-black/40 border-[var(--border-subtle)] dark:border-white/10 text-cyan-800 dark:text-cyan-300',
                          )}
                        >
                          {isWrong ? <XCircle className="h-3.5 w-3.5" /> : idx + 1}
                        </span>
                        <span
                          className={cx(
                            'flex-1 min-w-0 whitespace-normal break-words max-h-24 overflow-y-auto scrollbar-none',
                            opt.length > 110
                              ? 'text-[10px] leading-tight'
                              : opt.length > 65
                                ? 'text-[10.5px] sm:text-[11px] leading-snug'
                                : 'text-[11px] sm:text-xs leading-tight sm:leading-snug',
                          )}
                        >
                          {opt}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="col-span-2 text-center text-xs text-[var(--text-secondary)] py-3">
                    Waiting for incoming capsules...
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 touch-auto select-text">
                {targetCapsule && (
                  <div className="rounded-2xl sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 px-3.5 sm:px-3 py-2 text-xs leading-relaxed max-h-24 overflow-y-auto scrollbar-thin select-text">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-700 dark:text-cyan-400 mr-2">
                      Clue:
                    </span>
                    {targetCapsule.answerText}
                  </div>
                )}
                <form onSubmit={handleTypeSubmit} className="flex gap-2">
                  <input
                    type="text"
                    value={typedInput}
                    onChange={(e) => setTypedInput(e.target.value)}
                    placeholder="Type term or answer to destroy..."
                    autoFocus
                    data-testid="falling-type-input"
                    className="flex-1 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 sm:px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] dark:border-white/20 dark:bg-black/50 dark:text-white dark:placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-400 touch-auto select-text"
                  />
                  <button
                    type="submit"
                    className="rounded-full sm:rounded-xl bg-[var(--accent)] px-5 sm:px-4 py-2.5 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 cursor-pointer"
                  >
                    Fire
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Learning Intercept Glass Card (Shown immediately on miss/breach) */}
          {status === 'intercept' && interceptCard && (
            <div
              data-testid="falling-intercept-modal"
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-3 sm:p-4 md:p-6 backdrop-blur-md overflow-y-auto"
            >
              <div className="glass-panel w-full max-w-md md:max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 space-y-4 my-auto scrollbar-thin">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-500/30 px-3 py-0.5 text-xs font-bold text-rose-300">
                    <XCircle className="h-4 w-4 shrink-0" />
                    Defense Breached (-1 Shield)
                  </span>
                  {ttsSupported() && (
                    <button
                      type="button"
                      onClick={() => speak(interceptCard.answerText)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Speak answer"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-1.5 max-h-36 overflow-y-auto scrollbar-thin">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                    Missed Term
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)] break-words whitespace-normal">
                    <FormattedCardText text={interceptCard.promptText} />
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3.5 space-y-1 max-h-48 overflow-y-auto scrollbar-thin">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-500 dark:text-cyan-400 font-mono">
                    Definition / Answer
                  </div>
                  <div className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed font-medium break-words whitespace-normal">
                    <FormattedCardText text={interceptCard.answerText} />
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="falling-resume-button"
                  onClick={handleResumeFromIntercept}
                  className="w-full min-h-[44px] sm:min-h-0 rounded-full sm:rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 cursor-pointer"
                >
                  Resume Defense -&gt;
                </button>
              </div>
            </div>
          )}

          {/* Game Over Modal */}
          {status === 'gameover' && (
            <div
              data-testid="falling-gameover-modal"
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-3 sm:p-4 md:p-6 backdrop-blur-md overflow-y-auto"
            >
              {newRecord && <Confetti />}
              <div className="glass-panel w-full max-w-md md:max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl p-5 sm:p-6 text-center space-y-4 my-auto scrollbar-thin">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full sm:rounded-2xl bg-amber-500/15 text-amber-400">
                  <Trophy className="h-6 w-6" />
                </div>
                {newRecord && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-0.5 text-xs font-bold text-amber-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    New Falling Terms Record!
                  </span>
                )}
                <div>
                  <h2 className="text-xl font-bold text-[var(--text-primary)]">
                    All Shields Depleted
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Defended {capsulesCleared} capsules across Wave {wave}.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                    <div className="text-2xl font-extrabold text-[var(--text-primary)]">
                      {score}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Final Score
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-3">
                    <div className="text-2xl font-extrabold text-amber-500 dark:text-amber-300">
                      {highScore}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      High Score
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-3 pt-2">
                  {onExit && (
                    <button
                      type="button"
                      onClick={onExit}
                      className="min-h-[44px] sm:min-h-0 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 sm:px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Exit
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="falling-play-again"
                    onClick={handleRestart}
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-2 rounded-full sm:rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Play Again
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
