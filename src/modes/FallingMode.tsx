import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Flame,
  RotateCcw,
  Shield,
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
  buildMultipleChoiceOptions,
  resolvePromptAndAnswer,
} from '../lib/studyQuestions';
import { speak, ttsSupported } from '../lib/tts';
import { StudyModeSwitcher, type StudySwitcherMode } from '../components/StudyModeSwitcher';
import { StudySourceSelector } from '../components/StudySourceSelector';
import { Confetti } from '../components/Confetti';
import { cx } from '../lib/util';

export const FALLING_HIGH_SCORE_KEY = 'recall.falling.highScore';

export type PowerUpType = 'freeze' | 'zap' | 'shield';

export interface FallingCapsule {
  id: string;
  card: SRSCard;
  promptText: string;
  answerText: string;
  x: number; // Percentage 10% .. 90% across screen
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

export function FallingMode({
  deck,
  onExit,
  onSyncSrs,
  onSwitchMode,
  onSelectSource,
}: FallingModeProps) {
  const optionalStore = useOptionalStore();

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => loadFallingHighScore());
  const [newRecord, setNewRecord] = useState(false);
  const [wave, setWave] = useState(1);
  const [capsulesCleared, setCapsulesCleared] = useState(0);
  const [shields, setShields] = useState(3);
  const [freezeTimer, setFreezeTimer] = useState(0); // seconds remaining of freeze
  const [comboMultiplier, setComboMultiplier] = useState(1);
  const [comboToast, setComboToast] = useState<string | null>(null);

  const [controlMode, setControlMode] = useState<'strike' | 'type'>('strike');
  const [typedInput, setTypedInput] = useState('');

  // Game State: 'playing' | 'paused' | 'intercept' | 'gameover'
  const [status, setStatus] = useState<'playing' | 'paused' | 'intercept' | 'gameover'>('playing');
  const [interceptCard, setInterceptCard] = useState<{
    card: SRSCard;
    promptText: string;
    answerText: string;
  } | null>(null);

  const activeCards = useMemo(
    () => deck.cards.filter((c) => c.front.trim() && c.back.trim()),
    [deck.cards],
  );

  const [capsules, setCapsules] = useState<FallingCapsule[]>([]);
  const [particles, setParticles] = useState<Particle[]>([]);
  const nextSpawnTimeRef = useRef(0.5);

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
    for (let i = 0; i < 16; i++) {
      const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.4;
      const speed = 40 + Math.random() * 80;
      newParticles.push({
        id: `p-${Date.now()}-${i}-${Math.random()}`,
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 === 0 ? color : '#fcd34d',
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        size: 3 + Math.random() * 3,
      });
    }
    setParticles((prev) => [...prev, ...newParticles]);
  }, []);

  // Spawn new capsule
  const spawnCapsule = useCallback(() => {
    if (activeCards.length === 0) return;
    const randomCard = activeCards[Math.floor(Math.random() * activeCards.length)];
    const resolved = resolvePromptAndAnswer(randomCard, 'smart', true);

    const isGold = Math.random() < 0.18;
    const powerUps: PowerUpType[] = ['freeze', 'zap', 'shield'];
    const powerUp = isGold ? powerUps[Math.floor(Math.random() * powerUps.length)] : undefined;

    // Base speed scales with wave: Wave 1 = 6% / s, Wave 5 = 12% / s
    const baseSpeed = 5.5 + Math.min(10, wave * 1.15);
    const speed = baseSpeed * (0.85 + Math.random() * 0.3);

    const newCap: FallingCapsule = {
      id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      card: randomCard,
      promptText: resolved.promptText,
      answerText: resolved.answerText,
      x: 12 + Math.random() * 76,
      y: 0,
      speed,
      isGold,
      powerUp,
    };

    setCapsules((prev) => [...prev, newCap]);
  }, [activeCards, wave]);

  // Target capsule for Multiple Choice Strike Buttons: the lowest capsule on screen!
  const targetCapsule = useMemo(() => {
    if (capsules.length === 0) return null;
    return [...capsules].sort((a, b) => b.y - a.y)[0];
  }, [capsules]);

  // Multiple Choice Options for the lowest capsule
  const mcOptions = useMemo(() => {
    if (!targetCapsule) return null;
    return buildMultipleChoiceOptions(
      targetCapsule.card,
      activeCards,
      'back',
      capsulesCleared + wave * 13,
    );
  }, [activeCards, capsulesCleared, targetCapsule, wave]);

  // Handle capsule destruction (from Strike tap or Type command)
  const destroyCapsule = useCallback(
    (cap: FallingCapsule, wasCorrect: boolean) => {
      spawnExplosion(cap.x, cap.y, cap.isGold ? '#fbbf24' : '#38bdf8');
      setCapsules((prev) => prev.filter((c) => c.id !== cap.id));

      if (wasCorrect) {
        if (onSyncSrs) {
          onSyncSrs(cap.card.id, 3);
        } else {
          optionalStore?.recordCardsCovered(1);
        }

        const pts = (10 + wave * 2) * comboMultiplier;
        updateScore(pts);
        setComboMultiplier((m) => Math.min(5, m + 1));

        // Apply Gold Power-Up if present
        if (cap.powerUp === 'freeze') {
          setFreezeTimer(3.5);
          setComboToast('Freeze Activated! (3.5s)');
        } else if (cap.powerUp === 'zap') {
          setComboToast('Zap! Instant Defense Clear');
          setCapsules((prev) => {
            if (prev.length === 0) return prev;
            const sorted = [...prev].sort((a, b) => b.y - a.y);
            const lowest = sorted[0];
            spawnExplosion(lowest.x, lowest.y, '#e11d48');
            return prev.filter((c) => c.id !== lowest.id);
          });
        } else if (cap.powerUp === 'shield') {
          setShields((s) => Math.min(3, s + 1));
          setComboToast('+1 Energy Shield Restored!');
        }

        setTimeout(() => setComboToast(null), 1800);

        setCapsulesCleared((n) => {
          const next = n + 1;
          if (next % 8 === 0) {
            setWave((w) => w + 1);
            setComboToast(`Wave ${Math.floor(next / 8) + 1}! Speed Up`);
          }
          return next;
        });
      } else {
        setComboMultiplier(1);
      }
    },
    [
      comboMultiplier,
      onSyncSrs,
      optionalStore,
      spawnExplosion,
      updateScore,
      wave,
    ],
  );

  // Answering via 4-Choice Strike Button
  const handleStrikeOption = (selectedIndex: number) => {
    if (!targetCapsule || !mcOptions || status !== 'playing') return;
    const isCorrect = selectedIndex === mcOptions.correctIndex;
    if (isCorrect) {
      destroyCapsule(targetCapsule, true);
    } else {
      setComboMultiplier(1);
      setComboToast('Strike Missed!');
      setTimeout(() => setComboToast(null), 1200);
    }
  };

  // Answering via Type Command Bar
  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim() || capsules.length === 0 || status !== 'playing') return;
    const query = typedInput.trim().toLowerCase();

    // Find any falling capsule whose prompt or answer starts with or matches query
    const match = capsules.find(
      (c) =>
        c.promptText.toLowerCase().startsWith(query) ||
        c.promptText.toLowerCase().includes(query) ||
        c.answerText.toLowerCase().startsWith(query),
    );

    if (match) {
      destroyCapsule(match, true);
      setTypedInput('');
    } else {
      setComboMultiplier(1);
      setTypedInput('');
    }
  };

  // Main 60fps Animation Loop
  useEffect(() => {
    if (status !== 'playing') return;

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Decrement freeze timer
      if (freezeTimer > 0) {
        setFreezeTimer((t) => Math.max(0, t - dt));
      }

      // Decrement next spawn timer
      nextSpawnTimeRef.current -= dt;
      if (nextSpawnTimeRef.current <= 0 && capsules.length < Math.min(5, 2 + wave)) {
        spawnCapsule();
        nextSpawnTimeRef.current = Math.max(1.8, 3.8 - wave * 0.35);
      }

      // Update falling positions if not frozen
      if (freezeTimer <= 0) {
        setCapsules((prev) => {
          let breachCap: FallingCapsule | null = null;
          const nextCaps: FallingCapsule[] = [];

          for (const cap of prev) {
            const nextY = cap.y + cap.speed * dt;
            if (nextY >= 92 && !breachCap) {
              // Reached defense line!
              breachCap = cap;
            } else {
              nextCaps.push({ ...cap, y: nextY });
            }
          }

          if (breachCap) {
            // Defense line breach: consume shield and show Learning Intercept Card!
            setComboMultiplier(1);
            setShields((s) => {
              const remaining = s - 1;
              if (remaining <= 0) {
                setStatus('gameover');
              } else {
                setInterceptCard({
                  card: breachCap.card,
                  promptText: breachCap.promptText,
                  answerText: breachCap.answerText,
                });
                setStatus('intercept');
              }
              return Math.max(0, remaining);
            });
          }

          return nextCaps;
        });
      }

      // Update particles
      setParticles((prev) =>
        prev
          .map((p) => ({
            ...p,
            life: p.life + dt,
            x: p.x + (p.vx * dt) / 8,
            y: p.y + (p.vy * dt) / 8,
          }))
          .filter((p) => p.life < p.maxLife),
      );

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [capsules.length, freezeTimer, spawnCapsule, status, wave]);

  const handleResumeFromIntercept = () => {
    setInterceptCard(null);
    setStatus('playing');
  };

  const handleRestart = () => {
    setScore(0);
    setNewRecord(false);
    setWave(1);
    setCapsulesCleared(0);
    setShields(3);
    setFreezeTimer(0);
    setComboMultiplier(1);
    setComboToast(null);
    setCapsules([]);
    setParticles([]);
    setInterceptCard(null);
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
      style={{ touchAction: 'none' }}
      className="relative w-full h-dvh max-h-dvh overflow-hidden touch-none select-none flex flex-col justify-between px-3 pb-3 sm:px-6 sm:pb-6"
    >
      {/* Safe-Area Top Header */}
      <header
        className="shrink-0 w-full max-w-4xl mx-auto z-30"
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
      >
        <div className="glass-panel relative !overflow-visible flex flex-col gap-2 rounded-2xl px-3 py-2 sm:px-5 sm:py-3">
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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label="Exit Falling Terms"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-amber-300 uppercase shrink-0">
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                Falling Terms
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

            <div className="flex items-center gap-2 sm:gap-3 text-xs tabular-nums shrink-0">
              <span
                data-testid="falling-shields"
                className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-bold text-cyan-300"
                title="Defense Shields Remaining"
              >
                <Shield className="h-3.5 w-3.5 text-cyan-400" />
                {shields}
              </span>
              <span className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 py-1 font-bold text-[var(--text-primary)]">
                Score: <span data-testid="falling-score">{score}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-bold text-amber-300">
                <Trophy className="h-3.5 w-3.5 text-amber-400" />
                <span data-testid="falling-high-score">{highScore}</span>
              </span>
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Restart Falling Terms"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Falling Arcade Arena */}
      <div className="relative flex-1 min-h-0 w-full max-w-4xl mx-auto my-2 flex flex-col justify-between">
        <div className="relative w-full flex-1 min-h-0 rounded-3xl border border-white/15 bg-gradient-to-b from-[#07090e] via-[#0f1422] to-[#0a0d17] overflow-hidden shadow-2xl flex flex-col">
          {/* Top Status HUD: Wave & Combo Multiplier */}
          <div className="absolute top-3 inset-x-4 flex items-center justify-between z-10 pointer-events-none text-xs">
            <span className="rounded-full bg-indigo-500/20 border border-indigo-400/30 px-3 py-0.5 font-bold text-indigo-300">
              Wave {wave} · {capsulesCleared} cleared
            </span>

            {comboToast && (
              <span className="rounded-full bg-emerald-500/25 border border-emerald-400/40 px-3 py-0.5 font-extrabold text-emerald-200 shadow-md">
                {comboToast}
              </span>
            )}

            {freezeTimer > 0 ? (
              <span className="rounded-full bg-cyan-500/25 border border-cyan-400/40 px-3 py-0.5 font-bold text-cyan-200 animate-pulse">
                Frozen ({freezeTimer.toFixed(1)}s)
              </span>
            ) : comboMultiplier > 1 ? (
              <span className="rounded-full bg-amber-500/25 border border-amber-400/40 px-3 py-0.5 font-bold text-amber-300">
                {comboMultiplier}x Combo!
              </span>
            ) : (
              <span />
            )}
          </div>

          {/* Falling Term Capsules */}
          <div className="relative flex-1 w-full overflow-hidden">
            {capsules.map((cap) => {
              const isTarget = targetCapsule?.id === cap.id;
              return (
                <div
                  key={cap.id}
                  data-testid="falling-capsule"
                  className={cx(
                    'absolute -translate-x-1/2 rounded-2xl px-3.5 py-2 text-xs font-bold shadow-xl border backdrop-blur-xl transition-all duration-75',
                    cap.isGold
                      ? 'border-amber-400/80 bg-amber-500/25 text-amber-200 shadow-amber-500/20'
                      : isTarget
                        ? 'border-cyan-400/80 bg-cyan-500/25 text-cyan-100 ring-2 ring-cyan-400/40 shadow-cyan-500/20'
                        : 'border-white/20 bg-white/10 text-white',
                  )}
                  style={{
                    left: `${cap.x}%`,
                    top: `${cap.y}%`,
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    {cap.isGold && (
                      <Sparkles className="h-3.5 w-3.5 text-amber-300 animate-spin" />
                    )}
                    <span className="max-w-[200px] sm:max-w-[280px] truncate">
                      {cap.promptText}
                    </span>
                    {cap.powerUp && (
                      <span className="text-[10px] px-1 rounded bg-black/40 text-amber-300 font-mono">
                        {cap.powerUp === 'freeze'
                          ? 'FREEZE'
                          : cap.powerUp === 'zap'
                            ? 'ZAP'
                            : '+1 SHIELD'}
                      </span>
                    )}
                  </div>
                </div>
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

          {/* Bottom Controls Stage: Strike 4-Choice Buttons or Type Bar */}
          <div className="shrink-0 p-3 sm:p-4 border-t border-white/10 bg-black/40 backdrop-blur-2xl">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                {controlMode === 'strike' ? 'Strike Tap (Lowest Capsule)' : 'Type to Destroy'}
              </span>
              <button
                type="button"
                onClick={() =>
                  setControlMode((m) => (m === 'strike' ? 'type' : 'strike'))
                }
                className="text-[11px] font-medium text-[var(--text-muted)] underline hover:text-[var(--text-primary)]"
              >
                {controlMode === 'strike' ? 'Switch to Type-In' : 'Switch to 4-Choice Strike'}
              </button>
            </div>

            {controlMode === 'strike' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {mcOptions ? (
                  mcOptions.options.map((opt, idx) => (
                    <button
                      key={`strike-opt-${idx}`}
                      type="button"
                      data-testid={`falling-strike-option-${idx}`}
                      onClick={() => handleStrikeOption(idx)}
                      className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] hover:border-cyan-400 p-2.5 text-left text-xs text-[var(--text-primary)] transition-all cursor-pointer"
                    >
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/30 text-[10px] font-bold tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-snug truncate">{opt}</span>
                    </button>
                  ))
                ) : (
                  <div className="col-span-2 text-center text-xs text-slate-400 py-3">
                    Waiting for incoming capsules...
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleTypeSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="Type term to destroy..."
                  autoFocus
                  data-testid="falling-type-input"
                  className="flex-1 rounded-xl border border-white/20 bg-black/50 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
                >
                  Fire
                </button>
              </form>
            )}
          </div>

          {/* Learning Intercept Glass Card (Shown immediately on miss/breach) */}
          {status === 'intercept' && interceptCard && (
            <div
              data-testid="falling-intercept-modal"
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
            >
              <div className="glass-panel w-full max-w-md rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-500/30 px-3 py-0.5 text-xs font-bold text-rose-300">
                    <XCircle className="h-4 w-4" />
                    Defense Breached (-1 Shield)
                  </span>
                  {ttsSupported() && (
                    <button
                      type="button"
                      onClick={() => speak(interceptCard.answerText)}
                      className="text-slate-400 hover:text-white"
                      aria-label="Speak answer"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                    Missed Term
                  </div>
                  <div className="text-sm font-bold text-white">
                    <FormattedCardText text={interceptCard.promptText} />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 font-mono">
                    Definition / Answer
                  </div>
                  <div className="text-xs sm:text-sm text-slate-200 leading-relaxed font-medium">
                    <FormattedCardText text={interceptCard.answerText} />
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="falling-resume-button"
                  onClick={handleResumeFromIntercept}
                  className="w-full rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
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
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
            >
              {newRecord && <Confetti />}
              <div className="glass-panel w-full max-w-md rounded-3xl p-6 text-center space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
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
                    <div className="text-2xl font-extrabold text-amber-300">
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
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Exit
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="falling-play-again"
                    onClick={handleRestart}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-[#0a0c10] shadow-sm hover:opacity-95"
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
