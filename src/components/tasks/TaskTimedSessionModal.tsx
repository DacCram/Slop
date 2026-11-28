import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, CheckCircle2, Coffee, Pause, Play, RotateCcw, Timer, X } from 'lucide-react';
import type { Deck } from '../../types';
import type { TodoTask } from '../../lib/tasks/types';
import { cx } from '../../lib/util';

interface TaskTimedSessionModalProps {
  task: TodoTask | null;
  linkedDeck?: Deck;
  onClose: () => void;
  onLogMinutes: (taskId: string, minutes: number) => void;
  onCompleteTask: (task: TodoTask) => void;
  onOpenDeck: (deckId: string) => void;
}

type SessionKind = 'pomodoro' | 'review';
type Phase = 'running' | 'ended';

function playCompletionChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio errors
  }
}

export function TaskTimedSessionModal({
  task,
  linkedDeck,
  onClose,
  onLogMinutes,
  onCompleteTask,
  onOpenDeck,
}: TaskTimedSessionModalProps) {
  const [kind, setKind] = useState<SessionKind>('pomodoro');
  const [durationMin, setDurationMin] = useState(25);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [isRunning, setIsRunning] = useState(true);
  const [phase, setPhase] = useState<Phase>('running');
  const [loggedThisSession, setLoggedThisSession] = useState(0);

  useEffect(() => {
    if (!task) return;
    const defaultMin = task.effort === 'quick' ? 15 : 25;
    setKind(task.linkedDeckId ? 'review' : 'pomodoro');
    setDurationMin(defaultMin);
    setRemainingSec(defaultMin * 60);
    setIsRunning(true);
    setPhase('running');
    setLoggedThisSession(0);
  }, [task]);

  useEffect(() => {
    if (!task || !isRunning || phase !== 'running') return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setIsRunning(false);
          setPhase('ended');
          setLoggedThisSession(durationMin);
          onLogMinutes(task.id, durationMin);
          playCompletionChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [task, isRunning, phase, durationMin, onLogMinutes]);

  if (!task) return null;

  const totalSec = Math.max(60, durationMin * 60);
  const progress = Math.max(0, Math.min(1, 1 - remainingSec / totalSec));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const timeDisplay = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference * (1 - progress);

  const selectPreset = (m: number) => {
    setDurationMin(m);
    setRemainingSec(m * 60);
    setPhase('running');
    setIsRunning(true);
  };

  const finishEarly = () => {
    const elapsedMin = Math.max(1, Math.round((totalSec - remainingSec) / 60));
    setIsRunning(false);
    setPhase('ended');
    setLoggedThisSession(elapsedMin);
    onLogMinutes(task.id, elapsedMin);
    playCompletionChime();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        />

        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Timed task session"
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          className="relative z-10 w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-glass glass-surface"
        >
          <div className="pointer-events-none absolute inset-x-6 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent" />

          {/* Top Bar */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                {kind === 'pomodoro' ? 'Pomodoro Focus' : 'Timed Review Session'}
              </span>
              <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)] mt-0.5">
                {task.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close timer"
              className="icon-btn !h-9 !w-9"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {phase === 'running' ? (
            <div className="mt-5 flex flex-col items-center space-y-5">
              {/* Kind Switcher */}
              <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setKind('pomodoro')}
                  className={cx(
                    'rounded-full px-3 py-1 font-medium transition cursor-pointer',
                    kind === 'pomodoro'
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]',
                  )}
                >
                  Pomodoro
                </button>
                <button
                  type="button"
                  onClick={() => setKind('review')}
                  className={cx(
                    'rounded-full px-3 py-1 font-medium transition cursor-pointer',
                    kind === 'review'
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]',
                  )}
                >
                  Review
                </button>
              </div>

              {/* Circular Timer Ring */}
              <div className="relative flex h-40 w-40 items-center justify-center">
                <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke="var(--border-subtle)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke="#D97757"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span
                    data-testid="timed-session-clock"
                    className="font-mono text-3xl font-bold tabular-nums text-[var(--text-primary)]"
                  >
                    {timeDisplay}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                    {isRunning ? 'Focusing' : 'Paused'}
                  </span>
                </div>
              </div>

              {/* Duration Presets */}
              <div className="flex items-center gap-1.5">
                {[15, 25, 45, 50].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => selectPreset(m)}
                    className={cx(
                      'rounded-full border px-2.5 py-1 text-xs font-mono transition cursor-pointer',
                      durationMin === m
                        ? 'border-[#D97757] bg-[#D97757]/12 text-[#b85334] dark:text-[#f09b7d] font-bold'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]',
                    )}
                  >
                    {m}m
                  </button>
                ))}
              </div>

              {/* Controls */}
              <div className="flex items-center gap-2.5 w-full justify-center">
                <button
                  type="button"
                  onClick={() => setIsRunning((r) => !r)}
                  className="btn-primary !min-h-[40px] px-5"
                >
                  {isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {isRunning ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemainingSec(durationMin * 60);
                    setIsRunning(false);
                  }}
                  title="Reset timer"
                  className="btn-secondary !min-h-[40px] px-3"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={finishEarly}
                  className="btn-secondary !min-h-[40px] px-3.5 text-xs"
                >
                  End Session
                </button>
              </div>

              {linkedDeck && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDeck(linkedDeck.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D97757] hover:underline cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Open linked deck: {linkedDeck.name}
                </button>
              )}
            </div>
          ) : (
            /* Clean End State */
            <div data-testid="timed-session-ended" className="mt-6 text-center space-y-5">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                <Timer className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                  Session Complete
                </h3>
                <p className="text-xs text-[var(--text-secondary)] font-mono">
                  Logged +{loggedThisSession}m of {kind === 'pomodoro' ? 'focus' : 'review'} on this task.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {!task.done && (
                  <button
                    type="button"
                    onClick={() => {
                      onCompleteTask(task);
                      onClose();
                    }}
                    className="btn-primary w-full justify-center"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Mark Task Complete
                  </button>
                )}

                {linkedDeck && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDeck(linkedDeck.id);
                    }}
                    className="btn-secondary w-full justify-center"
                  >
                    <BookOpen className="h-4 w-4 text-[#D97757]" />
                    Review {linkedDeck.name}
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => selectPreset(5)}
                    className="btn-secondary justify-center text-xs"
                  >
                    <Coffee className="h-3.5 w-3.5" />
                    5m Break
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-ghost justify-center text-xs"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
