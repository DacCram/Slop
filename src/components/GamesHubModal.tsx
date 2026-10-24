import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gamepad2,
  Grid2X2,
  Zap,
  X,
  Layers,
  ArrowRight,
  Sparkles,
  Rocket,
  Flame,
  Clock,
  Target,
  Keyboard,
} from 'lucide-react';
import type { Deck, Folder } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  isGameBreakTimerEnabled,
  setGameBreakTimerEnabled,
} from '../lib/games/gameBreakTimer';
import { cx } from '../lib/util';

export type GameSource =
  | { type: 'all' }
  | { type: 'folder'; folderId: string }
  | { type: 'deck'; deckId: string };

export interface GamesHubModalProps {
  open: boolean;
  onClose: () => void;
  folders: Folder[];
  decks: Deck[];
  initialFolderId?: string | null;
  initialDeckId?: string | null;
  onLaunchGame: (game: 'blocks' | 'match' | 'roadster' | 'falling' | 'typerush' | 'oddoneout', source: GameSource) => void;
}

export function GamesHubModal({
  open,
  onClose,
  folders,
  decks,
  initialFolderId,
  initialDeckId,
  onLaunchGame,
}: GamesHubModalProps) {
  useBodyScrollLock(open);

  // Source selection key: 'all' | 'folder:<id>' | 'deck:<id>'
  const [sourceKey, setSourceKey] = useState<string>('all');
  const [breakTimerEnabled, setBreakTimerEnabledState] = useState<boolean>(() =>
    isGameBreakTimerEnabled(),
  );

  useEffect(() => {
    if (!open) return;
    setBreakTimerEnabledState(isGameBreakTimerEnabled());
    if (initialDeckId) {
      setSourceKey(`deck:${initialDeckId}`);
    } else if (initialFolderId) {
      setSourceKey(`folder:${initialFolderId}`);
    } else {
      setSourceKey('all');
    }
  }, [open, initialDeckId, initialFolderId]);

  // Escape key handler
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const parsedSource = useMemo((): GameSource => {
    if (sourceKey.startsWith('folder:')) {
      return { type: 'folder', folderId: sourceKey.slice(7) };
    }
    if (sourceKey.startsWith('deck:')) {
      return { type: 'deck', deckId: sourceKey.slice(5) };
    }
    return { type: 'all' };
  }, [sourceKey]);

  // Calculate cards in current active source
  const cardCount = useMemo(() => {
    if (parsedSource.type === 'deck') {
      const d = decks.find((deck) => deck.id === parsedSource.deckId);
      return d?.cards.length ?? 0;
    }
    if (parsedSource.type === 'folder') {
      const folderDecks = decks.filter((deck) => deck.folderId === parsedSource.folderId);
      return folderDecks.reduce((sum, deck) => sum + deck.cards.length, 0);
    }
    return decks.reduce((sum, deck) => sum + deck.cards.length, 0);
  }, [parsedSource, decks]);

  const selectedSourceName = useMemo(() => {
    if (parsedSource.type === 'deck') {
      const d = decks.find((deck) => deck.id === parsedSource.deckId);
      return d?.name ?? 'deck';
    }
    if (parsedSource.type === 'folder') {
      const f = folders.find((folder) => folder.id === parsedSource.folderId);
      return f?.name ?? 'course';
    }
    return 'library';
  }, [parsedSource, decks, folders]);

  if (!open) return null;

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="games-hub-title"
      >
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/60 backdrop-blur-md"
          onClick={onClose}
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full max-w-2xl max-h-[92dvh] overflow-hidden rounded-3xl border border-white/15 bg-[var(--surface-card,#161b26)]/95 shadow-2xl backdrop-blur-2xl flex flex-col z-10"
        >
          {/* Specular Top Edge Light Catch */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-white/[0.08]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500/20 to-indigo-500/20 border border-fuchsia-500/30 text-fuchsia-400 shadow-inner">
                <Gamepad2 className="h-5 w-5" />
              </div>
              <div>
                <h2 id="games-hub-title" className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Games Hub
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Select a card pool and test your active recall
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.08] transition cursor-pointer"
              aria-label="Close Games Hub"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {/* Step A: Choose Source Folder or Set */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="games-hub-source-select"
                  className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono flex items-center gap-1.5"
                >
                  <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Step 1: Choose Deck or Course</span>
                </label>
                <span className="text-xs font-mono text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)] font-bold tabular-nums">{cardCount}</strong> cards available
                </span>
              </div>

              <div className="relative">
                <select
                  id="games-hub-source-select"
                  value={sourceKey}
                  onChange={(e) => setSourceKey(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-white/[0.12] bg-black/40 text-[var(--text-primary)] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition cursor-pointer appearance-none"
                  style={{
                    backgroundImage: `url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.6)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3e%3cpolyline points='6 9 12 15 18 9'%3e%3c/polyline%3e%3c/svg%3e")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'right 0.85rem center',
                    backgroundSize: '1.1em',
                  }}
                >
                  {/* All Courses Option */}
                  <option value="all" className="bg-[#181d29] text-white">
                    📚 All Courses ({decks.reduce((s, d) => s + d.cards.length, 0)} cards)
                  </option>

                  {/* Course Folders */}
                  {folders.length > 0 && (
                    <optgroup label="Course Folders" className="bg-[#181d29] text-slate-300 font-bold">
                      {folders.map((f) => {
                        const count = decks
                          .filter((d) => d.folderId === f.id)
                          .reduce((sum, d) => sum + d.cards.length, 0);
                        return (
                          <option key={f.id} value={`folder:${f.id}`} className="bg-[#181d29] text-white font-normal">
                            📁 {f.name} ({count} cards)
                          </option>
                        );
                      })}
                    </optgroup>
                  )}

                  {/* Individual Sets Grouped by Folder */}
                  <optgroup label="Individual Sets" className="bg-[#181d29] text-slate-300 font-bold">
                    {decks.map((deck) => {
                      const parentFolder = folders.find((f) => f.id === deck.folderId);
                      const prefix = parentFolder ? `${parentFolder.name} → ` : '';
                      return (
                        <option key={deck.id} value={`deck:${deck.id}`} className="bg-[#181d29] text-white font-normal">
                          📄 {prefix}{deck.name} ({deck.cards.length} cards)
                        </option>
                      );
                    })}
                  </optgroup>
                </select>
              </div>

              {/* Optional 3-Minute Game Break Timer Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.1] bg-black/30 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-300">
                    <Clock className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      3-Minute Game Break Timer
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      Time-box arcade sessions so games stay a focused study break
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  data-testid="games-hub-break-timer-toggle"
                  aria-checked={breakTimerEnabled}
                  aria-label="Toggle 3-Minute Game Break Timer"
                  onClick={() => {
                    const next = !breakTimerEnabled;
                    setBreakTimerEnabledState(next);
                    setGameBreakTimerEnabled(next);
                  }}
                  className={cx(
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    breakTimerEnabled ? 'bg-teal-500' : 'bg-slate-600/70',
                  )}
                >
                  <span
                    className={cx(
                      'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                      breakTimerEnabled ? 'translate-x-5' : 'translate-x-0',
                    )}
                  />
                </button>
              </div>
            </div>

            {/* Step B: Choose Game Mode (2 Luminous Bento Cards) */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />
                <span>Step 2: Choose Game Mode</span>
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                {/* 1. Blocks Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onClose();
                    onLaunchGame('blocks', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('blocks', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-fuchsia-500/25 bg-gradient-to-b from-fuchsia-500/10 via-purple-500/5 to-black/30 hover:border-fuchsia-500/50 hover:bg-fuchsia-500/15 hover:shadow-xl hover:shadow-fuchsia-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white shadow-md shadow-fuchsia-500/20 group-hover:scale-105 transition-transform">
                        <Grid2X2 className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25">
                        Puzzle &amp; Recall
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-fuchsia-300 transition-colors">
                      Blocks
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      8x8 polyomino puzzle grid. Place 3 block shapes, clear lines and combos, and answer flashcards to unlock the next pieces.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-fuchsia-400 group-hover:underline flex items-center gap-1">
                      Play Blocks
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-fuchsia-500/20 text-fuchsia-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 2. Roadster Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onClose();
                    onLaunchGame('roadster', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('roadster', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-rose-500/25 bg-gradient-to-b from-rose-500/10 via-pink-500/5 to-black/30 hover:border-rose-500/50 hover:bg-rose-500/15 hover:shadow-xl hover:shadow-rose-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md shadow-rose-500/20 group-hover:scale-105 transition-transform">
                        <Rocket className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/25">
                        Arcade Crossy
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-rose-300 transition-colors">
                      Roadster
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      Hovering SpaceX Tesla Roadster across cyber-highways, hyperloop rail streaks, and plasma canals. Snappy hops with card revives.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-rose-400 group-hover:underline flex items-center gap-1">
                      Play Roadster
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 3. Falling Terms Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onClose();
                    onLaunchGame('falling', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('falling', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-cyan-500/25 bg-gradient-to-b from-cyan-500/10 via-blue-500/5 to-black/30 hover:border-cyan-500/50 hover:bg-cyan-500/15 hover:shadow-xl hover:shadow-cyan-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-md shadow-cyan-500/20 group-hover:scale-105 transition-transform">
                        <Flame className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                        Defense &amp; Strike
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-cyan-300 transition-colors">
                      Falling Terms
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      Defend the base from falling term capsules. Tap 4-choice strikes or type to destroy, with freeze/zap power-ups and learning intercept cards.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-cyan-400 group-hover:underline flex items-center gap-1">
                      Play Falling
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 4. Match Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onClose();
                    onLaunchGame('match', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('match', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-amber-500/25 bg-gradient-to-b from-amber-500/10 via-emerald-500/5 to-black/30 hover:border-amber-500/50 hover:bg-amber-500/15 hover:shadow-xl hover:shadow-amber-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-emerald-600 text-white shadow-md shadow-amber-500/20 group-hover:scale-105 transition-transform">
                        <Zap className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
                        Speed &amp; Scatter
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-amber-300 transition-colors">
                      Match
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      High-speed scatter grid. Race the clock to pair ${selectedSourceName} terms and definitions as fast as possible.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-400 group-hover:underline flex items-center gap-1">
                      Play Match
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>
                {/* 5. Type Rush Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="game-card-typerush"
                  onClick={() => {
                    onClose();
                    onLaunchGame('typerush', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('typerush', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-rose-500/25 bg-gradient-to-b from-rose-500/10 via-pink-500/5 to-black/30 hover:border-rose-500/50 hover:bg-rose-500/15 hover:shadow-xl hover:shadow-rose-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md shadow-rose-500/20 group-hover:scale-105 transition-transform">
                        <Keyboard className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/25">
                        Typed Recall
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-rose-300 transition-colors">
                      Type Rush
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      Falling definitions. Type the matching term against the clock, graded by the fuzzy grader.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-rose-400 group-hover:underline flex items-center gap-1">
                      Play Type Rush
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 6. Odd One Out Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="game-card-oddoneout"
                  onClick={() => {
                    onClose();
                    onLaunchGame('oddoneout', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('oddoneout', parsedSource);
                    }
                  }}
                  className="group relative flex flex-col justify-between p-5 rounded-2xl border border-indigo-500/25 bg-gradient-to-b from-indigo-500/10 via-purple-500/5 to-black/30 hover:border-indigo-500/50 hover:bg-indigo-500/15 hover:shadow-xl hover:shadow-indigo-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/20 group-hover:scale-105 transition-transform">
                        <Target className="h-5 w-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                        Discrimination
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-indigo-300 transition-colors">
                      Odd One Out
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      Four concepts appear; one doesn't belong. Practice the discrimination skill tested on MCQ exams.
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-400 group-hover:underline flex items-center gap-1">
                      Play Odd One Out
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
