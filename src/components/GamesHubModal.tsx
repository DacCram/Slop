import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gamepad2,
  Grid2X2,
  X,
  Layers,
  ArrowRight,
  Sparkles,
  Rocket,
  Clock,
  Target,
  Keyboard,
  Wind,
  Waves,
  Monitor,
  ChevronDown,
  Check,
  Trophy,
} from 'lucide-react';
import { isTouchSizedViewport } from '../modes/SurfMode';
import type { Deck, Folder } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  isGameBreakTimerEnabled,
  setGameBreakTimerEnabled,
} from '../lib/games/gameBreakTimer';
import {
  BOUNCE_MATCH_OPTION_COUNTS,
  loadBounceMatchOptionCount,
  saveBounceMatchOptionCount,
  type BounceMatchOptionCount,
} from '../lib/games/bounceMatch';
import {
  loadAllGamePersonalBests,
  getDailyMiniQuest,
} from '../lib/games/gamesHubMeta';
import { readSetting, writeSetting } from '../lib/repo';
import { cx } from '../lib/util';
import { AnimatedMenuIcon, AnimatedFolderIcon } from './AnimatedMenuIcon';

export const GAMES_HUB_SOURCE_KEY = 'recall.gamesHub.sourceKey';

const inMemoryHubSource = { current: 'all' };

export function saveGamesHubSourceKey(key: string): void {
  inMemoryHubSource.current = key;
  writeSetting(GAMES_HUB_SOURCE_KEY, key);
}

export function loadGamesHubSourceKey(folders: Folder[], decks: Deck[]): string {
  let raw: string | null = readSetting(GAMES_HUB_SOURCE_KEY);
  if (!raw) raw = inMemoryHubSource.current;
  if (!raw || raw === 'all') return 'all';
  if (decks.length > 0 && raw.startsWith('deck:')) {
    const deckId = raw.slice(5);
    if (decks.some((d) => d.id === deckId)) return raw;
    return 'all';
  }
  if (folders.length > 0 && raw.startsWith('folder:')) {
    const folderId = raw.slice(7);
    if (folders.some((f) => f.id === folderId)) return raw;
    return 'all';
  }
  return raw;
}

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
  onLaunchGame: (game: 'blocks' | 'match' | 'roadster' | 'falling' | 'typerush' | 'bouncematch' | 'silversurfer' | 'surf', source: GameSource) => void;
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
  const [sourceKey, setSourceKeyState] = useState<string>(() =>
    loadGamesHubSourceKey(folders, decks),
  );
  const [breakTimerEnabled, setBreakTimerEnabledState] = useState<boolean>(() =>
    isGameBreakTimerEnabled(),
  );
  const [bounceOptionCount, setBounceOptionCountState] = useState<BounceMatchOptionCount>(() =>
    loadBounceMatchOptionCount(),
  );

  const handleSelectBounceOptionCount = (count: BounceMatchOptionCount) => {
    setBounceOptionCountState(count);
    saveBounceMatchOptionCount(count);
  };

  const [isSourceDropdownOpen, setIsSourceDropdownOpen] = useState(false);
  const sourceDropdownRef = useRef<HTMLDivElement>(null);
  const [isTouchSized, setIsTouchSized] = useState<boolean>(() => isTouchSizedViewport());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsTouchSized(isTouchSizedViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!isSourceDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (sourceDropdownRef.current && !sourceDropdownRef.current.contains(e.target as Node)) {
        setIsSourceDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('pointerdown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('pointerdown', handleClickOutside);
    };
  }, [isSourceDropdownOpen]);

  const setSourceKey = useCallback((nextKey: string) => {
    setSourceKeyState(nextKey);
    saveGamesHubSourceKey(nextKey);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    setBreakTimerEnabledState(isGameBreakTimerEnabled());
    if (initialDeckId) {
      setSourceKey(`deck:${initialDeckId}`);
    } else if (initialFolderId) {
      setSourceKey(`folder:${initialFolderId}`);
    } else {
      setSourceKeyState(loadGamesHubSourceKey(folders, decks));
    }
  }, [open, initialDeckId, initialFolderId, folders, decks, setSourceKey]);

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

  const currentSourceLabel = useMemo(() => {
    if (sourceKey === 'all') {
      const total = decks.reduce((s, d) => s + d.cards.length, 0);
      return `📚 All Courses (${total} cards)`;
    }
    if (sourceKey.startsWith('folder:')) {
      const fid = sourceKey.slice(7);
      const f = folders.find((folder) => folder.id === fid);
      const count = decks.filter((d) => d.folderId === fid).reduce((s, d) => s + d.cards.length, 0);
      return f ? `📁 ${f.name} (${count} cards)` : `Course Folder (${count} cards)`;
    }
    if (sourceKey.startsWith('deck:')) {
      const did = sourceKey.slice(5);
      const d = decks.find((deck) => deck.id === did);
      if (d) {
        const parent = folders.find((f) => f.id === d.folderId);
        const prefix = parent ? `${parent.name} → ` : '';
        return `📄 ${prefix}${d.name} (${d.cards.length} cards)`;
      }
    }
    return '📚 All Courses';
  }, [sourceKey, decks, folders]);

  const personalBests = useMemo(() => {
    void open;
    return loadAllGamePersonalBests(decks, sourceKey);
  }, [decks, sourceKey, open]);

  const dailyQuest = useMemo(() => {
    void open;
    return getDailyMiniQuest(decks, sourceKey);
  }, [decks, sourceKey, open]);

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
          className="relative w-full max-w-2xl max-h-[85dvh] overflow-hidden rounded-3xl border border-[var(--border-subtle)] dark:border-white/15 bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl backdrop-blur-2xl flex flex-col z-10"
        >
          {/* Specular Top Edge Light Catch */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />

          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full sm:rounded-2xl bg-gradient-to-br from-fuchsia-500/20 to-indigo-500/20 border border-fuchsia-500/30 text-fuchsia-400 shadow-inner">
                <Gamepad2 className="h-5 w-5" />
              </div>
              <div>
                <h2 id="games-hub-title" className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Games Hub
                </h2>
                <p className="hidden sm:block text-xs text-[var(--text-secondary)]">
                  Select a card pool and test your active recall
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="menu-item-interactive flex h-11 w-11 sm:h-9 sm:w-9 min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
              aria-label="Close Games Hub"
            >
              <AnimatedMenuIcon icon={X} type="default" className="h-4 w-4" />
            </button>
          </div>

          {/* Modal Body */}
          <div
            style={{ WebkitOverflowScrolling: 'touch' }}
            className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-contain p-3.5 sm:p-6 space-y-3.5 sm:space-y-5"
          >
            {/* Step A: Choose Source Folder or Set */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="games-hub-source-select"
                  className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono flex items-center gap-1.5"
                >
                  <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Step 1: Choose Deck or Course</span>
                </label>
                <span className="text-xs font-mono text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)] font-bold tabular-nums">{cardCount}</strong> cards available
                </span>
              </div>

              <div className="relative" ref={sourceDropdownRef}>
                {/* Custom Accessible Dropdown Trigger (Flawless Mouse & Touch Selection) */}
                <button
                  type="button"
                  data-testid="games-hub-source-dropdown"
                  onClick={() => setIsSourceDropdownOpen((prev) => !prev)}
                  className="menu-item-interactive flex w-full min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 items-center justify-between gap-2 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-sm font-medium hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition cursor-pointer text-left shadow-sm"
                  aria-haspopup="listbox"
                  aria-expanded={isSourceDropdownOpen}
                >
                  <span className="truncate">{currentSourceLabel}</span>
                  <AnimatedMenuIcon
                    icon={ChevronDown}
                    type="chevron"
                    className={cx(
                      'h-4 w-4 text-[var(--text-secondary)] shrink-0 transition-transform duration-150',
                      isSourceDropdownOpen && 'rotate-180',
                    )}
                  />
                </button>

                {/* Custom Dropdown Menu for Guaranteed Mouse Selection */}
                {isSourceDropdownOpen && (
                  <div
                    role="listbox"
                    aria-label="Deck or Course Source"
                    className="absolute top-full left-0 right-0 mt-1.5 z-50 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] dark:bg-[#181d27] backdrop-blur-2xl p-1.5 shadow-2xl space-y-1 text-xs max-h-64 overflow-y-auto scrollbar-thin divide-y divide-[var(--border-subtle)]/50"
                  >
                    {/* All Courses Option */}
                    <div className="p-0.5">
                      <button
                        type="button"
                        role="option"
                        aria-selected={sourceKey === 'all'}
                        data-testid="games-hub-source-option-all"
                        onClick={() => {
                          setSourceKey('all');
                          setIsSourceDropdownOpen(false);
                        }}
                        className={cx(
                          'menu-item-interactive flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-2 min-h-[44px] sm:min-h-0 text-left transition-colors cursor-pointer group',
                          sourceKey === 'all'
                            ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                            : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span className="truncate">📚 All Courses ({decks.reduce((s, d) => s + d.cards.length, 0)} cards)</span>
                        {sourceKey === 'all' && <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />}
                      </button>
                    </div>

                    {/* Course Folders */}
                    {folders.length > 0 && (
                      <div className="p-0.5 pt-1 space-y-0.5">
                        <div className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Course Folders
                        </div>
                        {folders.map((f) => {
                          const count = decks
                              .filter((d) => d.folderId === f.id)
                            .reduce((sum, d) => sum + d.cards.length, 0);
                          const val = `folder:${f.id}`;
                          const isSelected = sourceKey === val;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              data-testid={`games-hub-source-option-${val}`}
                              onClick={() => {
                                setSourceKey(val);
                                setIsSourceDropdownOpen(false);
                              }}
                              className={cx(
                                'menu-item-interactive flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-2 min-h-[44px] sm:min-h-0 text-left transition-colors cursor-pointer group',
                                isSelected
                                  ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                                  : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                              )}
                            >
                              <span className="truncate flex items-center gap-1.5">
                                <AnimatedFolderIcon className="h-3.5 w-3.5 shrink-0" />
                                <span>{f.name} ({count} cards)</span>
                              </span>
                              {isSelected && <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Individual Sets */}
                    {decks.length > 0 && (
                      <div className="p-0.5 pt-1 space-y-0.5">
                        <div className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          Individual Sets
                        </div>
                        {decks.map((deck) => {
                          const parentFolder = folders.find((f) => f.id === deck.folderId);
                          const prefix = parentFolder ? `${parentFolder.name} → ` : '';
                          const val = `deck:${deck.id}`;
                          const isSelected = sourceKey === val;
                          return (
                            <button
                              key={deck.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              data-testid={`games-hub-source-option-${val}`}
                              onClick={() => {
                                setSourceKey(val);
                                setIsSourceDropdownOpen(false);
                              }}
                              className={cx(
                                'menu-item-interactive flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-2 min-h-[44px] sm:min-h-0 text-left transition-colors cursor-pointer group',
                                isSelected
                                  ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                                  : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                              )}
                            >
                              <span className="truncate">📄 {prefix}{deck.name} ({deck.cards.length} cards)</span>
                              {isSelected && <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Synchronized Select for Keyboard/Automation/Test Compatibility */}
                <select
                  id="games-hub-source-select"
                  data-testid="games-hub-source-select"
                  value={sourceKey}
                  onChange={(e) => {
                    setSourceKey(e.target.value);
                  }}
                  className="sr-only"
                  aria-label="Step 1: Choose Deck or Course"
                  tabIndex={-1}
                >
                  {/* All Courses Option */}
                  <option value="all">
                    📚 All Courses ({decks.reduce((s, d) => s + d.cards.length, 0)} cards)
                  </option>

                  {/* Course Folders */}
                  {folders.length > 0 && (
                    <optgroup label="Course Folders">
                      {folders.map((f) => {
                        const count = decks
                          .filter((d) => d.folderId === f.id)
                          .reduce((sum, d) => sum + d.cards.length, 0);
                        return (
                          <option key={f.id} value={`folder:${f.id}`}>
                            📁 {f.name} ({count} cards)
                          </option>
                        );
                      })}
                    </optgroup>
                  )}

                  {/* Individual Sets Grouped by Folder */}
                  <optgroup label="Individual Sets">
                    {decks.map((deck) => {
                      const parentFolder = folders.find((f) => f.id === deck.folderId);
                      const prefix = parentFolder ? `${parentFolder.name} → ` : '';
                      return (
                        <option key={deck.id} value={`deck:${deck.id}`}>
                          📄 {prefix}{deck.name} ({deck.cards.length} cards)
                        </option>
                      );
                    })}
                  </optgroup>
                </select>
              </div>

              {/* Optional 3-Minute Game Break Timer Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full sm:rounded-xl border border-teal-500/30 bg-teal-500/15 text-teal-600 dark:text-teal-300">
                    <AnimatedMenuIcon icon={Clock} type="clock" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      3-Minute Game Break Timer
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1 sm:line-clamp-none">
                      Timer automatically pauses the game after 3 minutes so you can return to focused study.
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
                  className="menu-item-interactive relative inline-flex h-11 w-11 sm:h-6 sm:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span
                    className={cx(
                      'inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out',
                      breakTimerEnabled ? 'bg-teal-500' : 'bg-slate-400 dark:bg-slate-600/70',
                    )}
                  >
                    <span
                      className={cx(
                        'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                        breakTimerEnabled ? 'translate-x-5' : 'translate-x-0',
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>

            {/* Daily Arcade Mini-Quest Banner */}
            <div
              data-testid="games-hub-daily-quest"
              className="rounded-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/80 p-3.5 sm:p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--accent)]">
                      <Trophy className="h-3 w-3" />
                      <span>Daily Mini-Quest</span>
                    </span>
                    {dailyQuest.completed && (
                      <span
                        data-testid="games-hub-daily-quest-completed"
                        className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        Completed ✓
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)]">
                    {dailyQuest.title}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {dailyQuest.description}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="games-hub-daily-quest-launch"
                  onClick={() => {
                    onClose();
                    onLaunchGame(dailyQuest.gameId, parsedSource);
                  }}
                  className="menu-item-interactive inline-flex items-center gap-1.5 rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--accent)] text-[var(--accent-foreground)] px-3.5 py-2 text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity duration-150 cursor-pointer shrink-0"
                >
                  <span>Play Quest</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-secondary)]">
                  <span>
                    {dailyQuest.currentLabel} / {dailyQuest.targetLabel}
                  </span>
                  <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {Math.round(dailyQuest.progressRatio * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)]/60">
                  <div
                    className={cx(
                      'h-full rounded-full transition-all duration-200',
                      dailyQuest.completed ? 'bg-emerald-500' : 'bg-[var(--accent)]',
                    )}
                    style={{ width: `${Math.round(dailyQuest.progressRatio * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Step B: Choose Game Mode (Unified Calm Accent Cards) */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] font-mono flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Step 2: Choose Game Mode</span>
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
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
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-fuchsia-500/25 bg-gradient-to-b from-fuchsia-500/10 via-purple-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-fuchsia-500/50 hover:bg-fuchsia-500/15 hover:shadow-xl hover:shadow-fuchsia-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white shadow-md shadow-fuchsia-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon icon={Grid2X2} type="gamepad" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-blocks"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.blocks.formatted
                            ? `BEST ${personalBests.blocks.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-300 transition-colors">
                      Blocks
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Place polyomino shapes on an 8x8 grid, clear lines, and answer flashcards to unlock new pieces.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-fuchsia-600 dark:text-fuchsia-400 group-hover:underline flex items-center gap-1">
                      Play Blocks
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-fuchsia-500/20 text-fuchsia-700 dark:text-fuchsia-300 group-hover:translate-x-0.5 transition-transform">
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
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-rose-500/25 bg-gradient-to-b from-rose-500/10 via-pink-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-rose-500/50 hover:bg-rose-500/15 hover:shadow-xl hover:shadow-rose-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md shadow-rose-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon icon={Rocket} type="rocket" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-roadster"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.roadster.formatted
                            ? `BEST ${personalBests.roadster.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-rose-600 dark:group-hover:text-rose-300 transition-colors">
                      Roadster
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Hover a Tesla Roadster across cyber-highways and rail streaks with flashcard revives.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 group-hover:underline flex items-center gap-1">
                      Play Roadster
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-rose-500/20 text-rose-700 dark:text-rose-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 3. Falling Bento Card */}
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
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-cyan-500/25 bg-gradient-to-b from-cyan-500/10 via-blue-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-cyan-500/50 hover:bg-cyan-500/15 hover:shadow-xl hover:shadow-cyan-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-md shadow-cyan-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon type="falling" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-falling"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.falling.formatted
                            ? `BEST ${personalBests.falling.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-cyan-600 dark:group-hover:text-cyan-300 transition-colors">
                      Falling Terms
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Defend the base from falling vocabulary capsules using multiple choice and typed recall.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 group-hover:underline flex items-center gap-1">
                      Play Falling Terms
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 group-hover:translate-x-0.5 transition-transform">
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
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-amber-500/25 bg-gradient-to-b from-amber-500/10 via-emerald-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-amber-500/50 hover:bg-amber-500/15 hover:shadow-xl hover:shadow-amber-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-amber-500 to-emerald-600 text-white shadow-md shadow-amber-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon type="match" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-match"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.match.formatted
                            ? `BEST ${personalBests.match.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-amber-600 dark:group-hover:text-amber-300 transition-colors">
                      Match
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Race against the clock on a high-speed scatter grid to pair terms with their definitions.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 group-hover:underline flex items-center gap-1">
                      Play Match
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300 group-hover:translate-x-0.5 transition-transform">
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
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-emerald-500/25 bg-gradient-to-b from-emerald-500/10 via-teal-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-emerald-500/50 hover:bg-emerald-500/15 hover:shadow-xl hover:shadow-emerald-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon icon={Keyboard} type="keyboard" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-typerush"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.typerush.formatted
                            ? `BEST ${personalBests.typerush.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors">
                      Type Rush
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Rapid-fire recall: type matching terms against the clock as definitions descend.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 group-hover:underline flex items-center gap-1">
                      Play Type Rush
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 6. Bounce Match Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="game-card-bouncematch"
                  onClick={() => {
                    onClose();
                    onLaunchGame('bouncematch', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('bouncematch', parsedSource);
                    }
                  }}
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-indigo-500/25 bg-gradient-to-b from-indigo-500/10 via-purple-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-indigo-500/50 hover:bg-indigo-500/15 hover:shadow-xl hover:shadow-indigo-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2.5 sm:mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon icon={Target} type="target" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-bouncematch"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.bouncematch.formatted
                            ? `BEST ${personalBests.bouncematch.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                      Bounce Match
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Match the pinned key term by tapping the right definition as {bounceOptionCount} options drift and bounce.
                    </p>

                    <div
                      className="mt-3 inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <span className="pl-2 pr-1 text-[10px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                        Options
                      </span>
                      {BOUNCE_MATCH_OPTION_COUNTS.map((count) => {
                        const active = bounceOptionCount === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            data-testid={`game-card-bouncematch-opt-${count}`}
                            aria-pressed={active}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectBounceOptionCount(count);
                            }}
                            className={cx(
                              'inline-flex h-8 w-8 items-center justify-center rounded-full border-0 font-mono text-[11px] font-semibold tabular-nums transition-colors duration-150 cursor-pointer',
                              active
                                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                                : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]',
                            )}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 group-hover:underline flex items-center gap-1">
                      Play Bounce Match
                    </span>
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 7. Silver Surfer Bento Card */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="game-card-silversurfer"
                  onClick={() => {
                    onClose();
                    onLaunchGame('silversurfer', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('silversurfer', parsedSource);
                    }
                  }}
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-slate-400/30 dark:border-slate-300/25 bg-gradient-to-b from-slate-500/12 via-cyan-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-cyan-400/55 hover:bg-slate-500/18 hover:shadow-xl hover:shadow-cyan-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-slate-400 via-slate-600 to-cyan-600 text-white shadow-md shadow-cyan-500/20 group-hover:scale-105 transition-transform">
                        <AnimatedMenuIcon icon={Wind} type="wind" className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="game-best-silversurfer"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Trophy className="h-3 w-3 text-amber-500 shrink-0" />
                        <span>
                          {personalBests.silversurfer.formatted
                            ? `BEST ${personalBests.silversurfer.formatted}`
                            : 'No record'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-cyan-700 dark:group-hover:text-cyan-300 transition-colors">
                      Silver Surfer
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Fly a chrome thruster craft down a sunset freeway, thread traffic with 360° barrel rolls, and revive via flashcards.
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-400 group-hover:underline flex items-center gap-1">
                      Play Silver Surfer
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* 8. Surf Bento Card (surfd.net embed, desktop + keyboard) */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="game-card-surf"
                  onClick={() => {
                    onClose();
                    onLaunchGame('surf', parsedSource);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClose();
                      onLaunchGame('surf', parsedSource);
                    }
                  }}
                  className="menu-item-interactive group relative flex flex-col justify-between p-4 sm:p-5 rounded-3xl sm:rounded-2xl border border-teal-500/25 bg-gradient-to-b from-teal-500/10 via-sky-500/5 to-[var(--surface-subtle)]/40 dark:to-black/30 hover:border-teal-500/50 hover:bg-teal-500/15 hover:shadow-xl hover:shadow-teal-500/10 transition-all duration-200 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full sm:rounded-xl bg-gradient-to-br from-teal-500 to-sky-600 text-white shadow-md shadow-teal-500/20 group-hover:scale-105 transition-transform">
                        <Waves className="h-5 w-5" />
                      </div>
                      <span
                        data-testid="surf-desktop-badge"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 px-2.5 py-1 text-[11px] font-mono font-semibold text-[var(--text-secondary)]"
                      >
                        <Monitor className="h-3 w-3 shrink-0" />
                        <span>Desktop only</span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors">
                      Surf
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2 sm:line-clamp-none">
                      Counter-Strike: Source style surf ramps via surfd.net. Needs keyboard and mouse (works on iPad with keyboard).
                    </p>
                    <p
                      data-testid="surf-tile-desktop-note"
                      className={cx(
                        'mt-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]',
                        !isTouchSized && 'md:hidden',
                      )}
                    >
                      <Monitor className="h-3 w-3 shrink-0" />
                      <span>Desktop only · Keyboard &amp; mouse required</span>
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 sm:mt-5 sm:pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 group-hover:underline flex items-center gap-1">
                      {isTouchSized ? 'Desktop only' : 'Play Surf'}
                    </span>
                    <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full sm:rounded-lg bg-teal-500/20 text-teal-800 dark:text-teal-300 group-hover:translate-x-0.5 transition-transform">
                      {isTouchSized ? (
                        <Monitor className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowRight className="h-3.5 w-3.5" />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* SRS Statement Footer */}
              <div className="hidden sm:block mt-6 text-center text-xs text-[var(--text-secondary)]">
                Games do not write ratings into your spaced-repetition (SRS) schedule
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
