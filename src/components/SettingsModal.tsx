import { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Bell,
  Mail,
  Send,
} from 'lucide-react';
import {
  getFeatureSettings,
  setFeatureEnabled,
  FEATURE_METADATA,
  type FeatureKey,
  type FeatureSettings,
} from '../lib/features/featureSettings';
import { Modal } from './Modal';
import {
  loadReminderConfig,
  saveReminderConfig,
  formatReminderBody,
  getReminderDueCount,
  getNotificationPermissionState,
  requestReminderPermission,
  fireReminderNotification,
  subscribeToWebPush,
  buildReminderMailtoUrl,
  type ReminderConfig,
} from '../lib/pwa/reminders';
import { RestoreModal } from './RestoreModal';
import { AccountModal } from './AccountModal';
import { useToast } from '../store/ToastContext';
import {
  getBackupManager,
  getDriveUserEmail,
  testRestore,
  type BackupIntervalSetting,
  type BackupStatus,
} from '../lib/backup';
import {
  getStoredDirectoryHandle,
  isFileSystemAccessSupported,
  saveDirectoryHandle,
  clearStoredDirectoryHandle,
} from '../lib/fsSync';
import { getSyncUserEmail } from '../lib/sync/index';
import { safeDeduplicateDecks } from '../lib/deckDeduplication';
import {
  isRoadsterFlashcardsEnabled,
  isRoadsterIncentiveEnabled,
  setRoadsterFlashcardsEnabled,
  setRoadsterIncentiveEnabled,
} from '../modes/CrossyRoadMode';
import { cx } from '../lib/util';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || isNaN(bytes)) return 'Unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTimeAgo(ts: number | null): string {
  if (!ts) return 'Never';
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 60) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const toast = useToast();
  const manager = useMemo(() => getBackupManager(), []);

  const [status, setStatus] = useState<BackupStatus>(() => manager.getStatus());
  const [interval, setIntervalSetting] = useState<BackupIntervalSetting>(() => manager.getInterval());
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [featureSettings, setLocalFeatureSettings] = useState<FeatureSettings>(() => getFeatureSettings());
  const [roadsterIncentive, setRoadsterIncentive] = useState(() => isRoadsterIncentiveEnabled());
  const [roadsterFlashcards, setRoadsterFlashcards] = useState(() => isRoadsterFlashcardsEnabled());
  const [reminderConfig, setReminderConfig] = useState<ReminderConfig>(() => loadReminderConfig());
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState(),
  );
  const [dueCountForReminder, setDueCountForReminder] = useState<number>(() => getReminderDueCount());

  const handleToggleReminders = async () => {
    const nextEnabled = !reminderConfig.enabled;
    const saved = saveReminderConfig({ enabled: nextEnabled });
    setReminderConfig(saved);
    if (nextEnabled) {
      const perm = await requestReminderPermission();
      setNotificationPermission(perm);
      await subscribeToWebPush();
      toast.push(`Daily study reminders enabled for ${saved.time}`);
    } else {
      toast.push('Daily study reminders disabled');
    }
  };

  const handleReminderTimeChange = (newTime: string) => {
    const saved = saveReminderConfig({ time: newTime });
    setReminderConfig(saved);
  };

  const handleReminderEmailChange = (newEmail: string) => {
    const saved = saveReminderConfig({ email: newEmail });
    setReminderConfig(saved);
  };

  const handleReminderWebhookChange = (newWebhook: string) => {
    const saved = saveReminderConfig({ webhookUrl: newWebhook });
    setReminderConfig(saved);
  };

  const handleRequestReminderPermission = async () => {
    const perm = await requestReminderPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      await subscribeToWebPush();
      toast.push('Notification permission granted');
    } else if (perm === 'denied') {
      toast.push('Notification permission blocked in browser settings', { kind: 'error' });
    }
  };

  const handleSendTestReminder = async () => {
    const count = getReminderDueCount();
    setDueCountForReminder(count);
    const res = await fireReminderNotification(count, { config: reminderConfig });
    toast.push(res.body, { kind: 'info' });
  };

  useEffect(() => {
    if (open) {
      setLocalFeatureSettings(getFeatureSettings());
      setRoadsterIncentive(isRoadsterIncentiveEnabled());
      setRoadsterFlashcards(isRoadsterFlashcardsEnabled());
      setReminderConfig(loadReminderConfig());
      setNotificationPermission(getNotificationPermissionState());
      setDueCountForReminder(getReminderDueCount());
    }
  }, [open]);

  const handleToggleFeature = (key: FeatureKey) => {
    const next = !featureSettings[key];
    setFeatureEnabled(key, next);
    setLocalFeatureSettings((prev) => ({ ...prev, [key]: next }));
    toast.push(`${FEATURE_METADATA[key].label}: ${next ? 'Enabled' : 'Disabled'}`);
  };

  // Local folder sync state
  const [localFolderHandle, setLocalFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const hasFsAccess = useMemo(() => isFileSystemAccessSupported(), []);

  useEffect(() => {
    return manager.subscribe((s) => {
      setStatus(s);
      setIntervalSetting(manager.getInterval());
    });
  }, [manager]);

  useEffect(() => {
    if (open && hasFsAccess) {
      getStoredDirectoryHandle().then((handle) => setLocalFolderHandle(handle));
    }
  }, [open, hasFsAccess]);

  const handleIntervalChange = (newInterval: BackupIntervalSetting) => {
    setIntervalSetting(newInterval);
    manager.setInterval(newInterval);
    toast.push(`Backup schedule set to: ${newInterval === '15min' ? '15 minutes after changes' : newInterval}`);
  };

  const handleBackupNow = async () => {
    setIsBackingUp(true);
    try {
      const res = await manager.runBackup();
      if (res.success) {
        toast.push('Backup completed successfully!');
      } else {
        toast.push(`Backup failed: ${res.error}`, { kind: 'error' });
      }
    } catch (err: unknown) {
      toast.push(err instanceof Error ? err.message : String(err), { kind: 'error' });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleExportDownloads = async () => {
    try {
      const exportDest = manager.getDestinations().find((d) => d.id === 'export');
      if (exportDest) {
        const payload = (manager as any).buildCurrentPayload();
        await exportDest.writeBackup(payload);
        toast.push('Downloaded JSON snapshot and per-deck CSVs');
      } else {
        toast.push('Export destination not found', { kind: 'error' });
      }
    } catch (err: unknown) {
      toast.push(err instanceof Error ? err.message : String(err), { kind: 'error' });
    }
  };

  const handlePickLocalFolder = async () => {
    try {
      // @ts-expect-error File System Access API
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      if (handle) {
        await saveDirectoryHandle(handle);
        setLocalFolderHandle(handle);
        toast.push(`Local folder connected: ${handle.name}`);
      }
    } catch (err: unknown) {
      if ((err as Error)?.name !== 'AbortError') {
        toast.push('Failed to select local folder', { kind: 'error' });
      }
    }
  };

  const handleClearLocalFolder = async () => {
    await clearStoredDirectoryHandle();
    setLocalFolderHandle(null);
    toast.push('Local folder disconnected');
  };

  const handleRequestStoragePersist = async () => {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const granted = await navigator.storage.persist();
      if (granted) {
        toast.push('Persistent storage granted! Browser will preserve data.');
      } else {
        toast.push('Persistent storage denied by browser.', { kind: 'error' });
      }
      (manager as any).initStoragePersistence();
    }
  };

  const handleTestSandboxRestore = async () => {
    try {
      const list = await manager.listSnapshots();
      if (list.length === 0) {
        toast.push('No snapshots available to test restore. Run a backup first.', { kind: 'error' });
        return;
      }
      const latest = list[0];
      let snap = null;
      for (const dest of manager.getDestinations()) {
        if (dest.readSnapshot) {
          try {
            snap = await dest.readSnapshot(latest.id);
            if (snap) break;
          } catch {}
        }
      }
      if (!snap) {
        toast.push('Could not read latest snapshot data', { kind: 'error' });
        return;
      }
      const testRes = testRestore(snap);
      if (testRes.valid) {
        toast.push(
          `Sandbox Test Passed! Verified ${testRes.decksCount} decks, ${testRes.cardsCount} cards with SHA-256.`
        );
      } else {
        toast.push(`Sandbox Test Failed: ${testRes.error}`, { kind: 'error' });
      }
    } catch (err: unknown) {
      toast.push(err instanceof Error ? err.message : String(err), { kind: 'error' });
    }
  };

  const [isDeduplicating, setIsDeduplicating] = useState(false);
  const handleDeduplicate = async () => {
    setIsDeduplicating(true);
    try {
      const res = await safeDeduplicateDecks();
      if (res.success && res.summary.decksRemoved > 0) {
        toast.push(
          `Deduplicated sets: removed ${res.summary.decksRemoved} duplicate sets. Snapshot saved.`,
          { kind: 'success' },
        );
      } else {
        toast.push('No duplicate sets found to merge', { kind: 'info' });
      }
    } catch {
      toast.push('Failed to deduplicate sets', { kind: 'error' });
    } finally {
      setIsDeduplicating(false);
    }
  };

  const activeEmail = getDriveUserEmail() || getSyncUserEmail();

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Settings & Storage Backups"
        subtitle="Manage automated backup schedules, storage destinations, and data persistence"
        icon={<Settings className="h-5 w-5 text-[var(--accent)]" />}
        size="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <button
              type="button"
              onClick={handleBackupNow}
              disabled={isBackingUp}
              className="btn-primary text-xs min-h-[44px] px-4 flex items-center gap-1.5"
            >
              <RefreshCw className={cx('h-4 w-4', isBackingUp && 'animate-spin')} />
              Back up now
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs min-h-[44px] px-4"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-5 max-h-[72vh] overflow-y-auto px-1 py-1 scrollbar-thin">
          {/* Reconnect Banner if Drive access lapsed */}
          {status.reconnectNeeded && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
                    Google Drive Reconnect Needed
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Access token expired. Backups are currently queued locally.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="btn-primary text-xs min-h-[44px] px-3.5 shrink-0"
              >
                1-Tap Reconnect
              </button>
            </div>
          )}

          {/* Persistent Storage Warning Banner if denied */}
          {status.storagePersisted === false && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-bold">Persistent Storage Denied</p>
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  The browser may discard local data under storage pressure. Use Google Drive or file exports for guaranteed durability.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestStoragePersist}
                className="text-xs font-bold text-amber-900 dark:text-amber-100 underline min-h-[36px]"
              >
                Retry
              </button>
            </div>
          )}

          {/* SECTION: Daily Study Reminders (PWA Push & Optional Email/Webhook) */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Daily Study Reminders
                </h3>
              </div>

              <button
                type="button"
                role="switch"
                data-testid="reminder-enable-toggle"
                aria-checked={reminderConfig.enabled}
                aria-label="Toggle Daily Study Reminders"
                onClick={handleToggleReminders}
                className={cx(
                  'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  reminderConfig.enabled ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700',
                )}
              >
                <span
                  className={cx(
                    'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                    reminderConfig.enabled ? 'translate-x-5' : 'translate-x-0',
                  )}
                />
              </button>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Receive a daily push notification or optional email reminder at your chosen study time. Fires at most once per study day when reviews are waiting.
            </p>

            {/* Preview Copy Pill */}
            <div
              data-testid="reminder-preview-copy"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono"
            >
              <span className="text-[var(--text-secondary)]">Notification preview:</span>
              <strong className="text-[var(--text-primary)] font-bold tabular-nums">
                {formatReminderBody(dueCountForReminder)}
              </strong>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Time Picker HH:MM */}
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Reminder Time (HH:MM)
                </span>
                <input
                  type="time"
                  data-testid="reminder-time-input"
                  aria-label="Reminder time"
                  value={reminderConfig.time}
                  onChange={(e) => handleReminderTimeChange(e.target.value)}
                  className="input min-h-[44px] text-base font-mono tabular-nums"
                />
              </label>

              {/* Notification Permission Status & Action */}
              <div className="flex flex-col justify-between gap-1.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Push Permission
                </span>
                <div className="flex items-center justify-between gap-2 min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <span className="font-mono text-xs font-semibold text-[var(--text-primary)] capitalize">
                    {notificationPermission === 'unsupported' ? 'Browser Fallback' : notificationPermission}
                  </span>
                  {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                    <button
                      type="button"
                      data-testid="reminder-permission-btn"
                      onClick={handleRequestReminderPermission}
                      className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer min-h-[36px] px-1"
                    >
                      Allow Push
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Optional Email & Webhook Delivery */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Optional Email Reminder
                </span>
                <input
                  type="email"
                  data-testid="reminder-email-input"
                  aria-label="Optional email reminder address"
                  placeholder="student@university.edu"
                  value={reminderConfig.email}
                  onChange={(e) => handleReminderEmailChange(e.target.value)}
                  className="input min-h-[44px] text-base"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Optional Webhook URL
                </span>
                <input
                  type="url"
                  data-testid="reminder-webhook-input"
                  aria-label="Optional reminder webhook URL"
                  placeholder="https://hooks.example.com/remind"
                  value={reminderConfig.webhookUrl}
                  onChange={(e) => handleReminderWebhookChange(e.target.value)}
                  className="input min-h-[44px] text-base"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                data-testid="send-test-reminder-btn"
                onClick={handleSendTestReminder}
                className="btn-secondary text-xs min-h-[44px] px-4 flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Send test reminder</span>
              </button>

              {reminderConfig.email && (
                <a
                  href={buildReminderMailtoUrl(reminderConfig.email, dueCountForReminder)}
                  data-testid="reminder-mailto-link"
                  className="btn-secondary text-xs min-h-[44px] px-3.5 inline-flex items-center gap-1.5"
                >
                  <Mail className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Email reminder link</span>
                </a>
              )}
            </div>
          </div>

          {/* SECTION 1: Automatic Backup Triggers */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Backup Schedule & Triggers
              </h3>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Backups trigger automatically on schedule when changes occur, on app hide or close, and before risky operations.
              Last backup: <span className="font-semibold text-[var(--text-primary)]">{formatTimeAgo(status.lastBackupAt)}</span>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {[
                { id: '15min', title: 'Every 15 min', desc: 'Debounced after changes' },
                { id: 'hourly', title: 'Hourly', desc: 'When changed (Default)' },
                { id: 'daily', title: 'Daily', desc: 'Daily when changed' },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={cx(
                    'flex flex-col p-3 rounded-xl border cursor-pointer transition text-xs font-medium',
                    interval === opt.id
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-primary)] hover:border-slate-400'
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold">{opt.title}</span>
                    <div className="relative flex items-center justify-center">
                      <input
                        type="radio"
                        name="backupInterval"
                        value={opt.id}
                        checked={interval === opt.id}
                        onChange={() => handleIntervalChange(opt.id as BackupIntervalSetting)}
                        className="sr-only"
                      />
                      <div
                        className={cx(
                          'h-4 w-4 rounded-full border flex items-center justify-center transition-all shrink-0',
                          interval === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-card)]'
                        )}
                        aria-hidden="true"
                      >
                        {interval === opt.id && (
                          <div className="h-1.5 w-1.5 rounded-full bg-current" />
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] text-[var(--text-muted)]">{opt.desc}</span>
                </label>
              ))}
            </div>
          </div>

          {/* SECTION 2: Storage Destinations */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Destinations
              </h3>
            </div>

            <div className="space-y-2.5">
              {/* Google Drive */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">Google Drive</span>
                    <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-xs font-semibold">
                      Primary Off-site
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Writes to &quot;Flashcard Backups&quot; folder with a 7-day rolling retention loop (keeps max 7 days, replacing Day 1&apos;s backup as new backups are made).
                    {activeEmail ? ` Connected as ${activeEmail}.` : ' Not connected.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(true)}
                  className="btn-secondary text-xs min-h-[44px] px-3 shrink-0"
                >
                  {activeEmail ? 'Manage Google Drive' : 'Connect Google Drive'}
                </button>
              </div>

              {/* IndexedDB Rolling Snapshots */}
              <div className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">On-Device Storage</span>
                    <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-xs font-semibold">
                      IndexedDB
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Rolling 20 snapshots with GFS retention (daily, weekly, 4 AM study day rollover).
                  </p>
                </div>
                <CheckCircle2 className="h-4 w-4 text-[var(--state-review)] shrink-0" />
              </div>

              {/* Local Folder Sync (Desktop Chromium only) */}
              {hasFsAccess && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">Local Folder Sync</span>
                      <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-xs font-semibold">
                        File System API
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {localFolderHandle
                        ? `Syncing to: ${localFolderHandle.name}`
                        : 'Sync snapshots and deck CSVs to a local folder.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {localFolderHandle && (
                      <button
                        type="button"
                        onClick={handleClearLocalFolder}
                        className="btn-secondary text-xs min-h-[44px] px-3"
                      >
                        Disconnect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePickLocalFolder}
                      className="btn-secondary text-xs min-h-[44px] px-3"
                    >
                      {localFolderHandle ? 'Change Folder' : 'Choose Folder'}
                    </button>
                  </div>
                </div>
              )}

              {/* Manual & Scheduled File Export */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-[var(--text-primary)]">Download Export</span>
                  <p className="text-xs text-[var(--text-secondary)]">
                    One JSON file plus one Question,Answer CSV per deck (works on phone & desktop).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportDownloads}
                  className="btn-secondary text-xs min-h-[44px] px-3 flex items-center gap-1.5 shrink-0"
                >
                  <Download className="h-4 w-4" />
                  Export All Decks
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 3: Storage Quota & Persistence */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Storage Used & Durability
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] space-y-1">
                <span className="text-xs font-semibold text-[var(--text-tertiary)]">Browser Storage Usage</span>
                <p className="text-sm font-bold text-[var(--text-primary)] font-mono">
                  {formatBytes(status.storageUsedBytes)}
                  {status.storageTotalBytes && (
                    <span className="text-xs text-[var(--text-secondary)] font-normal">
                      {' '}
                      / {formatBytes(status.storageTotalBytes)}
                    </span>
                  )}
                </p>
              </div>

              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] space-y-1">
                <span className="text-xs font-semibold text-[var(--text-tertiary)]">Storage Persistence</span>
                <div className="flex items-center justify-between">
                  <span
                    className={cx(
                      'text-xs font-bold',
                      status.storagePersisted
                        ? 'text-[var(--state-review)]'
                        : 'text-amber-600 dark:text-amber-400'
                    )}
                  >
                    {status.storagePersisted ? 'Persisted' : 'Not Persisted'}
                  </span>
                  {!status.storagePersisted && (
                    <button
                      type="button"
                      onClick={handleRequestStoragePersist}
                      className="text-xs text-[var(--accent)] font-semibold underline min-h-[36px]"
                    >
                      Request
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 4: Snapshot Integrity & Restore */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--state-review)]" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Restore & Integrity Testing
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-normal break-words">
              Inspect snapshot diffs, run dry-run sandbox test restores, and restore full collections or individual decks.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestoreModalOpen(true)}
                className="btn-secondary text-xs min-h-[44px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5"
              >
                <Database className="h-4 w-4 text-[var(--accent)]" />
                View & Restore Snapshots
              </button>
              <button
                type="button"
                onClick={handleTestSandboxRestore}
                className="btn-secondary text-xs min-h-[44px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="h-4 w-4 text-[var(--state-review)]" />
                Test Sandbox Restore
              </button>
            </div>
          </div>

          {/* SECTION: Safe Deck Deduplication */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Deck Deduplication &amp; Cleanup
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-normal break-words">
              Merge duplicate study sets from repeated CSV imports. All unique cards, answer variants, and study intervals are preserved with an automatic pre-backup.
            </p>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleDeduplicate}
                disabled={isDeduplicating}
                className="btn-secondary text-xs min-h-[44px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                aria-label="Deduplicate Sets"
              >
                <Sparkles className={cx('h-4 w-4 text-amber-500', isDeduplicating && 'animate-spin')} />
                <span>{isDeduplicating ? 'Deduplicating...' : 'Deduplicate Sets'}</span>
              </button>
            </div>
          </div>

          {/* SECTION 4: Study Features & Options */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                Study Features & Workflow Options
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Configure accounting ledger formats, exam pacing, diagnostics, and study mechanics.
            </p>

            <div className="space-y-2 pt-1">
              {(Object.keys(FEATURE_METADATA) as FeatureKey[]).map((key) => {
                const meta = FEATURE_METADATA[key];
                const isEnabled = featureSettings[key];

                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]"
                  >
                    <div className="space-y-0.5 min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {meta.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`Toggle ${meta.label}`}
                      onClick={() => handleToggleFeature(key)}
                      className={cx(
                        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                        isEnabled ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700'
                      )}
                    >
                      <span
                        className={cx(
                          'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                          isEnabled ? 'translate-x-5' : 'translate-x-0'
                        )}
                      />
                    </button>
                  </div>
                );
              })}

              {/* Tesla Roadster Study Breaks Toggle */}
              <div
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]"
              >
                <div className="space-y-0.5 min-w-0 pr-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Tesla Roadster Study Breaks (Every 15 Cards)
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Trigger a 1-run retro arcade break in the hovering Tesla Roadster every 15 flashcards covered. Includes skip button.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={roadsterIncentive}
                  aria-label="Toggle Tesla Roadster Study Breaks"
                  onClick={() => {
                    const next = !roadsterIncentive;
                    setRoadsterIncentive(next);
                    setRoadsterIncentiveEnabled(next);
                    toast.push(`Roadster Study Breaks: ${next ? 'Enabled' : 'Disabled'}`);
                  }}
                  className={cx(
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    roadsterIncentive ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700'
                  )}
                >
                  <span
                    className={cx(
                      'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                      roadsterIncentive ? 'translate-x-5' : 'translate-x-0'
                    )}
                  />
                </button>
              </div>

              {/* Roadster Game Flashcards & Revives Toggle (Pure Arcade Option) */}
              <div
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]"
              >
                <div className="space-y-0.5 min-w-0 pr-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Roadster Game Flashcards &amp; Revives
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Present flashcards at Supercharger checkpoints and after crashes. Turn off for pure arcade mode with zero flashcards.
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={roadsterFlashcards}
                  aria-label="Toggle Roadster Game Flashcards"
                  onClick={() => {
                    const next = !roadsterFlashcards;
                    setRoadsterFlashcards(next);
                    setRoadsterFlashcardsEnabled(next);
                    toast.push(`Roadster Flashcards: ${next ? 'Enabled' : 'Disabled (Pure Arcade)'}`);
                  }}
                  className={cx(
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    roadsterFlashcards ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700'
                  )}
                >
                  <span
                    className={cx(
                      'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transform ring-0 transition duration-200 ease-in-out',
                      roadsterFlashcards ? 'translate-x-5' : 'translate-x-0'
                    )}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <RestoreModal
        open={restoreModalOpen}
        onClose={() => setRestoreModalOpen(false)}
      />

      <AccountModal
        open={accountModalOpen}
        onClose={() => {
          setAccountModalOpen(false);
          manager.markReconnected();
        }}
      />
    </>
  );
}
