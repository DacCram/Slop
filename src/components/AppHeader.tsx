import { useState, useRef, useEffect, useMemo, useCallback, type RefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Cloud,
  DatabaseBackup,
  Download,
  Keyboard,
  Layers,
  Menu,
  MoreHorizontal,
  Plus,
  RotateCw,
  Search,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type { Deck, Folder as FolderType, StudyMode } from '../types';
import type { FontMode, ThemeMode, ThemePreset } from '../lib/theme';
import { ThemePicker } from './ThemePicker';
import { BrandLogo } from './BrandLogo';
import { cx } from '../lib/util';
import { useScrollAffordance } from '../lib/useScrollAffordance';
import { MODES } from './TopNav';
import { getSyncAdapter, type SyncStatusInfo } from '../lib/sync/index';
import { AnimatedMenuIcon, AnimatedFolderIcon, type MenuIconType } from './AnimatedMenuIcon';

function getHeaderModeIconType(key: StudyMode): MenuIconType {
  switch (key) {
    case 'review': return 'brain';
    case 'learn': return 'learn';
    case 'flashcards': return 'cards';
    case 'test': return 'test';
    case 'blocks': return 'gamepad';
    case 'roadster': return 'rocket';
    case 'falling': return 'flame';
    case 'match': return 'sparkles';
    case 'typerush': return 'keyboard';
    case 'bouncematch': return 'target';
    case 'browse': return 'edit';
    default: return 'default';
  }
}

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
  onExportBackup,
  onRestoreBackup,
  onShortcuts,
  onToggleMobileSidebar,
  onOpenCommandPalette,
}: AppHeaderProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSelectedIndex, setSearchSelectedIndex] = useState(0);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchDropdownRef = useRef<HTMLDivElement>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>(() => getSyncAdapter().getStatus());
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const {
    containerRef: mobileModesRef,
    activeItemRef: activeMobileModeRef,
    canScrollLeft: canScrollModesLeft,
    canScrollRight: canScrollModesRight,
  } = useScrollAffordance<HTMLElement>(mode ?? null);

  const setActiveMobileModeRef = useCallback(
    (isActive: boolean) => (el: HTMLButtonElement | null) => {
      if (isActive) {
        (activeMobileModeRef as { current: HTMLElement | null }).current = el;
      }
    },
    [activeMobileModeRef],
  );

  useEffect(() => {
    const adapter = getSyncAdapter();
    const unsub = adapter.subscribe((s) => setSyncStatus(s));
    return unsub;
  }, []);

  const handleTriggerSync = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsManualSyncing(true);
    try {
      await getSyncAdapter().syncNow();
    } finally {
      setIsManualSyncing(false);
    }
  };

  useEffect(() => {
    setMoreMenuOpen(false);
    setCreateMenuOpen(false);
    setSearchOpen(false);
  }, [activeDeck?.id, activeFolderId, mode]);

  useEffect(() => {
    const handleNav = () => {
      setMoreMenuOpen(false);
      setCreateMenuOpen(false);
      setSearchOpen(false);
    };
    window.addEventListener('popstate', handleNav);
    return () => window.removeEventListener('popstate', handleNav);
  }, []);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Close more menu on Escape, outside click/touch, and route changes
  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMoreMenuOpen(false);
      }
    };
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const handleHash = () => setMoreMenuOpen(false);

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('hashchange', handleHash);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('hashchange', handleHash);
    };
  }, [moreMenuOpen]);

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
    const orderedDecks = activeDeck
      ? [activeDeck, ...decks.filter((d) => d.id !== activeDeck.id)]
      : decks;

    for (const d of orderedDecks) {
      for (const c of d.cards) {
        if (c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)) {
          matchedCards.push({ deck: d, front: c.front, back: c.back, cardId: c.id, hidden: c.hidden });
          if (matchedCards.length >= 12) break;
        }
      }
      if (matchedCards.length >= 12) break;
    }

    return {
      folders: matchedFolders.slice(0, 4),
      decks: matchedDecks.slice(0, 6),
      cards: matchedCards.slice(0, 12),
      total: matchedFolders.length + matchedDecks.length + matchedCards.length,
    };
  }, [searchQuery, decks, folders, activeDeck]);

  const totalSearchItems = useMemo(() => {
    if (!searchResults) return 0;
    return searchResults.folders.length + searchResults.decks.length + searchResults.cards.length;
  }, [searchResults]);

  useEffect(() => {
    setSearchSelectedIndex(0);
  }, [searchQuery]);

  // Auto-scroll selected item into view in dropdown
  useEffect(() => {
    if (!searchOpen || totalSearchItems === 0) return;
    const container = searchDropdownRef.current;
    if (!container) return;

    if (searchSelectedIndex === 0) {
      container.scrollTop = 0;
      return;
    }

    if (searchSelectedIndex === totalSearchItems - 1) {
      container.scrollTop = container.scrollHeight;
      return;
    }

    const selectedEl = container.querySelector(`[data-search-index="${searchSelectedIndex}"]`) as HTMLElement | null;
    if (!selectedEl) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = selectedEl.getBoundingClientRect();
    const PADDING = 8;

    if (elRect.top < containerRect.top + PADDING) {
      container.scrollTop -= Math.ceil(containerRect.top + PADDING - elRect.top);
    } else if (elRect.bottom > containerRect.bottom - PADDING) {
      container.scrollTop += Math.ceil(elRect.bottom - (containerRect.bottom - PADDING));
    }
  }, [searchSelectedIndex, searchOpen, totalSearchItems]);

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
      className="relative z-[35] flex flex-col justify-center gap-1.5 px-3.5 sm:px-6 lg:px-8 border-b border-[var(--border-subtle)] app-header-surface transition-colors duration-200 box-border shrink-0 min-h-[48px] md:min-h-[56px] lg:h-[56px]"
      style={{
        paddingTop: 'var(--header-pad-top, var(--safe-top, env(safe-area-inset-top, 0px)))',
        paddingBottom: '0.5rem',
      }}
    >
      {/* ==================================================================== */}
      {/* Mobile Top Bar (< 1024px): Sleek Liquid Glass Bar */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden items-center justify-between w-full gap-2 min-w-0">
        {/* Left: Brand or Active Course or Back Chevron */}
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {activeDeck ? (
            <button
              onClick={onHome}
              className="menu-item-interactive flex items-center gap-1.5 min-h-[44px] pr-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition min-w-0 max-w-full cursor-pointer"
              title="Back to Dashboard"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{activeDeck.name}</span>
            </button>
          ) : currentActiveFolder ? (
            <button
              onClick={() => onSelectFolder(null)}
              className="menu-item-interactive flex items-center gap-1.5 min-h-[44px] pr-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition min-w-0 max-w-full cursor-pointer"
              title="Back to All Courses"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{currentActiveFolder.name}</span>
            </button>
          ) : (
            <a
              href="#/"
              onClick={(e) => {
                if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onHome();
                }
              }}
              className="menu-item-interactive group flex items-center gap-2 min-h-[44px] pr-1.5 text-left shrink-0 cursor-pointer outline-none no-underline"
              aria-label="Slopcards Home"
            >
              <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.12] border border-white/20 shadow-2xs transition-transform duration-150 group-hover:scale-105">
                <BrandLogo size={18} />
              </div>
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] font-sans">
                Slopcards
              </span>
            </a>
          )}
        </div>

        {/* Right Action Cluster: Mobile Icon Trigger (< 640px) or Tablet Pill (640-1023px) + Theme Toggle */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Mobile Search Icon Button (< 640px) - gives BrandLogo/Recall breathing room and eliminates duplicate search box */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="menu-item-interactive sm:hidden icon-btn !h-11 !w-11 shrink-0 cursor-pointer"
            aria-label="Search decks & cards"
            title="Search or command palette (Cmd+K)"
          >
            <AnimatedMenuIcon icon={Search} type="search" className="h-4 w-4 text-[var(--text-secondary)]" />
          </button>

          {/* Tablet Search Pill (640px - 1023px) */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="menu-item-interactive hidden sm:flex flex-1 max-w-xs mx-1.5 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 min-h-[44px] text-xs text-[var(--text-secondary)] shadow-2xs hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)] transition cursor-pointer min-w-0 touch-manipulation"
            aria-label="Search decks & cards"
          >
            <AnimatedMenuIcon icon={Search} type="search" className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
            <span className="truncate font-medium text-[var(--text-muted)]">Search decks & cards...</span>
          </button>

          {/* Compact Cloud Sync status & instant sync trigger */}
          {syncStatus.state !== 'offline' && (
            <button
              type="button"
              onClick={handleTriggerSync}
              className={cx(
                'menu-item-interactive icon-btn !h-11 !w-11 shrink-0 transition-transform active:scale-95',
                (syncStatus.state === 'syncing' || isManualSyncing) && 'text-sky-400',
              )}
              title={
                syncStatus.state === 'syncing' || isManualSyncing
                  ? 'Syncing with cloud...'
                  : syncStatus.state === 'reconnect-needed'
                    ? 'Sync reconnect needed'
                    : 'Synced · Tap to sync now'
              }
              aria-label="Sync with cloud"
            >
              {syncStatus.state === 'syncing' || isManualSyncing ? (
                <AnimatedMenuIcon icon={RotateCw} type="sync" className="h-4 w-4 animate-spin text-sky-400" />
              ) : (
                <AnimatedMenuIcon icon={Cloud} type="cloud" className="h-4 w-4 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" />
              )}
            </button>
          )}

          {/* Full Appearance, Modes & Typography Picker on Mobile */}
          <ThemePicker
            mode={themeMode}
            preset={themePreset}
            fontMode={fontMode}
            onSelectMode={onSelectThemeMode}
            onSelectPreset={onSelectThemePreset}
            onSelectFontMode={onSelectFontMode}
          />
        </div>
      </div>

      {/* Mobile & Tablet (< 1024px) Study Mode Switcher Strip when inside Deck Browse / Editor */}
      {activeDeck && onModeChange && mode && (
        <div className="relative flex lg:hidden items-center gap-0.5 min-w-0 py-0.5 border-t border-[var(--border-subtle)]/60">
          {canScrollModesLeft && (
            <button
              type="button"
              onClick={() => mobileModesRef.current?.scrollBy({ left: -120, behavior: 'smooth' })}
              aria-label="Scroll study modes left"
              className="shrink-0 h-8 w-8 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <nav
            ref={mobileModesRef as RefObject<HTMLElement>}
            className="flex-1 min-w-0 flex items-center justify-between sm:justify-start gap-0.5 sm:gap-1.5 overflow-x-auto no-scrollbar scroll-smooth touch-pan-x"
            aria-label="Study modes"
          >
            {MODES.map(({ key, label, icon: Icon }) => {
              const isActive = mode === key;
              return (
                <button
                  key={key}
                  ref={setActiveMobileModeRef(isActive)}
                  onClick={() => onModeChange(key)}
                  data-active={isActive ? 'true' : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={cx(
                    'menu-item-interactive group relative flex items-center justify-center rounded-full h-8 w-8 text-xs font-semibold transition-all duration-200 shrink-0 cursor-pointer apple-press',
                    isActive
                      ? 'shadow-xs font-bold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-slate-200/60 dark:hover:bg-white/10',
                  )}
                  style={
                    isActive
                      ? { backgroundColor: 'var(--accent-primary)', color: 'var(--accent-foreground)' }
                      : undefined
                  }
                  title={label}
                  aria-label={label}
                >
                  <AnimatedMenuIcon
                    icon={Icon}
                    type={getHeaderModeIconType(key)}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span className="sr-only">{label}</span>
                </button>
              );
            })}
          </nav>
          {canScrollModesRight && (
            <button
              type="button"
              onClick={() => mobileModesRef.current?.scrollBy({ left: 120, behavior: 'smooth' })}
              aria-label="Scroll study modes right"
              className="shrink-0 h-8 w-8 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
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
            className="menu-item-interactive w-full h-9 min-h-[36px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 pl-9 pr-3 text-xs sm:text-sm text-[var(--text-muted)] flex items-center justify-between gap-2 transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface)] focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] text-left cursor-pointer group min-w-0"
            aria-label="Find decks, courses, or type a command"
          >
            <AnimatedMenuIcon icon={Search} type="search" className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors" />
            <span className="truncate">Find decks, courses, or type a command...</span>
            <kbd className="kbd text-xs py-0.5 px-2 text-slate-400 dark:text-zinc-400 border border-slate-200 dark:border-white/10 rounded font-mono shrink-0 hidden sm:inline-flex">
              {shortcutBadge}
            </kbd>
          </button>
        ) : (
          <div className="menu-item-interactive relative flex items-center min-w-0">
            <AnimatedMenuIcon icon={Search} type="search" className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full h-9 min-h-[36px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 pl-9 pr-14 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--accent-subtle)]"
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
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (!searchOpen) {
                    setSearchOpen(true);
                  } else if (totalSearchItems > 0) {
                    setSearchSelectedIndex((prev) => (prev + 1) % totalSearchItems);
                  }
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (!searchOpen) {
                    setSearchOpen(true);
                  } else if (totalSearchItems > 0) {
                    setSearchSelectedIndex((prev) => (prev - 1 + totalSearchItems) % totalSearchItems);
                  }
                } else if (e.key === 'Home') {
                  if (totalSearchItems > 0 && searchOpen) {
                    e.preventDefault();
                    setSearchSelectedIndex(0);
                  }
                } else if (e.key === 'End') {
                  if (totalSearchItems > 0 && searchOpen) {
                    e.preventDefault();
                    setSearchSelectedIndex(Math.max(0, totalSearchItems - 1));
                  }
                } else if (e.key === 'PageDown') {
                  if (totalSearchItems > 0 && searchOpen) {
                    e.preventDefault();
                    setSearchSelectedIndex((prev) => Math.min(totalSearchItems - 1, prev + 5));
                  }
                } else if (e.key === 'PageUp') {
                  if (totalSearchItems > 0 && searchOpen) {
                    e.preventDefault();
                    setSearchSelectedIndex((prev) => Math.max(0, prev - 5));
                  }
                } else if (e.key === 'Enter') {
                  if (totalSearchItems > 0 && searchResults) {
                    e.preventDefault();
                    const foldersCount = searchResults.folders.length;
                    const decksCount = searchResults.decks.length;
                    if (searchSelectedIndex < foldersCount) {
                      const top = searchResults.folders[searchSelectedIndex];
                      onSelectFolder(top.id);
                      setSearchOpen(false);
                      setSearchQuery('');
                      searchInputRef.current?.blur();
                    } else if (searchSelectedIndex < foldersCount + decksCount) {
                      const top = searchResults.decks[searchSelectedIndex - foldersCount];
                      onSelectDeck(top.id, 'review');
                      setSearchOpen(false);
                      setSearchQuery('');
                      searchInputRef.current?.blur();
                    } else {
                      const top = searchResults.cards[searchSelectedIndex - foldersCount - decksCount];
                      searchInputRef.current?.blur();
                      onSelectDeck(top.deck.id, 'flashcards', top.cardId);
                      setSearchOpen(false);
                      setSearchQuery('');
                    }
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
              ref={searchDropdownRef}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.12 }}
              className="absolute left-0 right-0 top-full mt-2 max-h-[28rem] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 shadow-2xl scrollbar-thin z-50"
            >
              {searchResults.total === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  No matching decks, folders, or terms found for &ldquo;{searchQuery}&rdquo;
                </div>
              ) : (
                <div className="space-y-3 p-1">
                  {/* Matching Folders */}
                  {searchResults.folders.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Folders & Courses
                      </p>
                      <div className="space-y-1">
                        {searchResults.folders.map((f, i) => {
                          const itemIndex = i;
                          const isSelected = searchSelectedIndex === itemIndex;
                          return (
                            <button
                              key={f.id}
                              data-search-index={itemIndex}
                              data-selected={isSelected ? 'true' : undefined}
                              onMouseEnter={() => setSearchSelectedIndex(itemIndex)}
                              onClick={() => {
                                onSelectFolder(f.id);
                                setSearchOpen(false);
                                setSearchQuery('');
                              }}
                              className={`menu-item-interactive flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                                isSelected
                                  ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]/40'
                                  : 'hover:bg-[var(--surface-subtle)]'
                              }`}
                            >
                              <AnimatedFolderIcon className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                              <span className="font-semibold text-[var(--text-primary)] truncate flex-1 font-sans">
                                {f.name}
                              </span>
                              <span className="text-[10px] text-[var(--text-muted)]">{f.deckIds.length} decks</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Matching Decks */}
                  {searchResults.decks.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Study Sets & Decks
                      </p>
                      <div className="space-y-1">
                        {searchResults.decks.map((d, i) => {
                          const itemIndex = searchResults.folders.length + i;
                          const isSelected = searchSelectedIndex === itemIndex;
                          return (
                            <button
                              key={d.id}
                              data-search-index={itemIndex}
                              data-selected={isSelected ? 'true' : undefined}
                              onMouseEnter={() => setSearchSelectedIndex(itemIndex)}
                              onClick={() => {
                                onSelectDeck(d.id, 'review');
                                setSearchOpen(false);
                                setSearchQuery('');
                              }}
                              className={`menu-item-interactive flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                                isSelected
                                  ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]/40'
                                  : 'hover:bg-[var(--surface-subtle)]'
                              }`}
                            >
                              <AnimatedMenuIcon icon={Layers} type="layers" className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                              <span className="font-semibold text-[var(--text-primary)] truncate flex-1 font-sans">
                                {d.name}
                              </span>
                              <span className="text-[10px] text-[var(--text-muted)]">{d.cards.length} cards</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Matching Flashcard Terms */}
                  {searchResults.cards.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Flashcard Terms
                      </p>
                      <div className="space-y-1">
                        {searchResults.cards.map((c, i) => {
                          const itemIndex = searchResults.folders.length + searchResults.decks.length + i;
                          const isSelected = searchSelectedIndex === itemIndex;
                          return (
                            <button
                              key={c.cardId}
                              data-search-index={itemIndex}
                              data-selected={isSelected ? 'true' : undefined}
                              onMouseEnter={() => setSearchSelectedIndex(itemIndex)}
                              onClick={() => {
                                searchInputRef.current?.blur();
                                onSelectDeck(c.deck.id, 'flashcards', c.cardId);
                                setSearchOpen(false);
                                setSearchQuery('');
                              }}
                              className={`flex w-full flex-col items-start rounded-xl px-2.5 py-2 text-left transition ${
                                isSelected
                                  ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]/40'
                                  : 'hover:bg-[var(--surface-subtle)]'
                              }`}
                            >
                              <div className="flex items-center gap-2 w-full">
                                <span className="font-bold text-xs text-[var(--accent-primary)] truncate flex-1 font-sans">
                                  {c.front}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {c.hidden && (
                                    <span className="rounded-full bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)] px-1.5 py-0.2 text-[9px] font-mono">
                                      Hidden
                                    </span>
                                  )}
                                  <span className="text-[10px] text-[var(--text-muted)]">
                                    in {c.deck.name}
                                  </span>
                                </div>
                              </div>
                              <p className="line-clamp-1 text-[11px] text-[var(--text-secondary)] mt-0.5">
                                {c.back}
                              </p>
                            </button>
                          );
                        })}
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
          <nav className="hidden lg:flex items-center gap-1 rounded-full bg-[var(--surface-elevated)]/90 border border-[var(--border-subtle)] p-0.5 backdrop-blur-md shadow-xs mr-1 shrink-0">
            {MODES.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => onModeChange(key)}
                data-testid={`header-mode-${key}`}
                title={label}
                aria-label={label}
                className={cx(
                  'menu-item-interactive group relative flex items-center justify-center rounded-full h-8 w-8 text-xs font-semibold transition-all duration-150 shrink-0 cursor-pointer',
                  mode === key
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm font-bold scale-[1.02]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]',
                )}
                style={
                  mode === key
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' }
                    : undefined
                }
              >
                <AnimatedMenuIcon
                  icon={Icon}
                  type={getHeaderModeIconType(key)}
                  className="h-4 w-4 shrink-0"
                />
                <span className="sr-only">{label}</span>
              </button>
            ))}
          </nav>
        )}

        {/* Dropdown Quick Create Button */}
        <div ref={createMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setCreateMenuOpen((o) => !o)}
            className="menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl transition active:scale-95 shadow-md focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-foreground)',
              boxShadow: '0 4px 14px var(--accent-glow)',
            }}
            title="Create deck, course, or import"
            aria-label="Create deck, course, or import"
          >
            <AnimatedMenuIcon icon={Plus} type="plus" className="h-4 w-4 shrink-0" />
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
                  className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-2xl z-50 backdrop-blur-xl"
                >
                  <button
                    onClick={() => {
                      onQuickImport();
                      setCreateMenuOpen(false);
                    }}
                    className="menu-item-interactive flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Upload} type="upload" className="h-4 w-4 text-[var(--accent-primary)]" />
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
                    className="menu-item-interactive flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Layers} type="layers" className="h-4 w-4 text-[var(--accent-primary)]" />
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
                    className="menu-item-interactive flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                  >
                    <AnimatedFolderIcon className="h-4 w-4 text-[var(--accent-primary)]" />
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

        {/* Cloud Sync Status & Instant Sync Button */}
        {syncStatus.state !== 'offline' && (
          <button
            type="button"
            onClick={handleTriggerSync}
            className={cx(
              'menu-item-interactive icon-btn !h-9 !w-9 !min-h-0 !min-w-0 shrink-0 transition-transform active:scale-95',
              (syncStatus.state === 'syncing' || isManualSyncing) && 'text-sky-400',
            )}
            title={
              syncStatus.state === 'syncing' || isManualSyncing
                ? 'Syncing with cloud...'
                : syncStatus.state === 'reconnect-needed'
                  ? 'Sync reconnect needed'
                  : 'Synced · Click to sync now'
            }
            aria-label="Sync with cloud"
          >
            {syncStatus.state === 'syncing' || isManualSyncing ? (
              <AnimatedMenuIcon icon={RotateCw} type="sync" className="h-4 w-4 animate-spin text-sky-400" />
            ) : (
              <AnimatedMenuIcon icon={Cloud} type="cloud" className="h-4 w-4 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" />
            )}
          </button>
        )}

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
        <div ref={moreMenuRef} className="relative">
          <button
            type="button"
            data-testid="app-header-more-btn"
            onClick={() => setMoreMenuOpen((o) => !o)}
            className="menu-item-interactive icon-btn !h-9 !w-9 !min-h-0 !min-w-0 relative z-50 cursor-pointer"
            title="More Options"
            aria-label="More options"
            aria-expanded={moreMenuOpen}
          >
            <AnimatedMenuIcon icon={MoreHorizontal} type="dots" className="h-4 w-4" />
          </button>

          <AnimatePresence>
            {moreMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.95 }}
                transition={{ duration: 0.12 }}
                className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] p-1.5 shadow-2xl z-50 backdrop-blur-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    onExportBackup();
                    setMoreMenuOpen(false);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                >
                  <AnimatedMenuIcon icon={Download} type="download" className="h-4 w-4 text-[var(--text-muted)]" />
                  <span>Export JSON Backup</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    restoreInputRef.current?.click();
                    setMoreMenuOpen(false);
                  }}
                  className="menu-item-interactive flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                >
                  <AnimatedMenuIcon icon={DatabaseBackup} type="upload" className="h-4 w-4 text-[var(--text-muted)]" />
                  <span>Restore JSON Backup</span>
                </button>

                {canInstall && onInstallApp && (
                  <button
                    type="button"
                    onClick={() => {
                      onInstallApp();
                      setMoreMenuOpen(false);
                    }}
                    className="menu-item-interactive flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] transition cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Smartphone} type="phone" className="h-4 w-4" />
                    <span>Install Slopcards App</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onShortcuts();
                    setMoreMenuOpen(false);
                  }}
                  className="menu-item-interactive hidden sm:flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                >
                  <AnimatedMenuIcon icon={Keyboard} type="keyboard" className="h-4 w-4 text-[var(--text-muted)]" />
                  <span className="flex-1">Shortcuts</span>
                  <span className="kbd text-[10px] hidden sm:inline-flex">?</span>
                </button>
              </motion.div>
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
