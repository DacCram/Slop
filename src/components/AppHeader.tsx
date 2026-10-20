import { useState, useRef, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronRight,
  DatabaseBackup,
  Download,
  Folder,
  FolderPlus,
  Keyboard,
  Layers,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  Search,
  Smartphone,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { Deck, Folder as FolderType, StudyMode } from '../types';
import type { FontMode, ThemeMode, ThemePreset } from '../lib/theme';
import { ThemePicker } from './ThemePicker';
import { BrandLogo } from './BrandLogo';
import { cx } from '../lib/util';
import { MODES } from './TopNav';

interface AppHeaderProps {
  decks: Deck[];
  folders: FolderType[];
  activeDeck?: Deck;
  activeFolderId?: string | null;
  mode?: StudyMode;
  themeMode: ThemeMode;
  themePreset: ThemePreset;
  fontMode?: FontMode;
  canInstall?: boolean;
  onInstallApp?: () => void;
  onSelectThemeMode: (mode: ThemeMode) => void;
  onSelectThemePreset: (preset: ThemePreset) => void;
  onSelectFontMode?: (fontMode: FontMode) => void;
  onHome: () => void;
  onSelectDeck: (deckId: string, mode?: StudyMode, cardId?: string) => void;
  onSelectFolder: (folderId: string | null) => void;
  onModeChange?: (mode: StudyMode) => void;
  onQuickImport: () => void;
  onNewDeck: () => void;
  onNewFolder: () => void;
  onToggleTheme?: () => void;
  onExportBackup: () => void;
  onRestoreBackup: (file: File) => void;
  onShortcuts: () => void;
  onToggleMobileSidebar?: () => void;
  onOpenCommandPalette?: () => void;
}

export function AppHeader({
  decks,
  folders,
  activeDeck,
  activeFolderId,
  mode,
  themeMode,
  themePreset,
  fontMode,
  canInstall,
  onInstallApp,
  onSelectThemeMode,
  onSelectThemePreset,
  onSelectFontMode,
  onHome,
  onSelectDeck,
  onSelectFolder,
  onModeChange,
  onQuickImport,
  onNewDeck,
  onNewFolder,
  onToggleTheme,
  onExportBackup,
  onRestoreBackup,
  onShortcuts,
  onToggleMobileSidebar,
  onOpenCommandPalette,
}: AppHeaderProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Dismiss create menu on Escape, outside click/touch, and route changes
  useEffect(() => {
    if (!createMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCreateMenuOpen(false);
      }
    };
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false);
      }
    };
    const handleHashChange = () => setCreateMenuOpen(false);

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [createMenuOpen]);

  // Dismiss create menu whenever active navigation/route props change
  useEffect(() => {
    setCreateMenuOpen(false);
  }, [activeDeck?.id, activeFolderId, mode]);

  // Global Ctrl+K / Cmd+K shortcut listener to focus search or trigger command palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (onOpenCommandPalette) {
          onOpenCommandPalette();
        } else {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onOpenCommandPalette]);

  const shortcutBadge = 'Ctrl K';

  // Compute live search results across Decks, Folders, and Terms
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;

    const matchedFolders = folders.filter(
      (f) => f.name.toLowerCase().includes(q) || (f.description && f.description.toLowerCase().includes(q)),
    );

    const matchedDecks = decks.filter(
      (d) => d.name.toLowerCase().includes(q) || (d.description && d.description.toLowerCase().includes(q)),
    );

    const matchedCards: { deck: Deck; front: string; back: string; cardId: string; hidden?: boolean }[] = [];
    for (const d of decks) {
      for (const c of d.cards) {
        if (c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)) {
          matchedCards.push({ deck: d, front: c.front, back: c.back, cardId: c.id, hidden: c.hidden });
          if (matchedCards.length >= 10) break;
        }
      }
      if (matchedCards.length >= 10) break;
    }

    return {
      folders: matchedFolders.slice(0, 4),
      decks: matchedDecks.slice(0, 6),
      cards: matchedCards.slice(0, 8),
      total: matchedFolders.length + matchedDecks.length + matchedCards.length,
    };
  }, [searchQuery, decks, folders]);

  const activeDeckFolder = useMemo(() => {
    if (!activeDeck?.folderId) return null;
    return folders.find((f) => f.id === activeDeck.folderId);
  }, [activeDeck, folders]);

  const currentActiveFolder = useMemo(() => {
    if (!activeFolderId) return null;
    return folders.find((f) => f.id === activeFolderId) || null;
  }, [activeFolderId, folders]);

  return (
    <header
      className="relative z-30 flex flex-col justify-center gap-1.5 px-3.5 sm:px-6 lg:px-8 border-b border-[var(--border-subtle)] bg-[var(--bg-base)]/95 backdrop-blur-md transition-colors duration-200 box-border shrink-0 min-h-[48px] lg:min-h-[56px]"
      style={{
        paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)',
        paddingBottom: '0.5rem',
        minHeight: 'calc(3rem + var(--safe-top, env(safe-area-inset-top, 0px)))',
      }}
    >
      {/* ==================================================================== */}
      {/* Mobile Top Bar (< 1024px): Sleek Liquid Glass Bar */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden items-center justify-between w-full gap-2 min-w-0">
        {/* Left: Brand or Active Course or Back Chevron */}
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          {activeDeck ? (
            <button
              onClick={onHome}
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 max-w-[160px] sm:max-w-[220px] cursor-pointer"
              title="Back to Dashboard"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{activeDeck.name}</span>
            </button>
          ) : currentActiveFolder ? (
            <button
              onClick={() => onSelectFolder(null)}
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0 max-w-[130px] sm:max-w-[160px] cursor-pointer"
              title="Back to All Courses"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{currentActiveFolder.name}</span>
            </button>
          ) : (
            <button
              onClick={onHome}
              className="group flex items-center gap-2 text-left shrink-0 cursor-pointer outline-none"
              aria-label="Slopcards Home"
            >
              <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.12] border border-white/20 shadow-2xs transition-transform duration-150 group-hover:scale-105">
                <BrandLogo size={18} />
              </div>
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] font-sans">
                Slopcards
              </span>
            </button>
          )}
        </div>

        {/* Right Action Cluster: Mobile Icon Trigger (< 640px) or Tablet Pill (640-1023px) + Theme Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Mobile Search Icon Button (< 640px) - gives BrandLogo/Recall breathing room and eliminates duplicate search box */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="sm:hidden icon-btn !h-9 !w-9 shrink-0"
            aria-label="Search decks & cards"
            title="Search or command palette (Cmd+K)"
          >
            <Search className="h-4 w-4 text-[var(--text-secondary)]" />
          </button>

          {/* Tablet Search Pill (640px - 1023px) */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden sm:flex flex-1 max-w-xs mx-1.5 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] shadow-2xs hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)] transition cursor-pointer min-w-0 touch-manipulation"
            aria-label="Search decks & cards"
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
            <span className="truncate font-medium text-[var(--text-muted)]">Search decks & cards...</span>
          </button>

          {/* Compact Appearance (Light/Dark) toggle button */}
          <button
            onClick={() => {
              if (onToggleTheme) {
                onToggleTheme();
              } else {
                onSelectThemeMode(themeMode === 'dark' ? 'light' : 'dark');
              }
            }}
            className="icon-btn !h-9 !w-9 shrink-0"
            aria-label="Toggle theme appearance"
            title={themeMode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {themeMode === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-300" />
            ) : (
              <Moon className="h-4 w-4 text-slate-700" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet (< 1024px) Study Mode Switcher Strip when inside Deck Browse / Editor */}
      {activeDeck && onModeChange && mode && (
        <nav
          className="flex lg:hidden items-center gap-1 overflow-x-auto no-scrollbar pt-1 border-t border-[var(--border-subtle)]/60 -mx-1 px-1"
          aria-label="Study modes"
        >
          {MODES.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => onModeChange(key)}
              className={cx(
                'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition shrink-0 cursor-pointer',
                mode === key
                  ? 'shadow-xs font-bold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
              )}
              style={
                mode === key
                  ? { backgroundColor: 'var(--accent-primary)', color: 'var(--accent-foreground)' }
                  : undefined
              }
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* ==================================================================== */}
      {/* Desktop Top Bar (>= 1024px): Full Breadcrumbs, Launcher & Actions */}
      {/* ==================================================================== */}
      <div className="hidden lg:flex items-center justify-between w-full min-w-0 gap-3">
      {/* Left Breadcrumbs (when deck active) */}
      <div className={cx('flex items-center gap-2 min-w-0', activeDeck && onModeChange && mode ? 'shrink-0' : 'mr-2')}>
        {onToggleMobileSidebar && (
          <button
            onClick={onToggleMobileSidebar}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] shrink-0"
            aria-label="Toggle navigation drawer"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}
        {activeDeck ? (
          <nav
            className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] truncate font-medium max-w-[200px] xl:max-w-[260px]"
          >
            <button
              onClick={onHome}
              className="hover:text-[var(--accent-primary)] transition shrink-0 cursor-pointer"
            >
              Dashboard
            </button>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-40" />
            {activeDeckFolder && (
              <span className="hidden 2xl:inline-flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => onSelectFolder(activeDeckFolder.id)}
                  className="hover:text-[var(--accent-primary)] transition truncate max-w-[100px] cursor-pointer"
                >
                  {activeDeckFolder.name}
                </button>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-40" />
              </span>
            )}
            <span className="font-semibold text-[var(--text-primary)] truncate font-serif" title={activeDeck.name}>
              {activeDeck.name}
            </span>
          </nav>
        ) : null}
      </div>

      {/* Central Global Search Bar / Command Launcher */}
      <div
        ref={searchContainerRef}
        className={cx(
          'relative flex-1 min-w-[160px] mx-auto',
          activeDeck && onModeChange && mode ? 'max-w-xs xl:max-w-md' : 'max-w-xl',
        )}
      >
        {onOpenCommandPalette ? (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-full min-h-[40px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-9 pr-3 text-xs sm:text-sm text-[var(--text-muted)] flex items-center justify-between gap-2 transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface)] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] text-left cursor-pointer group min-w-0"
            aria-label="Find decks, courses, or type a command"
          >
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors" />
            <span className="truncate">Find decks, courses, or type a command...</span>
            <kbd className="kbd text-xs py-0.5 px-2 text-slate-400 dark:text-zinc-400 border border-slate-200 dark:border-white/10 rounded font-mono shrink-0">
              {shortcutBadge}
            </kbd>
          </button>
        ) : (
          <div className="relative flex items-center min-w-0">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full min-h-[40px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-9 pr-14 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--accent-subtle)]"
              placeholder="Find decks, courses, or flashcard terms..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  searchInputRef.current?.blur();
                  setSearchOpen(false);
                } else if (e.key === 'Enter') {
                  if (searchResults?.cards?.length) {
                    const top = searchResults.cards[0];
                    searchInputRef.current?.blur();
                    onSelectDeck(top.deck.id, 'flashcards', top.cardId);
                    setSearchOpen(false);
                    setSearchQuery('');
                  } else if (searchResults?.decks?.length) {
                    const top = searchResults.decks[0];
                    onSelectDeck(top.id, 'browse');
                    setSearchOpen(false);
                    setSearchQuery('');
                    searchInputRef.current?.blur();
                  } else if (searchResults?.folders?.length) {
                    const top = searchResults.folders[0];
                    onSelectFolder(top.id);
                    setSearchOpen(false);
                    setSearchQuery('');
                    searchInputRef.current?.blur();
                  }
                }
              }}
            />
            {searchQuery ? (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
                className="absolute right-3 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <div className="pointer-events-none absolute right-3 hidden sm:flex items-center gap-1">
                <kbd className="kbd text-xs py-0.5 px-1.5 text-slate-400 dark:text-zinc-400 border border-slate-200 dark:border-white/10 rounded">
                  {shortcutBadge}
                </kbd>
              </div>
            )}
          </div>
        )}

        {/* Real-time search dropdown results */}
        <AnimatePresence>
          {searchOpen && searchResults && (
            <motion.div
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.12 }}
              className="absolute left-0 right-0 top-full mt-2 max-h-[28rem] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-white/[0.08] dark:bg-[var(--bg-surface)] scrollbar-thin z-50"
            >
              {searchResults.total === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No matching decks, folders, or terms found for &ldquo;{searchQuery}&rdquo;
                </div>
              ) : (
                <div className="space-y-3 p-1">
                  {/* Matching Folders */}
                  {searchResults.folders.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Folders & Courses
                      </p>
                      <div className="space-y-1">
                        {searchResults.folders.map((f) => (
                          <button
                            key={f.id}
                            onClick={() => {
                              onSelectFolder(f.id);
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                          >
                            <Folder className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate flex-1 font-sans">
                              {f.name}
                            </span>
                            <span className="text-[10px] text-slate-400">{f.deckIds.length} decks</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Matching Decks */}
                  {searchResults.decks.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Study Sets & Decks
                      </p>
                      <div className="space-y-1">
                        {searchResults.decks.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => {
                              onSelectDeck(d.id, 'review');
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                          >
                            <Layers className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate flex-1 font-sans">
                              {d.name}
                            </span>
                            <span className="text-[10px] text-slate-400">{d.cards.length} cards</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Matching Flashcard Terms */}
                  {searchResults.cards.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Flashcard Terms
                      </p>
                      <div className="space-y-1">
                        {searchResults.cards.map((c) => (
                          <button
                            key={c.cardId}
                            onClick={() => {
                              searchInputRef.current?.blur();
                              onSelectDeck(c.deck.id, 'flashcards', c.cardId);
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="flex w-full flex-col items-start rounded-xl px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                          >
                            <div className="flex items-center gap-2 w-full">
                              <span className="font-bold text-xs text-[var(--accent-primary)] truncate flex-1 font-sans">
                                {c.front}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {c.hidden && (
                                  <span className="rounded-full bg-zinc-500/10 text-zinc-400 border border-zinc-500/20 px-1.5 py-0.2 text-[9px] font-mono">
                                    Hidden
                                  </span>
                                )}
                                <span className="text-[10px] text-slate-400">
                                  in {c.deck.name}
                                </span>
                              </div>
                            </div>
                            <p className="line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {c.back}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right Action Hub */}
      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        {/* Study Mode Tabs (if in deck) */}
        {activeDeck && onModeChange && mode && (
          <nav className="hidden lg:flex items-center rounded-xl bg-slate-100/90 dark:bg-white/[0.06] p-0.5 mr-1 shrink-0">
            {MODES.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => onModeChange(key)}
                data-testid={`header-mode-${key}`}
                className={cx(
                  'flex items-center gap-1 xl:gap-1.5 rounded-lg px-2 xl:px-2.5 py-1 text-[11px] xl:text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer',
                  mode === key
                    ? 'shadow-xs font-bold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                )}
                style={
                  mode === key
                    ? { backgroundColor: 'var(--accent-primary)', color: 'var(--accent-foreground)' }
                    : undefined
                }
              >
                <Icon className="hidden xl:block h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        )}

        {/* Dropdown Quick Create Button */}
        <div ref={createMenuRef} className="relative shrink-0">
          <button
            onClick={() => setCreateMenuOpen((o) => !o)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition active:scale-95 shadow-md focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
              boxShadow: '0 4px 14px var(--accent-glow)',
            }}
            title="Create deck, course, or import"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Create</span>
          </button>

          <AnimatePresence>
            {createMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setCreateMenuOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.95 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-2xl z-50 backdrop-blur-xl"
                >
                  <button
                    onClick={() => {
                      onQuickImport();
                      setCreateMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    <Upload className="h-4 w-4 text-[var(--accent-primary)]" />
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">Import Gemini CSV</p>
                      <p className="text-xs text-[var(--text-muted)]">Drag or paste flashcards</p>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      onNewDeck();
                      setCreateMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">Create Empty Deck</p>
                      <p className="text-xs text-[var(--text-muted)]">Blank deck</p>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      onNewFolder();
                      setCreateMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    <FolderPlus className="h-4 w-4 text-[var(--accent-primary)]" />
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">New Course</p>
                      <p className="text-xs text-[var(--text-muted)]">Organize your decks</p>
                    </div>
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        {/* Theme & Palette Picker */}
        <ThemePicker
          mode={themeMode}
          preset={themePreset}
          fontMode={fontMode}
          onSelectMode={onSelectThemeMode}
          onSelectPreset={onSelectThemePreset}
          onSelectFontMode={onSelectFontMode}
        />

        {/* Options & Backup Menu */}
        <div className="relative">
          <button
            onClick={() => setMoreMenuOpen((o) => !o)}
            className="icon-btn"
            title="More Options"
            aria-label="More options"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <AnimatePresence>
            {moreMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMoreMenuOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.95 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-2xl z-50 backdrop-blur-xl"
                >
                  <button
                    onClick={() => {
                      onExportBackup();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                  >
                    <Download className="h-4 w-4 text-slate-400" />
                    <span>Export JSON Backup</span>
                  </button>

                  <button
                    onClick={() => {
                      restoreInputRef.current?.click();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                  >
                    <DatabaseBackup className="h-4 w-4 text-slate-400" />
                    <span>Restore JSON Backup</span>
                  </button>

                  {canInstall && onInstallApp && (
                    <button
                      onClick={() => {
                        onInstallApp();
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] transition"
                    >
                      <Smartphone className="h-4 w-4" />
                      <span>Install Slopcards App</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      onShortcuts();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                  >
                    <Keyboard className="h-4 w-4 text-slate-400" />
                    <span className="flex-1">Shortcuts</span>
                    <span className="kbd text-[10px]">?</span>
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onRestoreBackup(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>
      </div>
    </header>
  );
}
