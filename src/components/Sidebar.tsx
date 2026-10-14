import { useState, useMemo, useEffect } from 'react';
import {
  Brain,
  Check,
  Flame,
  Folder,
  FolderCheck,
  FolderPlus,
  FolderSync,
  Home,
  Library,
  MoreVertical,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Deck, Folder as FolderType } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import {
  clearStoredDirectoryHandle,
  getStoredDirectoryHandle,
  isFileSystemAccessSupported,
  saveDirectoryHandle,
  syncWatchedDirectory,
} from '../lib/fsSync';
import { cx } from '../lib/util';
import { readSetting } from '../lib/repo';
import { getQueueCounts } from '../lib/counts';
import { srsToday, addDays } from '../lib/date';
import { calculateStreak } from '../lib/stats';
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
  onDropFileToFolder: (file: File, folderId: string) => void;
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
  onDropFileToFolder,
  statsDays,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  useBodyScrollLock(Boolean(mobileOpen));
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const store = useStore();
  const toast = useToast();
  const [watchedFolder, setWatchedFolder] = useState<string | null>(() => readSetting('recall.fs.folder_name'));
  const [lastSync, setLastSync] = useState<string | null>(() => readSetting('recall.fs.last_sync'));
  const [isSyncing, setIsSyncing] = useState(false);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const syncAdapter = useMemo(() => getSyncAdapter(), []);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>(() => syncAdapter.getStatus());
  const backupManager = useMemo(() => getBackupManager(), []);
  const [backupStatus, setBackupStatus] = useState<BackupStatus>(() => backupManager.getStatus());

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

  useEffect(() => {
    let mounted = true;
    getStoredDirectoryHandle().then((handle) => {
      if (mounted && handle) {
        setWatchedFolder(handle.name);
        setLastSync(readSetting('recall.fs.last_sync'));
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSelectAndSync = async () => {
    if (!isFileSystemAccessSupported()) {
      toast.push('File System Access API is not supported in this browser. Please use Chrome or Edge.');
      return;
    }

    try {
      setIsSyncing(true);
      // @ts-expect-error File System Access API
      const handle: FileSystemDirectoryHandle = await window.showDirectoryPicker({ mode: 'read' });
      await saveDirectoryHandle(handle);
      setWatchedFolder(handle.name);

      const res = await syncWatchedDirectory(handle, store);
      const nowTs = Date.now().toString();
      setLastSync(nowTs);

      if (res.syncedFiles === 0) {
        toast.push(`No .csv files found in "${handle.name}".`);
      } else {
        toast.push(`Synced ${res.syncedFiles} CSV files: ${res.createdDecks} new decks, ${res.updatedDecks} updated!`);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        toast.push(`Folder sync failed: ${err.message}`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncNow = async () => {
    if (!isFileSystemAccessSupported()) {
      toast.push('File System Access API is not supported in this browser.');
      return;
    }

    try {
      setIsSyncing(true);
      const handle = await getStoredDirectoryHandle();
      if (!handle) {
        await handleSelectAndSync();
        return;
      }

      const res = await syncWatchedDirectory(handle, store);
      const nowTs = Date.now().toString();
      setLastSync(nowTs);

      if (res.syncedFiles === 0) {
        toast.push(`No .csv files found in "${handle.name}".`);
      } else {
        toast.push(`Synced ${res.syncedFiles} CSV files: ${res.createdDecks} new decks, ${res.updatedDecks} updated!`);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        toast.push(`Sync failed: ${err.message}`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnect = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await clearStoredDirectoryHandle();
    setWatchedFolder(null);
    setLastSync(null);
    toast.push('Disconnected watched folder');
  };

  const now = Date.now();
  const totalDueAcrossCourses = useMemo(() => {
    return getQueueCounts(decks, folders, now).totalDue;
  }, [decks, folders, now]);

  const streak = useMemo(() => calculateStreak(statsDays), [statsDays]);

  const todayStr = srsToday(now);
  const todayReviewed = statsDays[todayStr] || 0;

  const habitDays = useMemo(() => {
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const dStr = addDays(todayStr, -i);
      const count = statsDays[dStr] || 0;
      const [y, m, d] = dStr.split('-').map(Number);
      const dateObj = new Date(y, (m || 1) - 1, d || 1);
      const dayLabel = dateObj.toLocaleDateString('en-US', { weekday: 'narrow' });
      list.push({
        dateStr: dStr,
        count,
        dayLabel,
        isToday: i === 0,
        active: count > 0,
      });
    }
    return list;
  }, [statsDays, todayStr]);

  const handleDragOver = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragOverFolderId !== folderId) {
      setDragOverFolderId(folderId);
    }
  };

  const handleDragLeave = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragOverFolderId === folderId) {
      setDragOverFolderId(null);
    }
  };

  const handleDrop = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropFileToFolder(file, folderId);
    }
  };

  return (
    <aside
      className={cx(
        'w-64 shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none transition-all duration-200',
        'fixed inset-y-0 left-0 z-50 md:static md:translate-x-0',
        mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full md:translate-x-0',
      )}
    >
      {/* Brand Header */}
      <div
        className="min-h-[3.5rem] flex items-center justify-between px-4 border-b border-[var(--border-subtle)] gap-2 md:!pt-0"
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
              Recall
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-mono font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_#10b981]" />
              <span>Local-first</span>
            </span>
          </div>
        </button>

        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Primary Navigation */}
      <div className="p-3 space-y-1">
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
            {decks.length} sets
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

      {/* Dynamic Courses & Folders Section */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-2 scrollbar-thin">
        <div className="flex items-center justify-between px-2 py-1.5 mb-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Your Folders
          </span>
          <button
            onClick={onNewFolder}
            className="flex items-center gap-1 rounded-md p-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)] transition"
            title="Create new course folder"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {folders.length === 0 ? (
          <div className="px-2 py-4 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-2xl">
            <p>No course folders yet</p>
            <button
              onClick={onNewFolder}
              className="mt-2 text-[var(--accent-primary)] hover:underline font-medium inline-flex items-center gap-1"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Create folder</span>
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {folders.map((folder) => {
              const color = getFolderColor(folder.color);
              const folderDeckCount = decks.filter((d) => d.folderId === folder.id).length;
              const isSelected = activeFolderId === folder.id;
              const isDragOver = dragOverFolderId === folder.id;

              return (
                <div
                  key={folder.id}
                  onDragOver={(e) => handleDragOver(e, folder.id)}
                  onDragLeave={(e) => handleDragLeave(e, folder.id)}
                  onDrop={(e) => handleDrop(e, folder.id)}
                  className={cx(
                    'group/folder relative flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-all duration-150',
                    isDragOver
                      ? 'border-2 border-dashed border-[var(--accent-primary)] bg-[var(--accent-subtle)] scale-[1.02]'
                      : isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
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

                  {isDragOver && (
                    <div className="absolute inset-0 pointer-events-none rounded-xl flex items-center justify-center bg-[var(--accent-primary)] text-[var(--accent-foreground)] font-bold text-[11px]">
                      Drop CSV to import into {folder.name}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Watched Folder Sync Section (Desktop only - File System Access API) */}
        <div className="hidden md:block mt-3 pt-3 border-t border-[var(--border-subtle)]">
          {watchedFolder ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 shadow-xs space-y-2">
              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
                      <FolderCheck className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate font-sans font-bold text-xs text-[var(--text-primary)]">
                      {watchedFolder}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--text-muted)] font-mono truncate">
                    {lastSync ? `Synced ${formatLastSync(lastSync)}` : 'Ready to sync'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="p-1 text-[var(--text-muted)] hover:text-rose-500 rounded transition"
                  title="Disconnect watched folder"
                  aria-label="Disconnect watched folder"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleSyncNow}
                disabled={isSyncing}
                className="w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-subtle)] py-2 text-xs font-bold text-[var(--accent-primary)] hover:opacity-85 transition disabled:opacity-50"
              >
                <RefreshCw className={cx('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleSelectAndSync}
              disabled={isSyncing}
              className="group flex w-full min-h-[44px] items-center justify-between rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs font-semibold text-[var(--text-muted)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-primary)] transition duration-150"
              title="Watch a local folder to auto-sync Gemini CSV exports"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FolderSync className="h-4 w-4 shrink-0 text-[var(--accent-primary)] group-hover:scale-110 transition-transform" />
                <div className="text-left min-w-0">
                  <p className="truncate font-sans font-bold text-[12px] text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                    Sync Folder
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)] truncate">
                    Watch local CSV exports
                  </p>
                </div>
              </div>

              <span className="shrink-0 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-primary)]">
                Live
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Sidebar Footer: Motivating Habit Streak Widget */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/10 text-orange-500 border border-orange-500/20 shadow-xs">
                <Flame className="h-4 w-4 fill-current/20" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-black text-[var(--text-primary)] font-mono tabular-nums">
                    {streak}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {streak === 1 ? 'day streak' : 'day streak'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] font-mono">
                  {todayReviewed > 0 ? `${todayReviewed} reviewed today` : 'No reviews yet today'}
                </p>
              </div>
            </div>

            <button
              onClick={() => {
                onNavigate('global-srs');
                onCloseMobile?.();
              }}
              className="rounded-lg bg-[var(--accent-subtle)] px-2.5 py-1 text-xs font-bold text-[var(--accent-primary)] hover:opacity-85 transition"
            >
              Review
            </button>
          </div>

          {/* 7-Day Habit Activity Dots */}
          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1">
            {habitDays.map((day) => (
              <div
                key={day.dateStr}
                className="flex flex-col items-center gap-1 flex-1"
                title={`${day.dateStr}: ${day.count} cards reviewed`}
              >
                <span className="text-[9px] font-mono font-medium text-[var(--text-muted)]">
                  {day.dayLabel}
                </span>
                <span
                  className={cx(
                    'h-2 w-2 rounded-full transition-all',
                    day.active
                      ? 'bg-amber-400 ring-2 ring-amber-400/25'
                      : 'bg-slate-300 dark:bg-white/10',
                    day.isToday && !day.active && 'ring-1 ring-amber-400/50',
                  )}
                />
              </div>
            ))}
          </div>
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
          <div className={cx(
            'rounded-xl border p-1 divide-y divide-[var(--border-subtle)]/60 transition-colors',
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
                  className="px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 rounded-md transition shrink-0"
                >
                  Reconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => syncAdapter.syncNow()}
                  disabled={syncStatus.state === 'syncing'}
                  className="h-7 w-7 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition disabled:opacity-40 shrink-0"
                  title="Sync now"
                  aria-label="Sync now"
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

      <AccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />

      <SettingsModal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
      />
    </aside>
  );
}
