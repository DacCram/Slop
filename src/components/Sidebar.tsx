import { useState, useMemo, useEffect } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ClipboardCheck,
  Flame,
  Folder,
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
  Settings as SettingsIcon,
  ShieldAlert,
  X,
} from 'lucide-react';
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
import { SettingsModal } from './SettingsModal';
import { BrandLogo } from './BrandLogo';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface SidebarProps {
  decks: Deck[];
  folders: FolderType[];
  currentView: 'home' | 'library' | 'global-srs' | 'deck' | 'stats';
  activeFolderId: string | null;
  onNavigate: (view: 'home' | 'library' | 'global-srs' | 'stats') => void;
  onSelectFolder: (folderId: string | null) => void;
  onNewFolder: () => void;
  onEditFolder: (folder: FolderType) => void;
  onDropFileToFolder?: (file: File, folderId: string) => void;
  onCombineSets?: () => void;
  onOpenMode?: (mode: 'learn' | 'test' | 'blocks') => void;
  onOpenGames?: () => void;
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

  const todayQueueCleared = totalDueAcrossCourses === 0 && (coveredStatsDays[todayStr] || 0) > 0;
  const qualifiedStreak = useMemo(
    () => calculateQualifiedStreak(coveredStatsDays, todayStr, { todayQueueCleared }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coveredStatsDays, todayStr, todayQueueCleared, streakNonce],
  );
  const streak = qualifiedStreak.streak;

  const todayCovered = coveredStatsDays[todayStr] || 0;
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

  return (
    <aside
      className={cx(
        'shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none transition-[width,transform] duration-200',
        'fixed inset-y-0 left-0 z-50 md:static md:translate-x-0',
        mobileOpen ? 'w-64 translate-x-0 shadow-2xl' : '-translate-x-full md:translate-x-0',
        isCollapsed ? 'md:w-[68px]' : 'md:w-64',
      )}
    >
      {/* Brand Header */}
      {isCollapsed ? (
        <div
          className="min-h-[3.5rem] hidden md:flex flex-col items-center justify-center border-b border-[var(--border-subtle)] py-2 gap-1.5"
          style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
        >
          <button
            onClick={() => {
              onSelectFolder(null);
              onNavigate('home');
            }}
            title="Slopcards Home"
            aria-label="Slopcards Home"
            className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-b from-white/[0.08] to-transparent border border-white/20 shadow-xs hover:scale-105 transition"
          >
            <BrandLogo size={20} />
          </button>
          <button
            onClick={toggleCollapsed}
            className="h-7 w-7 flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition"
            title="Expand sidebar (Ctrl+\ or [)"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div
        className={cx(
          'min-h-[3.5rem] flex items-center justify-between px-4 border-b border-[var(--border-subtle)] gap-2 md:!pt-0',
          isCollapsed ? 'md:hidden' : 'flex'
        )}
        style={{ paddingTop: 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 0.5rem)' }}
      >
        <button
          onClick={() => {
            onSelectFolder(null);
            onNavigate('home');
            onCloseMobile?.();
          }}
          className="group flex items-center gap-2.5 text-left min-w-0 flex-1 outline-none"
        >
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.12] border border-white/20 shadow-xs transition-transform duration-200 group-hover:scale-105">
            <BrandLogo size={22} />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] font-sans">
              Slopcards
            </span>
          </div>
        </button>

        <button
          onClick={toggleCollapsed}
          className="hidden md:flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition shrink-0"
          title="Collapse sidebar (Ctrl+\ or [)"
          aria-label="Collapse sidebar"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>

        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition shrink-0"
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
              'h-10 w-10 flex items-center justify-center rounded-xl transition-all',
              currentView === 'home' && !activeFolderId
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <Home className="h-4 w-4" />
          </button>

          <button
            onClick={() => {
              onSelectFolder(null);
              onNavigate('library');
            }}
            title={`Library (${decks.length} ${decks.length === 1 ? 'set' : 'sets'})`}
            aria-label="Library"
            className={cx(
              'h-10 w-10 flex items-center justify-center rounded-xl transition-all',
              currentView === 'library' && !activeFolderId
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <Library className="h-4 w-4" />
          </button>

          <button
            onClick={() => onNavigate('global-srs')}
            title={`Review Queue (${totalDueAcrossCourses} due)`}
            aria-label="Review Queue"
            className={cx(
              'h-10 w-10 relative flex items-center justify-center rounded-xl transition-all',
              currentView === 'global-srs'
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <Brain className="h-4 w-4 text-[var(--accent-primary)]" />
            {totalDueAcrossCourses > 0 ? (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[9px] font-bold text-[var(--accent-foreground)] shadow-xs">
                {totalDueAcrossCourses > 99 ? '99+' : totalDueAcrossCourses}
              </span>
            ) : (
              <Check className="absolute -top-1 -right-1 h-3.5 w-3.5 text-emerald-500 bg-[var(--bg-sidebar)] rounded-full" />
            )}
          </button>

          <div className="w-6 h-[1px] bg-[var(--border-subtle)] my-1 shrink-0" />

          {/* Modes & Tools Shortcuts (Collapsed) */}
          <button
            onClick={() => onOpenMode?.('learn')}
            title="Learn Mode (Adaptive mastery)"
            aria-label="Learn Mode"
            className="h-9 w-9 flex items-center justify-center rounded-xl text-indigo-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <GraduationCap className="h-4 w-4" />
          </button>

          <button
            onClick={() => onOpenMode?.('test')}
            title="Practice Exam and Test Mode"
            aria-label="Practice Test"
            className="h-9 w-9 flex items-center justify-center rounded-xl text-emerald-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <ClipboardCheck className="h-4 w-4" />
          </button>

          <button
            onClick={() => {
              if (onOpenGames) onOpenGames();
              else onOpenMode?.('blocks');
            }}
            title="Games Hub (Roadster, Blocks, Match, Falling Terms)"
            aria-label="Games"
            className="h-9 w-9 flex items-center justify-center rounded-xl text-fuchsia-400 hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <Gamepad2 className="h-4 w-4" />
          </button>

          <div className="w-6 h-[1px] bg-[var(--border-subtle)] my-1 shrink-0" />
        </div>
      ) : null}

      <div className={cx('p-3 space-y-1', isCollapsed ? 'md:hidden' : 'block')}>
        <button
          onClick={() => {
            onSelectFolder(null);
            onNavigate('home');
          }}
          className={cx(
            'flex w-full min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-150 whitespace-nowrap',
            currentView === 'home' && !activeFolderId
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Home className={cx('h-4 w-4 shrink-0', currentView === 'home' && !activeFolderId ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]')} />
          <span className="whitespace-nowrap">Home</span>
        </button>

        <button
          onClick={() => {
            onSelectFolder(null);
            onNavigate('library');
            onCloseMobile?.();
          }}
          className={cx(
            'flex w-full min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-150 whitespace-nowrap',
            currentView === 'library' && !activeFolderId
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Library className={cx('h-4 w-4 shrink-0', currentView === 'library' && !activeFolderId ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]')} />
          <span className="flex-1 text-left whitespace-nowrap">Library</span>
          <span className="text-xs text-[var(--text-muted)] font-mono font-medium shrink-0">
            {decks.length} {decks.length === 1 ? 'set' : 'sets'}
          </span>
        </button>

        <button
          onClick={() => {
            onNavigate('global-srs');
            onCloseMobile?.();
          }}
          className={cx(
            'flex w-full min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all duration-150 group whitespace-nowrap',
            currentView === 'global-srs'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
          )}
        >
          <Brain className="h-4 w-4 text-[var(--accent-primary)] group-hover:scale-110 transition-transform shrink-0" />
          <span className="flex-1 text-left whitespace-nowrap">Review Queue</span>
          {totalDueAcrossCourses > 0 ? (
            <span className="flex items-center justify-center rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-foreground)] shadow-sm shadow-[var(--accent-glow)] shrink-0">
              {totalDueAcrossCourses}
            </span>
          ) : (
            <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          )}
        </button>
      </div>

      {/* Modes & Tools Section */}
      <div className={cx('px-3 pt-1 pb-2 border-t border-[var(--border-subtle)] space-y-1', isCollapsed ? 'md:hidden' : 'block')}>
        <button
          type="button"
          onClick={toggleModesCollapsed}
          className="px-2 py-1 flex items-center justify-between w-full text-left cursor-pointer group"
          aria-expanded={!modesCollapsed}
          aria-label="Toggle Modes and Tools section"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono group-hover:text-[var(--text-primary)] transition-colors">
            Modes &amp; Tools
          </span>
          <ChevronDown
            className={cx(
              'h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 group-hover:text-[var(--text-primary)]',
              modesCollapsed && '-rotate-90',
            )}
          />
        </button>

        {!modesCollapsed && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onOpenMode?.('learn');
                onCloseMobile?.();
              }}
              className="flex w-full min-h-[40px] items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-indigo-400 group cursor-pointer"
              title="Quizlet-style Learn Mode with adaptive mastery rounds"
              aria-label="Learn Mode"
            >
              <GraduationCap className="h-4 w-4 text-indigo-400 shrink-0 group-hover:scale-110 transition-transform" />
              <span className="flex-1 text-left whitespace-nowrap">Learn Mode</span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono font-medium">
                Mastery
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenMode?.('test');
                onCloseMobile?.();
              }}
              className="flex w-full min-h-[40px] items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-emerald-400 group cursor-pointer"
              title="Practice Exam and diagnostic testing"
              aria-label="Practice Test"
            >
              <ClipboardCheck className="h-4 w-4 text-emerald-400 shrink-0 group-hover:scale-110 transition-transform" />
              <span className="flex-1 text-left whitespace-nowrap">Practice Test</span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono font-medium">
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
              className="flex w-full min-h-[40px] items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium transition-all duration-150 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-fuchsia-400 group cursor-pointer"
              title="Games Hub (Roadster, Blocks, Match, Falling Terms)"
              aria-label="Games"
            >
              <Gamepad2 className="h-4 w-4 text-fuchsia-400 shrink-0 group-hover:scale-110 transition-transform" />
              <span className="flex-1 text-left whitespace-nowrap">Games</span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono font-medium">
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
            const isSelected = activeFolderId === folder.id;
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
                  'h-9 w-9 flex items-center justify-center rounded-xl transition',
                  isSelected
                    ? 'ring-2 ring-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                    : isEmpty
                    ? 'opacity-50 hover:opacity-100 hover:bg-[var(--bg-surface-hover)]'
                    : 'hover:bg-[var(--bg-surface-hover)]'
                )}
              >
                <span
                  className={cx(
                    'flex h-7 w-7 items-center justify-center rounded-lg border text-[10px] font-bold font-mono tracking-tight',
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
            className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface-hover)] transition"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className={cx('flex-1 overflow-y-auto overscroll-contain px-3 py-2 scrollbar-thin', isCollapsed ? 'md:hidden' : 'block')}>
        <div className="flex items-center justify-between px-2 py-1 mb-1">
          <button
            type="button"
            onClick={toggleFoldersCollapsed}
            className="flex items-center gap-1.5 text-left cursor-pointer group"
            aria-expanded={!foldersCollapsed}
            aria-label="Toggle Your Folders section"
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono group-hover:text-[var(--text-primary)] transition-colors">
              Your Folders
            </span>
            <ChevronDown
              className={cx(
                'h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 group-hover:text-[var(--text-primary)]',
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
            className="flex items-center gap-1 rounded-md p-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)] transition cursor-pointer"
            title="Create new course folder"
          >
            <Plus className="h-3.5 w-3.5" />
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
                  className="mt-2 text-[var(--accent-primary)] hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Create folder</span>
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {sortedFolders.map((folder) => {
                  const color = getFolderColor(folder.color);
                  const folderDeckCount = decks.filter((d) => d.folderId === folder.id).length;
                  const isSelected = activeFolderId === folder.id;
                  const isEmpty = folderDeckCount === 0;

              return (
                <div
                  key={folder.id}
                  className={cx(
                    'group/folder relative flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-all duration-150',
                    isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                      : isEmpty
                      ? 'opacity-60 hover:opacity-100 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <button
                    onClick={() => {
                      onSelectFolder(folder.id);
                      onNavigate('home');
                      onCloseMobile?.();
                    }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <span
                      className={cx(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border shadow-2xs',
                        color.text,
                        color.border,
                        color.bgSubtle,
                      )}
                    >
                      <Folder className="h-3.5 w-3.5 fill-current/20" />
                    </span>
                    <span className="truncate font-sans font-medium text-[13px]">{folder.name}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-mono text-[var(--text-muted)] px-1.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                      {folderDeckCount}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditFolder(folder);
                      }}
                      className="opacity-0 group-hover/folder:opacity-100 p-1 hover:text-[var(--accent-primary)] text-[var(--text-muted)] transition"
                      title="Edit folder"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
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
            title={`${streak} day streak · Covered today: ${todayReviewed} ${todayReviewed === 1 ? 'card' : 'cards'} · Click to review`}
            aria-label="Daily Streak - Click to review"
            className="relative h-9 w-9 flex items-center justify-center rounded-xl bg-orange-500/10 text-orange-500 border border-orange-500/20 hover:scale-105 transition"
          >
            <Flame className="h-4 w-4 fill-current/20" />
            {streak > 0 && (
              <span className="absolute -bottom-1 -right-1 text-[9px] font-mono font-bold bg-orange-500 text-white rounded-full px-1 leading-none py-0.5">
                {streak}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            title={`Sync status: ${syncStatus.state}`}
            aria-label="Sync status"
            className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-[var(--bg-surface-hover)] transition"
          >
            <span
              className={cx(
                'h-2.5 w-2.5 rounded-full',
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
            className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition"
          >
            <SettingsIcon className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className={cx('p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]', isCollapsed ? 'md:hidden' : 'block')}>
        {/* Motivating Habit Streak Widget */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-xs space-y-2.5 max-md:p-2.5 max-md:space-y-1.5">
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              onNavigate('global-srs');
              onCloseMobile?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNavigate('global-srs');
                onCloseMobile?.();
              }
            }}
            className="flex items-center justify-between cursor-pointer group/streak hover:opacity-90 transition select-none"
            title="Click to start global review"
          >
            <div className="flex items-center gap-2 md:gap-2.5 min-w-0 flex-1">
              <div className="flex h-7 w-7 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg bg-orange-500/10 text-orange-500 border border-orange-500/20 shadow-xs group-hover/streak:scale-105 transition-transform">
                <Flame className="h-3.5 w-3.5 md:h-4 md:w-4 fill-current/20" />
              </div>
              <div className="min-w-0 flex-1">
                {/* Mobile single compact row */}
                <div className="md:hidden flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] truncate">
                  <span className="font-black font-mono tabular-nums">{streak}</span>
                  <span>{streak === 1 ? 'day streak ·' : 'days streak ·'}</span>
                  <span className="text-[var(--text-muted)] font-mono font-normal">
                    {todayCovered > 0 ? `${todayCovered} today` : '0 today'}
                  </span>
                </div>
                {/* Desktop two lines */}
                <div className="hidden md:block">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-black text-[var(--text-primary)] font-mono tabular-nums">
                      {streak}
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {streak === 1 ? 'day streak' : 'days streak'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono">
                    {todayCovered > 0 ? `Covered today: ${todayCovered} ${todayCovered === 1 ? 'card' : 'cards'}` : 'No cards covered yet today'}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate('global-srs');
                onCloseMobile?.();
              }}
              className="rounded-lg bg-[var(--accent-subtle)] px-2.5 py-1 text-xs font-bold text-[var(--accent-primary)] hover:opacity-85 transition shrink-0 h-7 flex items-center"
            >
              Review
            </button>
          </div>

          {/* Streak Hygiene Status: At-Risk Badge & Weekly Freeze Indicator */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap text-[10px] font-mono">
            {qualifiedStreak.streakAtRisk ? (
              <span
                data-testid="sidebar-streak-at-risk-badge"
                className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 font-bold text-amber-400"
              >
                <span>Streak at risk</span>
              </span>
            ) : (
              <span className="text-[var(--text-muted)]">
                {qualifiedStreak.todayQualified ? 'Streak qualified today' : `Goal: ${qualifiedStreak.dailyGoal}/d`}
              </span>
            )}
            <span
              data-testid="sidebar-streak-freeze-indicator"
              className={cx(
                'inline-flex items-center rounded border px-1.5 py-0.5 font-semibold',
                qualifiedStreak.freezesAvailable > 0
                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-400'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]',
              )}
              title="Weekly streak freeze availability (1 per ISO week)"
            >
              {qualifiedStreak.freezesAvailable}/1 freeze
            </span>
          </div>

          {/* 7-Day Habit Activity Dots */}
          <div className="pt-1.5 md:pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1 max-md:pt-1">
            {habitDays.map((day) => {
              const isSelected = selectedDayDate === day.dateStr;
              return (
                <button
                  key={day.dateStr}
                  type="button"
                  onClick={() => setSelectedDayDate(isSelected ? null : day.dateStr)}
                  onMouseEnter={() => setSelectedDayDate(day.dateStr)}
                  className={cx(
                    'flex flex-col items-center gap-1 flex-1 py-1 rounded-md transition max-md:py-0.5',
                    isSelected ? 'bg-[var(--bg-surface-hover)]' : 'hover:bg-[var(--bg-surface-hover)]'
                  )}
                  title={`${day.formattedDate}: ${day.covered} ${day.covered === 1 ? 'card' : 'cards'} covered (${day.reviewed} ${day.reviewed === 1 ? 'card' : 'cards'} reviewed)`}
                  aria-label={`${day.formattedDate}: ${day.covered} ${day.covered === 1 ? 'card' : 'cards'} covered (${day.reviewed} ${day.reviewed === 1 ? 'card' : 'cards'} reviewed)`}
                >
                  <span className={cx('text-[9px] font-mono font-medium', isSelected ? 'text-[var(--text-primary)] font-bold' : 'text-[var(--text-muted)]')}>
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
            <div className="pt-1.5 border-t border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] flex items-center justify-between">
              <span>{selectedDay.formattedDate}</span>
              <span className={selectedDay.covered > 0 ? 'font-bold text-amber-500' : 'text-[var(--text-muted)]'}>
                {selectedDay.covered > 0 ? `${selectedDay.covered} ${selectedDay.covered === 1 ? 'card' : 'cards'} covered` : '0 cards covered'}
                <span className="text-[var(--text-tertiary)] font-normal"> (${selectedDay.reviewed} ${selectedDay.reviewed === 1 ? 'card' : 'cards'} reviewed)</span>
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
                onClick={() => setSettingsModalOpen(true)}
                className="px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition shrink-0"
              >
                Reconnect
              </button>
            </div>
          </div>
        )}

        {/* Unified Glass Status Card: Cloud Sync & Backup Protection */}
        <div className="pt-2">
          {/* Mobile Single Row Layout */}
          <div
            className={cx(
              'md:hidden rounded-xl border px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-xs transition-colors',
              syncStatus.state === 'reconnect-needed' || backupStatus.isStale || backupStatus.lastBackupStatus === 'failed'
                ? 'border-amber-500/30 bg-amber-500/5'
                : syncStatus.state === 'error'
                ? 'border-[#9c3f23]/30 bg-[#9c3f23]/5'
                : 'border-[var(--border-subtle)] bg-[var(--surface-card)]/80 backdrop-blur-md',
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="flex items-center gap-1.5 text-left truncate cursor-pointer group"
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
                <span className="font-semibold text-[var(--text-primary)] capitalize truncate text-[11px]">
                  {syncStatus.state === 'reconnect-needed' ? 'Reconnect' : syncStatus.state === 'error' ? 'Error' : syncStatus.state}
                </span>
              </button>

              <span className="text-[var(--text-muted)] text-[10px]">·</span>

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="flex items-center gap-1.5 text-left truncate cursor-pointer group"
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
                <span className="font-semibold text-[var(--text-primary)] truncate text-[11px]">
                  {backupStatus.lastBackupStatus === 'failed' || backupStatus.isStale ? 'Warning' : 'Protected'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {syncStatus.state === 'reconnect-needed' ? (
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(true)}
                  className="px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition cursor-pointer"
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
                  className="h-6 w-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition disabled:opacity-40 cursor-pointer"
                  title={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                  aria-label={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                >
                  <RefreshCw className={cx('h-3 w-3', syncStatus.state === 'syncing' && 'animate-spin')} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="h-6 w-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition cursor-pointer"
                title="Settings & Backups"
                aria-label="Settings & Backups"
              >
                <SettingsIcon className="h-3 w-3" />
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
                className="flex items-center gap-2 text-left flex-1 min-w-0 group"
                title="Cloud Sync Status - Click to manage account"
              >
                <span
                  className={cx(
                    'h-2 w-2 rounded-full shrink-0 transition-colors',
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
                  onClick={() => setAccountModalOpen(true)}
                  className="px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition shrink-0 cursor-pointer"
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
                  className="h-7 w-7 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition disabled:opacity-40 shrink-0 cursor-pointer"
                  title={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                  aria-label={syncAdapter.getAuthToken() ? "Sync now" : "Connect cloud account"}
                >
                  <RefreshCw className={cx('h-3.5 w-3.5', syncStatus.state === 'syncing' && 'animate-spin')} />
                </button>
              )}
            </div>

            {/* Row 2: Backup Protection */}
            <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[var(--surface-elevated)]/50 transition-colors">
              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="flex items-center gap-2 text-left flex-1 min-w-0 group"
                title="Backup status - Click to open Settings"
              >
                <span
                  className={cx(
                    'h-2 w-2 rounded-full shrink-0 transition-colors',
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
                className="h-7 w-7 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition shrink-0"
                title="Backup Settings"
                aria-label="Backup Settings"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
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
