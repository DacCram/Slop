import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Brain,
  Check,
  CheckSquare,
  ChevronDown,
  ClipboardCheck,
  Flame,
  FolderPlus,
  Gamepad2,
  GraduationCap,
  Home,
  Library,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatedMenuIcon, AnimatedFolderIcon, AnimatedCountBadge } from './AnimatedMenuIcon';
import type { Deck, Folder as FolderType } from '../types';
import { cx } from '../lib/util';
import { readSetting, writeSetting } from '../lib/repo';
import { getQueueCounts } from '../lib/counts';
import { srsToday, addDays } from '../lib/date';
import { calculateQualifiedStreak } from '../lib/stats';
import { getFolderColor } from './FolderModal';
import { getSyncAdapter, type SyncStatusInfo } from '../lib/sync/index';
import { AccountModal } from './AccountModal';
import { getBackupManager, type BackupStatus } from '../lib/backup';
import { backUpToDriveNow, isDriveConnected } from '../lib/backup/googleDriveAuth';
import { haptic } from '../lib/haptics';
import { SettingsModal } from './SettingsModal';
import { BrandLogo } from './BrandLogo';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface SidebarProps {
  decks: Deck[];
  folders: FolderType[];
  currentView: 'home' | 'library' | 'global-srs' | 'deck' | 'stats' | 'todo';
  activeFolderId: string | null;
  onNavigate: (view: 'home' | 'library' | 'global-srs' | 'stats' | 'todo') => void;
  onSelectFolder: (folderId: string | null) => void;
  onNewFolder: () => void;
  onEditFolder: (folder: FolderType) => void;
  onDropFileToFolder?: (file: File, folderId: string) => void;
  onCombineSets?: () => void;
  onOpenMode?: (mode: 'learn' | 'test' | 'blocks') => void;
  onOpenGames?: () => void;
  onOpenTodo?: () => void;
  todoDueCount?: number;
  pausedReviewLabel?: string | null;
  onResumeReview?: () => void;
  onDismissPausedReview?: () => void;
  statsDays: Record<string, number>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

function formatLastSync(ts: string | null): string {
  if (!ts) return '';
  const num = parseInt(ts, 10);
  if (isNaN(num)) return '';
  const diffSec = Math.floor((Date.now() - num) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return `${Math.floor(diffSec / 3600)}h ago`;
}

function formatBackupTime(ts: number | null): string {
  if (!ts) return 'Never backed up';
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 60) return 'Backed up just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `Backed up ${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `Backed up ${hr}h ago`;
  return `Backed up ${Math.floor(hr / 24)}d ago`;
}

export function Sidebar({
  decks,
  folders,
  currentView,
  activeFolderId,
  onNavigate,
  onSelectFolder,
  onNewFolder,
  onEditFolder,
  onCombineSets: _onCombineSets,
  onOpenMode,
  onOpenGames,
  onOpenTodo,
  todoDueCount = 0,
  pausedReviewLabel = null,
  onResumeReview,
  onDismissPausedReview,
  statsDays,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  useBodyScrollLock(Boolean(mobileOpen));

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    return readSetting('recall.sidebar.collapsed') === 'true';
  });

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      writeSetting('recall.sidebar.collapsed', String(next));
      return next;
    });
  };

  const [modesCollapsed, setModesCollapsed] = useState<boolean>(() => {
    return readSetting('recall.sidebar.modesCollapsed') === 'true';
  });

  const toggleModesCollapsed = () => {
    setModesCollapsed((prev) => {
      const next = !prev;
      writeSetting('recall.sidebar.modesCollapsed', String(next));
      return next;
    });
  };

  const [foldersCollapsed, setFoldersCollapsed] = useState<boolean>(() => {
    return readSetting('recall.sidebar.foldersCollapsed') === 'true';
  });

  const toggleFoldersCollapsed = () => {
    setFoldersCollapsed((prev) => {
      const next = !prev;
      writeSetting('recall.sidebar.foldersCollapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) {
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        toggleCollapsed();
      } else if (e.key === '[' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const syncAdapter = useMemo(() => getSyncAdapter(), []);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>(() => syncAdapter.getStatus());
  const backupManager = useMemo(() => getBackupManager(), []);
  const [backupStatus, setBackupStatus] = useState<BackupStatus>(() => backupManager.getStatus());

  const [selectedDayDate, setSelectedDayDate] = useState<string | null>(null);

  useEffect(() => {
    const handleOpenSettingsEvent = () => setSettingsModalOpen(true);
    window.addEventListener('recall:open-settings', handleOpenSettingsEvent);
    return () => window.removeEventListener('recall:open-settings', handleOpenSettingsEvent);
  }, []);

  useEffect(() => {
    return syncAdapter.subscribe((s) => {
      setSyncStatus(s);
    });
  }, [syncAdapter]);

  useEffect(() => {
    return backupManager.subscribe((s) => {
      setBackupStatus(s);
    });
  }, [backupManager]);

  const now = Date.now();
  const totalDueAcrossCourses = useMemo(() => {
    return getQueueCounts(decks, folders, now).totalDue;
  }, [decks, folders, now]);

  const todayStr = srsToday(now);

  // True SRS reviews (actual rating clicks from card.history)
  const reviewStatsDays = useMemo(() => {
    const map: Record<string, number> = {};
    for (const deck of decks) {
      for (const card of deck.cards) {
        for (const h of card.history ?? []) {
          const d = srsToday(h.t);
          map[d] = (map[d] || 0) + 1;
        }
      }
    }
    return map;
  }, [decks]);

  // Total exposures across all activities (reviews, Learn, Match, Games)
  const coveredStatsDays = useMemo(() => {
    const map: Record<string, number> = { ...statsDays };
    for (const [d, count] of Object.entries(reviewStatsDays)) {
      map[d] = Math.max(map[d] || 0, count);
    }
    return map;
  }, [statsDays, reviewStatsDays]);

  // Streak is strictly driven by true SRS reviews (non-review activity does not satisfy streak)
  const [streakNonce, setStreakNonce] = useState(0);
  useEffect(() => {
    const refresh = () => setStreakNonce((n) => n + 1);
    window.addEventListener('recall:daily-goal-changed', refresh);
    window.addEventListener('recall:streak-log-changed', refresh);
    window.addEventListener('recall:vacation-changed', refresh);
    return () => {
      window.removeEventListener('recall:daily-goal-changed', refresh);
      window.removeEventListener('recall:streak-log-changed', refresh);
      window.removeEventListener('recall:vacation-changed', refresh);
    };
  }, []);

  const qualifiedStreak = useMemo(
    () => calculateQualifiedStreak(reviewStatsDays, todayStr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reviewStatsDays, todayStr, streakNonce],
  );
  const streak = qualifiedStreak.streak;

  const todayReviewed = reviewStatsDays[todayStr] || 0;

  const habitDays = useMemo(() => {
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const dStr = addDays(todayStr, -i);
      const covered = coveredStatsDays[dStr] || 0;
      const reviewed = reviewStatsDays[dStr] || 0;
      const [y, m, d] = dStr.split('-').map(Number);
      const dateObj = new Date(y, (m || 1) - 1, d || 1);
      const dayLabel = dateObj.toLocaleDateString('en-US', { weekday: 'narrow' });
      const formattedDate = dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      list.push({
        dateStr: dStr,
        formattedDate,
        count: covered,
        covered,
        reviewed,
        dayLabel,
        isToday: i === 0,
        active: reviewed > 0,
      });
    }
    return list;
  }, [coveredStatsDays, reviewStatsDays, todayStr]);

  const selectedDay = useMemo(() => {
    if (!selectedDayDate) return null;
    return habitDays.find((d) => d.dateStr === selectedDayDate) || null;
  }, [habitDays, selectedDayDate]);

  // Fixed Canonical Order: 1. AC116, 2. AC113, 3. Law and Business, then user folders alphabetically
  const sortedFolders = useMemo(() => {
    const getRank = (name: string): number => {
      const n = name.trim().toLowerCase();
      if (n.startsWith('ac116') || n.includes('ac116')) return 1;
      if (n.startsWith('ac113') || n.includes('ac113')) return 2;
      if (n.includes('law') && n.includes('business')) return 3;
      if (n.includes('law')) return 4;
      return 10;
    };

    return [...folders].sort((a, b) => {
      const rankA = getRank(a.name);
      const rankB = getRank(b.name);
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    });
  }, [folders]);

  const sidebarTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const isSidebarVerticalScrollRef = useRef(false);

  const handleSidebarTouchStart = (e: React.TouchEvent) => {
    if (!mobileOpen) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    sidebarTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
    isSidebarVerticalScrollRef.current = false;
  };

  const handleSidebarTouchMove = (e: React.TouchEvent) => {
    if (!mobileOpen || !sidebarTouchStartRef.current || isSidebarVerticalScrollRef.current) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const deltaX = touch.clientX - sidebarTouchStartRef.current.x;
    const deltaY = touch.clientY - sidebarTouchStartRef.current.y;

    if (Math.abs(deltaY) > 20 && Math.abs(deltaY) > Math.abs(deltaX)) {
      isSidebarVerticalScrollRef.current = true;
      return;
    }

    if (deltaX <= -55 && Math.abs(deltaX) > Math.abs(deltaY) * 1.35) {
      sidebarTouchStartRef.current = null;
      haptic('light');
      onCloseMobile?.();
    }
  };

  const handleSidebarTouchEnd = (e: React.TouchEvent) => {
    if (!mobileOpen || !sidebarTouchStartRef.current || isSidebarVerticalScrollRef.current) {
      sidebarTouchStartRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    if (touch) {
      const deltaX = touch.clientX - sidebarTouchStartRef.current.x;
      const deltaY = touch.clientY - sidebarTouchStartRef.current.y;
      if (deltaX <= -40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
        haptic('light');
        onCloseMobile?.();
      }
    }
    sidebarTouchStartRef.current = null;
    isSidebarVerticalScrollRef.current = false;
  };

  return (
    <aside
      data-testid="sidebar-aside"
      onTouchStart={handleSidebarTouchStart}
      onTouchMove={handleSidebarTouchMove}
      onTouchEnd={handleSidebarTouchEnd}
      className={cx(
        'shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none transition-[width,transform] duration-200',
        'fixed inset-y-0 left-0 z-50 md:static md:translate-x-0',
        mobileOpen ? 'w-[280px] max-w-[85vw] translate-x-0 shadow-2xl' : '-translate-x-full md:translate-x-0',
        isCollapsed ? 'md:w-[68px]' : 'md:w-64',
      )}
    >
      {/* Brand Header */}
      {isCollapsed ? (
        <div
          className="min-h-[3.5rem] md:h-[56px] hidden md:flex items-center justify-center border-b border-[var(--border-subtle)] px-2 box-border"
        >
          <button
            onClick={toggleCollapsed}
            className="menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
            title="Expand sidebar (Ctrl+\ or [)"
            aria-label="Expand sidebar"
          >
            <AnimatedMenuIcon icon={PanelLeftOpen} type="panel-open" className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div
        className={cx(
          'min-h-[3rem] md:h-[56px] md:min-h-[56px] box-border flex items-center justify-between px-3 md:px-4 border-b border-[var(--border-subtle)] gap-2 md:!pt-0',
          isCollapsed ? 'md:hidden' : 'flex'
        )}
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.375rem)' }}
      >
        <a
          href="#/"
          onClick={(e) => {
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
              e.preventDefault();
              onSelectFolder(null);
              onNavigate('home');
              onCloseMobile?.();
            }
          }}
          title="Slopcards Home"
          aria-label="Slopcards Home"
          className="menu-item-interactive group flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-left min-w-0 flex-1 outline-none no-underline cursor-pointer"
        >
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.12] border border-white/20 shadow-xs transition-transform duration-200 group-hover:scale-105">
            <BrandLogo size={22} />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] font-sans">
              Slopcards
            </span>
          </div>
        </a>

        <button
          onClick={toggleCollapsed}
          className="menu-item-interactive hidden md:flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition shrink-0"
          title="Collapse sidebar (Ctrl+\ or [)"
          aria-label="Collapse sidebar"
        >
          <AnimatedMenuIcon icon={PanelLeftClose} type="panel" className="h-4 w-4" />
        </button>

        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="md:hidden min-h-[38px] min-w-[38px] flex items-center justify-center p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition shrink-0"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Primary Navigation */}
      {isCollapsed ? (
        <div className="hidden md:flex p-2 space-y-1.5 flex-col items-center">
          <button
            onClick={() => {
              onSelectFolder(null);
              onNavigate('home');
            }}
            title="Home"
            aria-label="Home"
            className={cx(
              'menu-item-interactive h-10 w-10 flex items-center justify-center rounded-xl transition-all',
              currentView === 'home' && !activeFolderId
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <AnimatedMenuIcon icon={Home} type="home" className="h-4 w-4" />
          </button>

          <button
            onClick={() => {
              onSelectFolder(null);
              onNavigate('library');
            }}
            title={`Library (${decks.length} ${decks.length === 1 ? 'set' : 'sets'})`}
            aria-label="Library"
            className={cx(
              'menu-item-interactive h-10 w-10 flex items-center justify-center rounded-xl transition-all',
              currentView === 'library' && !activeFolderId
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <AnimatedMenuIcon icon={Library} type="library" className="h-4 w-4" />
          </button>

          <button
            onClick={() => onNavigate('global-srs')}
            title={`Review (${totalDueAcrossCourses} due)`}
            aria-label="Review"
            className={cx(
              'menu-item-interactive h-10 w-10 relative flex items-center justify-center rounded-xl transition-all',
              currentView === 'global-srs'
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <AnimatedMenuIcon icon={Brain} type="brain" className="h-4 w-4 text-[var(--accent-primary)]" />
            {totalDueAcrossCourses > 0 ? (
              <AnimatedCountBadge count={totalDueAcrossCourses} className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[9px] font-bold text-[var(--accent-foreground)] shadow-xs">
                {totalDueAcrossCourses > 99 ? '99+' : totalDueAcrossCourses}
              </AnimatedCountBadge>
            ) : (
              <AnimatedMenuIcon icon={Check} type="check" className="absolute -top-1 -right-1 h-3.5 w-3.5 text-emerald-500 bg-[var(--bg-sidebar)] rounded-full" />
            )}
          </button>

          {pausedReviewLabel && onResumeReview && (
            <button
              type="button"
              onClick={onResumeReview}
              title={`Resume review: ${pausedReviewLabel}`}
              aria-label={`Resume review: ${pausedReviewLabel}`}
              className="menu-item-interactive h-10 w-10 flex items-center justify-center rounded-xl bg-[var(--accent-subtle)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/25 hover:bg-[var(--accent-primary)]/15 transition-all cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}

          <div className="w-6 h-[1px] bg-[var(--border-subtle)] my-1 shrink-0" />

          {/* Modes & Tools Shortcuts (Collapsed) */}
          <button
            onClick={() => {
              if (onOpenTodo) onOpenTodo();
              else onNavigate('todo');
            }}
            title="To-Do List & Daily Planner"
            aria-label="To-Do List"
            className={cx(
              'menu-item-interactive h-9 w-9 relative flex items-center justify-center rounded-xl transition cursor-pointer',
              currentView === 'todo'
                ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                : 'text-[var(--accent)] hover:bg-[var(--bg-surface-hover)]',
            )}
          >
            <AnimatedMenuIcon icon={CheckSquare} type="todo" className="h-4 w-4" />
            {todoDueCount > 0 && (
              <AnimatedCountBadge
                count={todoDueCount}
                className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[9px] font-bold tabular-nums text-[var(--accent-foreground)] shadow-xs"
              >
                {todoDueCount > 99 ? '99+' : todoDueCount}
              </AnimatedCountBadge>
            )}
          </button>

          <button
            onClick={() => onOpenMode?.('learn')}
            title="Learn Mode (Adaptive mastery)"
            aria-label="Learn Mode"
            className="menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl text-indigo-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-4 w-4" />
          </button>

          <button
            onClick={() => onOpenMode?.('test')}
            title="Practice Exam and Test Mode"
            aria-label="Practice Test"
            className="menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl text-emerald-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-4 w-4" />
          </button>

          <button
            onClick={() => {
              if (onOpenGames) onOpenGames();
              else onOpenMode?.('blocks');
            }}
            title="Games Hub (Roadster, Blocks, Match, Falling Terms, Type Rush, Bounce Match)"
            aria-label="Games"
            className="menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl text-fuchsia-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <AnimatedMenuIcon icon={Gamepad2} type="gamepad" className="h-4 w-4" />
          </button>

          <div className="w-6 h-[1px] bg-[var(--border-subtle)] my-1 shrink-0" />
        </div>
      ) : null}

      <div className={cx('p-2 md:p-3 space-y-0.5 md:space-y-1', isCollapsed ? 'md:hidden' : 'block')}>
        <button
          onClick={() => {
            onSelectFolder(null);
            onNavigate('home');
          }}
          aria-label="Home"
          aria-current={currentView === 'home' && !activeFolderId ? 'page' : undefined}
          data-active={currentView === 'home' && !activeFolderId ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex w-full min-h-[38px] md:min-h-[44px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1.5 md:py-2 text-sm font-semibold transition-all duration-150 whitespace-nowrap',
            currentView === 'home' && !activeFolderId
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <AnimatedMenuIcon icon={Home} type="home" className={cx('h-4 w-4 shrink-0', currentView === 'home' && !activeFolderId ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]')} />
          <span className="whitespace-nowrap">Home</span>
        </button>

        <button
          onClick={() => {
            onSelectFolder(null);
            onNavigate('library');
            onCloseMobile?.();
          }}
          aria-label="Library"
          aria-current={currentView === 'library' && !activeFolderId ? 'page' : undefined}
          data-active={currentView === 'library' && !activeFolderId ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex w-full min-h-[38px] md:min-h-[44px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1.5 md:py-2 text-sm font-semibold transition-all duration-150 whitespace-nowrap',
            currentView === 'library' && !activeFolderId
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <AnimatedMenuIcon icon={Library} type="library" className={cx('h-4 w-4 shrink-0', currentView === 'library' && !activeFolderId ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]')} />
          <span className="flex-1 text-left whitespace-nowrap">Library</span>
          <AnimatedCountBadge count={decks.length} className="text-xs text-[var(--text-muted)] font-mono font-medium shrink-0">
            {decks.length} {decks.length === 1 ? 'set' : 'sets'}
          </AnimatedCountBadge>
        </button>

        {/* Canonical Review navigation item (formerly Review Queue) */}
        <button
          onClick={() => {
            onNavigate('global-srs');
            onCloseMobile?.();
          }}
          aria-label="Review"
          aria-current={currentView === 'global-srs' ? 'page' : undefined}
          data-active={currentView === 'global-srs' ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex w-full min-h-[38px] md:min-h-[44px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1.5 md:py-2 text-sm font-semibold transition-all duration-150 group whitespace-nowrap',
            currentView === 'global-srs'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <AnimatedMenuIcon icon={Brain} type="brain" className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          <span className="flex-1 text-left whitespace-nowrap">Review</span>
          {totalDueAcrossCourses > 0 ? (
            <AnimatedCountBadge count={totalDueAcrossCourses} className="flex items-center justify-center min-w-[22px] rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--accent-foreground)] shadow-sm shadow-[var(--accent-glow)] shrink-0">
              {totalDueAcrossCourses}
            </AnimatedCountBadge>
          ) : (
            <AnimatedMenuIcon icon={Check} type="check" className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          )}
        </button>

        {pausedReviewLabel && onResumeReview && (
          <div className="flex items-center gap-1 rounded-full md:rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-primary)]/25 px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-primary)]">
            <button
              type="button"
              onClick={() => {
                onResumeReview();
                onCloseMobile?.();
              }}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
              title={`Resume review: ${pausedReviewLabel}`}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Resume: {pausedReviewLabel}</span>
            </button>
            {onDismissPausedReview && (
              <button
                type="button"
                onClick={onDismissPausedReview}
                aria-label="Dismiss paused review"
                title="Dismiss paused review"
                className="p-0.5 rounded-md hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer shrink-0"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Modes & Tools Section */}
      <div className={cx('px-2 md:px-3 pt-1 pb-1.5 md:pb-2 border-t border-[var(--border-subtle)] space-y-0.5 md:space-y-1', isCollapsed ? 'md:hidden' : 'block')}>
        <button
          type="button"
          onClick={toggleModesCollapsed}
          className="menu-item-interactive px-2 py-0.5 md:py-1 min-h-[32px] md:min-h-0 flex items-center justify-between w-full text-left cursor-pointer group"
          aria-expanded={!modesCollapsed}
          aria-label="Toggle Modes and Tools section"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono group-hover:text-[var(--text-primary)] transition-colors">
            Modes &amp; Tools
          </span>
          <AnimatedMenuIcon
            icon={ChevronDown}
            type="chevron"
            className={cx(
              'h-3.5 w-3.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]',
              modesCollapsed && '-rotate-90',
            )}
          />
        </button>

        {!modesCollapsed && (
          <div className="space-y-0.5 md:space-y-1">
            <button
              type="button"
              onClick={() => {
                if (onOpenTodo) {
                  onOpenTodo();
                } else {
                  onNavigate('todo');
                }
                onCloseMobile?.();
              }}
              aria-current={currentView === 'todo' ? 'page' : undefined}
              data-active={currentView === 'todo' ? 'true' : undefined}
              className={cx(
                'menu-item-interactive flex w-full min-h-[36px] md:min-h-[40px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1 md:py-1.5 text-sm font-medium transition-all duration-150 group cursor-pointer',
                currentView === 'todo'
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent)]',
              )}
              title="To-Do List, Daily Planner & Weekly Roundup"
              aria-label="To-Do List"
            >
              <AnimatedMenuIcon icon={CheckSquare} type="todo" className="h-4 w-4 text-[var(--accent)] shrink-0" />
              <span className="flex-1 text-left whitespace-nowrap">To-Do List</span>
              {todoDueCount > 0 ? (
                <AnimatedCountBadge
                  count={todoDueCount}
                  className="flex items-center justify-center min-w-[22px] rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--accent-foreground)] shadow-sm shadow-[var(--accent-glow)] shrink-0"
                >
                  {todoDueCount}
                </AnimatedCountBadge>
              ) : (
                <span className="text-[11px] md:text-[10px] text-[var(--text-muted)] font-mono font-medium">
                  Tasks
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenMode?.('learn');
                onCloseMobile?.();
              }}
              className="menu-item-interactive flex w-full min-h-[36px] md:min-h-[40px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1 md:py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-indigo-400 group cursor-pointer"
              title="Quizlet-style Learn Mode with adaptive mastery rounds"
              aria-label="Learn Mode"
            >
              <AnimatedMenuIcon icon={GraduationCap} type="learn" className="h-4 w-4 text-indigo-400 shrink-0" />
              <span className="flex-1 text-left whitespace-nowrap">Learn Mode</span>
              <span className="text-[11px] md:text-[10px] text-[var(--text-muted)] font-mono font-medium">
                Mastery
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenMode?.('test');
                onCloseMobile?.();
              }}
              className="menu-item-interactive flex w-full min-h-[36px] md:min-h-[40px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1 md:py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-emerald-400 group cursor-pointer"
              title="Practice Exam and diagnostic testing"
              aria-label="Practice Test"
            >
              <AnimatedMenuIcon icon={ClipboardCheck} type="test" className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="flex-1 text-left whitespace-nowrap">Practice Test</span>
              <span className="text-[11px] md:text-[10px] text-[var(--text-muted)] font-mono font-medium">
                Exam
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (onOpenGames) {
                  onOpenGames();
                } else {
                  onOpenMode?.('blocks');
                }
                onCloseMobile?.();
              }}
              className="menu-item-interactive flex w-full min-h-[36px] md:min-h-[40px] items-center gap-3 rounded-full md:rounded-xl px-3 py-1 md:py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-fuchsia-400 group cursor-pointer"
              title="Games Hub (Roadster, Blocks, Match, Falling Terms, Type Rush, Bounce Match)"
              aria-label="Games"
            >
              <AnimatedMenuIcon icon={Gamepad2} type="gamepad" className="h-4 w-4 text-fuchsia-400 shrink-0" />
              <span className="flex-1 text-left whitespace-nowrap">Games</span>
              <span className="text-[11px] md:text-[10px] text-[var(--text-muted)] font-mono font-medium">
                Hub
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Dynamic Courses & Folders Section */}
      {isCollapsed ? (
        <div className="hidden md:flex flex-1 overflow-y-auto overscroll-contain py-2 px-1 space-y-1.5 flex-col items-center scrollbar-none">
          {sortedFolders.map((folder) => {
            const color = getFolderColor(folder.color);
            const isSelected = (currentView === 'home' || currentView === 'library') && activeFolderId === folder.id;
            const folderDeckCount = decks.filter((d) => d.folderId === folder.id).length;
            const isEmpty = folderDeckCount === 0;
            const initials = folder.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'FD';

            return (
              <button
                key={folder.id}
                onClick={() => {
                  onSelectFolder(folder.id);
                  onNavigate('home');
                }}
                title={`${folder.name} (${folderDeckCount} ${folderDeckCount === 1 ? 'set' : 'sets'}${isEmpty ? ' · Empty' : ''})`}
                aria-label={folder.name}
                className={cx(
                  'menu-item-interactive h-9 w-9 flex items-center justify-center rounded-xl transition',
                  isSelected
                    ? 'ring-2 ring-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                    : isEmpty
                    ? 'opacity-50 hover:opacity-100 hover:bg-[var(--bg-surface-hover)]'
                    : 'hover:bg-[var(--bg-surface-hover)]'
                )}
              >
                <span
                  className={cx(
                    'menu-icon menu-icon-folder flex h-7 w-7 items-center justify-center rounded-lg border text-[10px] font-bold font-mono tracking-tight',
                    color.text,
                    color.border,
                    color.bgSubtle
                  )}
                >
                  {initials}
                </span>
              </button>
            );
          })}

          <button
            onClick={onNewFolder}
            title="Create new course folder"
            aria-label="Create new course folder"
            className="menu-item-interactive h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] transition"
          >
            <AnimatedMenuIcon icon={Plus} type="plus" className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className={cx('flex-1 overflow-y-auto overscroll-contain px-2 md:px-3 py-1.5 md:py-2 scrollbar-thin', isCollapsed ? 'md:hidden' : 'block')}>
        <div className="flex items-center justify-between px-2 py-0.5 md:py-1 mb-0.5 md:mb-1">
          <button
            type="button"
            onClick={toggleFoldersCollapsed}
            className="menu-item-interactive min-h-[32px] md:min-h-0 flex items-center gap-1.5 text-left cursor-pointer group"
            aria-expanded={!foldersCollapsed}
            aria-label="Toggle Your Folders section"
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono group-hover:text-[var(--text-primary)] transition-colors">
              Your Folders
            </span>
            <AnimatedMenuIcon
              icon={ChevronDown}
              type="chevron"
              className={cx(
                'h-3.5 w-3.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]',
                foldersCollapsed && '-rotate-90',
              )}
            />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNewFolder();
            }}
            className="menu-item-interactive min-h-[32px] md:min-h-0 flex items-center gap-1 rounded-full md:rounded-md px-2.5 md:p-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)] transition cursor-pointer"
            title="Create new course folder"
          >
            <AnimatedMenuIcon icon={Plus} type="plus" className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {!foldersCollapsed && (
          <>
            {sortedFolders.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-2xl">
                <p>No course folders yet</p>
                <button
                  type="button"
                  onClick={onNewFolder}
                  className="menu-item-interactive min-h-[36px] md:min-h-0 px-2 mt-2 text-[var(--accent-primary)] hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <AnimatedMenuIcon icon={FolderPlus} type="folder" className="h-3.5 w-3.5" />
                  <span>Create folder</span>
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {sortedFolders.map((folder) => {
                  const color = getFolderColor(folder.color);
                  const folderDeckCount = decks.filter((d) => d.folderId === folder.id).length;
                  const isSelected = (currentView === 'home' || currentView === 'library') && activeFolderId === folder.id;
                  const isEmpty = folderDeckCount === 0;

              return (
                <div
                  key={folder.id}
                  className={cx(
                    'group/folder relative flex items-center justify-between rounded-full md:rounded-xl px-2.5 md:px-3 py-0 md:py-1.5 text-xs font-semibold transition-all duration-150',
                    isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                      : isEmpty
                      ? 'opacity-60 hover:opacity-100 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectFolder(folder.id);
                      onNavigate('home');
                      onCloseMobile?.();
                    }}
                    aria-current={isSelected ? 'page' : undefined}
                    data-active={isSelected ? 'true' : undefined}
                    className="menu-item-interactive min-h-[36px] md:min-h-0 flex items-center gap-2 md:gap-2.5 min-w-0 flex-1 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded-full md:rounded-lg"
                  >
                    <span
                      className={cx(
                        'flex h-5 w-5 md:h-6 md:w-6 shrink-0 items-center justify-center rounded-full md:rounded-lg border shadow-2xs',
                        color.text,
                        color.border,
                        color.bgSubtle,
                      )}
                    >
                      <AnimatedFolderIcon className="h-3 w-3 md:h-3.5 md:w-3.5 fill-current/20" />
                    </span>
                    <span className="truncate font-sans font-medium text-[13px]">{folder.name}</span>
                  </button>

                  <div className="flex items-center justify-end shrink-0 gap-1 ml-2">
                    <AnimatedCountBadge
                      count={folderDeckCount}
                      className="flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[11px] font-mono text-[var(--text-muted)] rounded-full md:rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] select-none pointer-events-none tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditFolder(folder);
                      }}
                      className="menu-item-interactive h-8 w-8 md:h-6 md:w-6 flex items-center justify-center rounded-full md:rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors duration-150 cursor-pointer"
                      title="Edit folder"
                      aria-label={`Edit ${folder.name}`}
                    >
                      <AnimatedMenuIcon icon={MoreVertical} type="dots" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>

      {/* Sidebar Footer */}
      {isCollapsed ? (
        <div className="hidden md:flex p-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex-col items-center gap-2.5">
          <button
            onClick={() => onNavigate('global-srs')}
            title={`${streak} day streak · Reviewed today: ${todayReviewed} ${todayReviewed === 1 ? 'card' : 'cards'} · Click to review`}
            aria-label="Daily Streak - Click to review"
            className="menu-item-interactive relative h-9 w-9 flex items-center justify-center rounded-xl bg-orange-500/10 text-orange-500 border border-orange-500/20 hover:scale-105 transition"
          >
            <AnimatedMenuIcon icon={Flame} type="flame" className="h-4 w-4 fill-current/20" />
            {streak > 0 && (
              <AnimatedCountBadge count={streak} className="absolute -bottom-1 -right-1 text-[9px] font-mono font-bold bg-orange-500 text-white rounded-full px-1 leading-none py-0.5">
                {streak}
              </AnimatedCountBadge>
            )}
          </button>
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            title={`Sync status: ${syncStatus.state}`}
            aria-label="Sync status"
            className="menu-item-interactive h-8 w-8 flex items-center justify-center rounded-lg hover:bg-[var(--bg-surface-hover)] transition"
          >
            <span
              className={cx(
                'menu-icon menu-icon-default h-2.5 w-2.5 rounded-full',
                syncStatus.state === 'synced' && 'bg-[var(--state-review)] shadow-xs',
                syncStatus.state === 'syncing' && 'bg-[var(--accent)] animate-pulse',
                syncStatus.state === 'offline' && 'bg-[var(--state-learning)]',
                syncStatus.state === 'error' && 'bg-[#9c3f23]',
                syncStatus.state === 'reconnect-needed' && 'bg-amber-500 animate-pulse'
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            title="Settings & Backups"
            aria-label="Settings & Backups"
            className="menu-item-interactive h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition"
          >
            <AnimatedMenuIcon icon={SettingsIcon} type="settings" className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className={cx('p-1.5 md:p-2 safe-bottom-padded md:pb-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]', isCollapsed ? 'md:hidden' : 'block')}>
        {/* Motivating Habit Streak Widget */}
        <div data-testid="sidebar-streak-widget" className="rounded-2xl md:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 md:p-2 shadow-xs space-y-1 md:space-y-1.5">
          <div className="flex items-center justify-between gap-1.5 md:gap-2 select-none">
            <button
              type="button"
              onClick={() => {
                setSelectedDayDate(selectedDayDate ? null : todayStr);
              }}
              className="menu-item-interactive min-h-[28px] md:min-h-0 flex items-center gap-1.5 min-w-0 flex-1 cursor-pointer group/streak hover:opacity-90 transition text-left"
              title={`${streak} ${streak === 1 ? 'day' : 'days'} streak`}
            >
              <div className="flex h-5 w-5 md:h-6 md:w-6 shrink-0 items-center justify-center rounded-full md:rounded-lg bg-orange-500/10 text-orange-500 border border-orange-500/20 shadow-xs group-hover/streak:scale-105 transition-transform">
                <AnimatedMenuIcon icon={Flame} type="flame" className="h-3 w-3 fill-current/20" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="text-xs md:text-sm font-black text-[var(--text-primary)] font-mono tabular-nums leading-none">
                    {streak}
                  </span>
                  <span className="text-[11px] md:text-xs font-semibold text-[var(--text-primary)] truncate leading-none">
                    {streak === 1 ? 'day streak' : 'days streak'}
                  </span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onNavigate('global-srs');
                onCloseMobile?.();
              }}
              className="menu-item-interactive rounded-full md:rounded-lg bg-[var(--accent-subtle)] px-2.5 md:px-2 py-0.5 text-[11px] md:text-xs font-bold text-[var(--accent-primary)] hover:opacity-85 transition shrink-0 min-h-[28px] md:min-h-[28px] flex items-center justify-center cursor-pointer"
            >
              Review streak
            </button>
          </div>

          {/* Subtitle */}
          <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-[var(--text-muted)] leading-none">
            <span>{todayReviewed >= qualifiedStreak.dailyGoal ? 'Daily goal reached' : `${todayReviewed}/${qualifiedStreak.dailyGoal} reviewed today`}</span>
            <span>
              {streak > 0 ? 'Streak active' : 'No streak'}
            </span>
          </div>

          {/* 7-Day Habit Activity Dots */}
          <div className="pt-1 border-t border-[var(--border-subtle)] flex items-center justify-between gap-0.5 md:gap-1">
            {habitDays.map((day) => {
              const isSelected = selectedDayDate === day.dateStr;
              return (
                <button
                  key={day.dateStr}
                  type="button"
                  onClick={() => setSelectedDayDate(isSelected ? null : day.dateStr)}
                  onMouseEnter={() => setSelectedDayDate(day.dateStr)}
                  className={cx(
                    'menu-item-interactive min-h-[26px] md:min-h-0 flex flex-col items-center justify-center gap-0.5 flex-1 py-0.5 rounded-full md:rounded-md transition',
                    isSelected ? 'bg-[var(--bg-surface-hover)]' : 'hover:bg-[var(--bg-surface-hover)]'
                  )}
                  title={`${day.formattedDate}: ${day.reviewed} ${day.reviewed === 1 ? 'card' : 'cards'} reviewed`}
                  aria-label={`${day.formattedDate}: ${day.reviewed} ${day.reviewed === 1 ? 'card' : 'cards'} reviewed`}
                >
                  <span className={cx('text-[9px] font-mono font-medium leading-none', isSelected ? 'text-[var(--text-primary)] font-bold' : 'text-[var(--text-muted)]')}>
                    {day.dayLabel}
                  </span>
                  <span
                    className={cx(
                      'h-2 w-2 rounded-full transition-all',
                      day.active
                        ? 'bg-amber-400 ring-2 ring-amber-400/25'
                        : 'bg-slate-300 dark:bg-white/10',
                      day.isToday && !day.active && 'ring-1 ring-amber-400/50',
                      isSelected && 'ring-2 ring-[var(--accent-primary)] scale-125',
                    )}
                  />
                </button>
              );
            })}
          </div>

          {selectedDay && (
            <div className="pt-1 border-t border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-secondary)] flex items-center justify-between">
              <span>{selectedDay.formattedDate}</span>
              <span className={selectedDay.reviewed > 0 ? 'font-bold text-amber-500' : 'text-[var(--text-muted)]'}>
                {selectedDay.reviewed} {selectedDay.reviewed === 1 ? 'card' : 'cards'} reviewed{selectedDay.covered > selectedDay.reviewed ? ` · Study activity: ${selectedDay.covered}` : ''}
              </span>
            </div>
          )}
        </div>

        {/* Drive Reconnect Banner if token expired */}
        {backupStatus.reconnectNeeded && (
          <div className="pt-2">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Drive reconnect needed
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="menu-item-interactive px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition shrink-0"
              >
                Reconnect
              </button>
            </div>
          </div>
        )}

        {/* Unified Glass Status Card: Cloud Sync & Backup Protection */}
        <div className="pt-1 md:pt-2">
          {/* Mobile Single Row Layout */}
          <div
            className={cx(
              'md:hidden rounded-full border px-2.5 py-0.5 flex items-center justify-between gap-1 text-xs transition-colors',
              syncStatus.state === 'reconnect-needed' || backupStatus.isStale || backupStatus.lastBackupStatus === 'failed'
                ? 'border-amber-500/30 bg-amber-500/5'
                : syncStatus.state === 'error'
                ? 'border-[#9c3f23]/30 bg-[#9c3f23]/5'
                : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/80 backdrop-blur-md',
            )}
          >
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="menu-item-interactive min-h-[34px] px-0.5 flex items-center gap-1 text-left truncate cursor-pointer group min-w-0"
                title="Cloud Sync Status"
              >
                <span
                  className={cx(
                    'h-2 w-2 rounded-full shrink-0',
                    syncStatus.state === 'synced' && 'bg-[var(--state-review)] shadow-xs',
                    syncStatus.state === 'syncing' && 'bg-[var(--accent)] animate-pulse',
                    syncStatus.state === 'offline' && 'bg-[var(--state-learning)]',
                    syncStatus.state === 'error' && 'bg-[#9c3f23]',
                    syncStatus.state === 'reconnect-needed' && 'bg-amber-500 animate-pulse',
                  )}
                />
                <span className="font-semibold text-[var(--text-primary)] capitalize truncate text-xs">
                  {syncStatus.state === 'reconnect-needed' ? 'Reconnect' : syncStatus.state === 'error' ? 'Error' : syncStatus.state}
                </span>
              </button>

              <span className="text-[var(--text-muted)] text-xs shrink-0">·</span>

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="menu-item-interactive min-h-[34px] px-0.5 flex items-center gap-1 text-left truncate cursor-pointer group min-w-0"
                title="Backup Protection Status"
              >
                <span
                  className={cx(
                    'h-2 w-2 rounded-full shrink-0',
                    backupStatus.isStale || backupStatus.lastBackupStatus === 'failed'
                      ? 'bg-amber-500 shadow-xs'
                      : backupStatus.lastBackupStatus === 'in-progress'
                      ? 'bg-[var(--accent)] animate-pulse'
                      : 'bg-[var(--state-review)] shadow-xs',
                  )}
                />
                <span className="font-semibold text-[var(--text-primary)] truncate text-xs">
                  {backupStatus.lastBackupStatus === 'failed' || backupStatus.isStale ? 'Warning' : 'Protected'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {syncStatus.state === 'reconnect-needed' ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic('medium');
                    if (isDriveConnected()) {
                      void backUpToDriveNow();
                    } else {
                      setAccountModalOpen(true);
                    }
                  }}
                  className="menu-item-interactive min-h-[34px] px-2.5 text-xs font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-full transition cursor-pointer"
                >
                  Reconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!syncAdapter.getAuthToken()) {
                      setAccountModalOpen(true);
                    } else {
                      syncAdapter.syncNow();
                    }
                  }}
                  disabled={syncStatus.state === 'syncing'}
                  className="menu-item-interactive h-8 w-8 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition disabled:opacity-40 cursor-pointer"
                  title={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                  aria-label={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                >
                  <AnimatedMenuIcon icon={RefreshCw} type="sync" className={cx('h-3.5 w-3.5', syncStatus.state === 'syncing' && 'animate-spin')} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="menu-item-interactive h-8 w-8 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                title="Settings & Backups"
                aria-label="Settings & Backups"
              >
                <AnimatedMenuIcon icon={SettingsIcon} type="settings" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Desktop Stacked Layout */}
          <div className={cx(
            'hidden md:block rounded-xl border p-1 divide-y divide-[var(--border-subtle)]/60 transition-colors',
            (syncStatus.state === 'reconnect-needed' || backupStatus.isStale || backupStatus.lastBackupStatus === 'failed')
              ? 'border-amber-500/30 bg-amber-500/5'
              : syncStatus.state === 'error'
              ? 'border-[#9c3f23]/30 bg-[#9c3f23]/5'
              : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/80 backdrop-blur-md'
          )}>
            {/* Row 1: Cloud Sync */}
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[var(--surface-elevated)]/50 transition-colors">
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="menu-item-interactive flex items-center gap-2 text-left flex-1 min-w-0 group"
                title="Cloud Sync Status - Click to manage account"
              >
                <span
                  className={cx(
                    'menu-icon menu-icon-default h-2 w-2 rounded-full shrink-0 transition-colors',
                    syncStatus.state === 'synced' && 'bg-[var(--state-review)] shadow-xs',
                    syncStatus.state === 'syncing' && 'bg-[var(--accent)] animate-pulse',
                    syncStatus.state === 'offline' && 'bg-[var(--state-learning)]',
                    syncStatus.state === 'error' && 'bg-[#9c3f23]',
                    syncStatus.state === 'reconnect-needed' && 'bg-amber-500 animate-pulse',
                  )}
                />
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="text-xs font-semibold text-[var(--text-primary)] capitalize shrink-0">
                    {syncStatus.state === 'reconnect-needed' ? 'Reconnect needed' : syncStatus.state === 'error' ? 'Sync error' : syncStatus.state}
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)] font-mono truncate">
                    {syncStatus.lastSyncedAt
                      ? `· ${formatLastSync(syncStatus.lastSyncedAt.toString())}`
                      : syncStatus.state === 'reconnect-needed'
                      ? '· 1-tap'
                      : syncStatus.state === 'offline'
                      ? '· Local'
                      : syncStatus.state === 'error'
                      ? '· Retry'
                      : '· Cloud'}
                  </span>
                </div>
              </button>

              {syncStatus.state === 'reconnect-needed' ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic('medium');
                    if (isDriveConnected()) {
                      void backUpToDriveNow();
                    } else {
                      setAccountModalOpen(true);
                    }
                  }}
                  className="menu-item-interactive px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition shrink-0 cursor-pointer"
                >
                  Reconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!syncAdapter.getAuthToken()) {
                      setAccountModalOpen(true);
                    } else {
                      syncAdapter.syncNow();
                    }
                  }}
                  disabled={syncStatus.state === 'syncing'}
                  className="menu-item-interactive h-7 w-7 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition disabled:opacity-40 shrink-0 cursor-pointer"
                  title={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                  aria-label={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                >
                  <AnimatedMenuIcon icon={RefreshCw} type="sync" className={cx('h-3.5 w-3.5', syncStatus.state === 'syncing' && 'animate-spin')} />
                </button>
              )}
            </div>

            {/* Row 2: Backup Protection */}
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[var(--surface-elevated)]/50 transition-colors">
              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="menu-item-interactive flex items-center gap-2 text-left flex-1 min-w-0 group"
                title="Backup status - Click to open Settings"
              >
                <span
                  className={cx(
                    'menu-icon menu-icon-default h-2 w-2 rounded-full shrink-0 transition-colors',
                    (backupStatus.isStale || backupStatus.lastBackupStatus === 'failed')
                      ? 'bg-amber-500 shadow-xs shadow-amber-500/50'
                      : backupStatus.lastBackupStatus === 'in-progress'
                      ? 'bg-[var(--accent)] animate-pulse'
                      : 'bg-[var(--state-review)] shadow-xs'
                  )}
                />
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="text-xs font-semibold text-[var(--text-primary)] shrink-0">
                    {backupStatus.lastBackupStatus === 'failed' || backupStatus.isStale
                      ? 'Backup warning'
                      : 'Protected'}
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)] font-mono truncate">
                    {backupStatus.lastBackupStatus === 'failed'
                      ? '· Failed'
                      : backupStatus.isStale
                      ? '· Stale'
                      : `· ${formatBackupTime(backupStatus.lastBackupAt)}`}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="menu-item-interactive h-7 w-7 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition shrink-0 cursor-pointer"
                title="Backup Settings"
                aria-label="Backup Settings"
              >
                <AnimatedMenuIcon icon={SettingsIcon} type="settings" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {accountModalOpen && (
        <AccountModal
          open={accountModalOpen}
          onClose={() => setAccountModalOpen(false)}
        />
      )}

      {settingsModalOpen && (
        <SettingsModal
          open={settingsModalOpen}
          onClose={() => setSettingsModalOpen(false)}
        />
      )}
    </aside>
  );
}
