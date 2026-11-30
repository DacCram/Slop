import { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Compass,
  Database,
  Download,
  Gauge,
  HardDrive,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Bell,
  Mail,
  Send,
} from 'lucide-react';
import { useStore } from '../store/StoreContext';
import {
  calculateSchedulerDiagnostics,
  clampRetention,
  getGlobalDesiredRetention,
  getGlobalScheduler,
  resetWeightsToDefaults,
  setGlobalDesiredRetention,
  setGlobalScheduler,
  MAX_DESIRED_RETENTION,
  MIN_DESIRED_RETENTION,
  type GlobalSchedulerMode,
} from '../lib/fsrs';
import {
  getMigrationSummary,
  portAllDecksToFsrs,
  revertAllDecksToSm2,
  type MigrationSummary,
} from '../lib/fsrsMigration';
import {
  countTotalReviews,
  getStoredOptimizerMetrics,
  maybeAutoOptimizeFsrsParameters,
  OPTIMIZER_THRESHOLD,
} from '../lib/fsrsOptimizer';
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
import { RecycleBinModal } from './RecycleBinModal';
import { Trash2 } from 'lucide-react';
import { AccountModal } from './AccountModal';
import { useToast } from '../store/ToastContext';
import { DEPLOYED_BUILD_VERSION } from '../lib/buildVersion';
import {
  backUpToDriveNow,
  getBackupManager,
  getDriveUserEmail,
  getDriveAuthMode,
  getStoredDriveToken,
  isDriveConnected,
  renewDriveTokenSilently,
  testRestore,
  type BackupIntervalSetting,
  type BackupStatus,
} from '../lib/backup';
import { haptic, isHapticsEnabled, setHapticsEnabled } from '../lib/haptics';
import {
  applyTheme,
  canonicalizeThemeMode,
  getStoredShadeIndex,
  getStoredTheme,
  getSurfaceModeInfo,
  relativeLuminance,
  SURFACE_MODES,
  THEME_PRESETS,
  type FontMode,
  type ThemeMode,
  type ThemePreset,
} from '../lib/theme';
import { SurfaceShadePalette } from './SurfaceShadePalette';
import { useScrollAffordance } from '../lib/useScrollAffordance';
import {
  getStoredDirectoryHandle,
  isFileSystemAccessSupported,
  saveDirectoryHandle,
  clearStoredDirectoryHandle,
} from '../lib/fsSync';
import { getSyncUserEmail } from '../lib/sync/index';
import { readSetting, writeSetting } from '../lib/repo';
import { safeDeduplicateDecks } from '../lib/deckDeduplication';
import {
  isRoadsterIncentiveEnabled,
  setRoadsterIncentiveEnabled,
} from '../modes/CrossyRoadMode';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';
import { FsrsWorkloadSimulatorCard } from './FsrsWorkloadSimulatorCard';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type SettingsTab = 'general' | 'scheduling' | 'backups' | 'reminders';

const RETENTION_PRESETS: readonly { label: string; value: number; testId: string }[] = [
  { label: '85%', value: 0.85, testId: 'global-retention-preset-85' },
  { label: '90%', value: 0.90, testId: 'global-retention-preset-90' },
  { label: '95%', value: 0.95, testId: 'global-retention-preset-95' },
];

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

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const { containerRef: tableScrollRef, canScrollRight: canScrollTableRight } = useScrollAffordance<HTMLDivElement>(activeTab);
  const [status, setStatus] = useState<BackupStatus>(() => manager.getStatus());
  const [interval, setIntervalSetting] = useState<BackupIntervalSetting>(() => manager.getInterval());
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [recycleBinOpen, setRecycleBinOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [featureSettings, setLocalFeatureSettings] = useState<FeatureSettings>(() => getFeatureSettings());
  const [roadsterIncentive, setRoadsterIncentive] = useState(() => isRoadsterIncentiveEnabled());
  const [reminderConfig, setReminderConfig] = useState<ReminderConfig>(() => loadReminderConfig());
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState(),
  );
  const [dueCountForReminder, setDueCountForReminder] = useState<number>(() => getReminderDueCount());
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    return (readSetting('recall.density') as 'comfortable' | 'compact') || 'comfortable';
  });
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticsEnabled());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme().mode);
  const [themePreset, setThemePreset] = useState<ThemePreset>(() => getStoredTheme().preset);
  const [fontMode, setFontMode] = useState<FontMode>(() => getStoredTheme().fontMode);
  const [themeShadeIndex, setThemeShadeIndex] = useState<number>(() => getStoredTheme().shadeIndex);
  const [liveVersion, setLiveVersion] = useState<string>(DEPLOYED_BUILD_VERSION);

  useEffect(() => {
    fetch('/api/version')
      .then((r) => r.json())
      .then((data: any) => {
        if (data?.version && data.version !== 'live') {
          setLiveVersion(data.version);
        }
      })
      .catch(() => {});
  }, []);

  // Section 1 & 2: Scheduling & FSRS state
  const store = useStore();
  const [globalSchedulerMode, setLocalGlobalSchedulerMode] = useState<GlobalSchedulerMode>(() => getGlobalScheduler());
  const [globalRetention, setLocalGlobalRetention] = useState<number>(() => getGlobalDesiredRetention());
  const [diagnosticsDeckId, setDiagnosticsDeckId] = useState<string>('global');
  const [rescheduleNowOnPort, setRescheduleNowOnPort] = useState(false);
  const [isPorting, setIsPorting] = useState(false);
  const [isReverting, setIsReverting] = useState(false);
  const [portResultMsg, setPortResultMsg] = useState<string | null>(null);
  const [revertResultMsg, setRevertResultMsg] = useState<string | null>(null);
  const [showPortConfirm, setShowPortConfirm] = useState(false);
  const [showRevertConfirm, setShowRevertConfirm] = useState(false);

  // Optimizer state (automatic background fitting)
  const [optimizerResetNonce, setOptimizerResetNonce] = useState(0);

  const totalReviews = useMemo(() => countTotalReviews(store.decks), [store.decks]);
  const storedOptimizerMetrics = useMemo(
    () => getStoredOptimizerMetrics(),
    [store.decks, optimizerResetNonce],
  );
  const migrationSummary = useMemo<MigrationSummary>(
    () => getMigrationSummary(store.decks, store.folders),
    [store.decks, store.folders],
  );
  const diagnostics = useMemo(
    () => calculateSchedulerDiagnostics(store.decks, diagnosticsDeckId === 'global' ? null : diagnosticsDeckId),
    [store.decks, diagnosticsDeckId, globalSchedulerMode, globalRetention, optimizerResetNonce],
  );

  useEffect(() => {
    if (open && totalReviews >= OPTIMIZER_THRESHOLD) {
      void maybeAutoOptimizeFsrsParameters(store.decks).then((res) => {
        if (res) setOptimizerResetNonce((n) => n + 1);
      });
    }
  }, [open, totalReviews, store.decks]);

  const handleSelectThemeMode = (nextMode: ThemeMode) => {
    haptic('selection');
    const nextShade = getStoredShadeIndex(nextMode);
    setThemeMode(nextMode);
    setThemeShadeIndex(nextShade);
    const current = getStoredTheme();
    applyTheme(nextMode, current.preset, current.fontMode, nextShade);
    const info = getSurfaceModeInfo(nextMode);
    toast.push(`Surface set to ${info ? info.label : 'System Auto'}`);
  };

  const handleSelectThemeShade = (nextShade: number) => {
    setThemeShadeIndex(nextShade);
    const current = getStoredTheme();
    applyTheme(themeMode, current.preset, current.fontMode, nextShade);
  };

  const handleSelectThemePreset = (nextPreset: ThemePreset) => {
    haptic('selection');
    setThemePreset(nextPreset);
    const current = getStoredTheme();
    applyTheme(current.mode, nextPreset, current.fontMode, current.shadeIndex);
    const presetInfo = THEME_PRESETS.find((p) => p.id === nextPreset);
    toast.push(`Accent set to ${presetInfo?.name ?? nextPreset}`);
  };

  const handleSelectFontMode = (nextFont: FontMode) => {
    haptic('selection');
    setFontMode(nextFont);
    const current = getStoredTheme();
    applyTheme(current.mode, current.preset, nextFont, current.shadeIndex);
    const label =
      nextFont === 'sans'
        ? 'Plus Jakarta Sans'
        : nextFont === 'mono'
          ? 'JetBrains Mono'
          : nextFont === 'brutalist-mono'
            ? 'Space Mono'
            : nextFont === 'apple'
              ? 'SF Pro (Apple System)'
              : nextFont === 'garamond'
                ? 'EB Garamond'
                : 'Newsreader Serif';
    toast.push(`Typography set to ${label}`);
  };

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticsEnabled(next);
    if (next) haptic('medium', { force: true });
    toast.push(next ? 'Mobile haptic feedback enabled' : 'Mobile haptic feedback disabled');
  };

  const handleDensityChange = (newDensity: 'comfortable' | 'compact') => {
    haptic('selection');
    setDensity(newDensity);
    writeSetting('recall.density', newDensity);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-density', newDensity);
    }
    toast.push(`Display density set to ${newDensity === 'compact' ? 'Compact' : 'Comfortable'}`);
  };

  const handleToggleReminders = async () => {
    haptic('selection');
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
    haptic('light');
    const count = getReminderDueCount();
    setDueCountForReminder(count);
    const res = await fireReminderNotification(count, { config: reminderConfig });
    toast.push(res.body, { kind: 'info' });
  };

  useEffect(() => {
    if (open) {
      setLocalFeatureSettings(getFeatureSettings());
      setRoadsterIncentive(isRoadsterIncentiveEnabled());
      setReminderConfig(loadReminderConfig());
      setNotificationPermission(getNotificationPermissionState());
      setDueCountForReminder(getReminderDueCount());
      const stored = getStoredTheme();
      setThemeMode(stored.mode);
      setThemePreset(stored.preset);
      setFontMode(stored.fontMode);
      setThemeShadeIndex(stored.shadeIndex);
      setLocalGlobalSchedulerMode(getGlobalScheduler());
      setLocalGlobalRetention(getGlobalDesiredRetention());
      setPortResultMsg(null);
      setRevertResultMsg(null);
      setShowPortConfirm(false);
      setShowRevertConfirm(false);
    }
  }, [open]);

  useEffect(() => {
    const syncTheme = () => {
      const stored = getStoredTheme();
      setThemeMode(stored.mode);
      setThemePreset(stored.preset);
      setFontMode(stored.fontMode);
      setThemeShadeIndex(stored.shadeIndex);
    };
    window.addEventListener('recall:theme-change', syncTheme);
    return () => window.removeEventListener('recall:theme-change', syncTheme);
  }, []);

  const handleToggleFeature = (key: FeatureKey) => {
    haptic('selection');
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
    haptic('selection');
    setIntervalSetting(newInterval);
    manager.setInterval(newInterval);
    toast.push(`Backup schedule set to: ${newInterval === '15min' ? '15 minutes after changes' : newInterval}`);
  };

  const handleBackupNow = async () => {
    setIsBackingUp(true);
    haptic('light');
    try {
      if (isDriveConnected() && getDriveAuthMode() !== 'server' && !getStoredDriveToken()) {
        await renewDriveTokenSilently();
      }
      const res = await manager.runBackup({ force: true });
      if (res.success) {
        haptic('success');
        const driveErr = res.destinationErrors?.drive;
        if (driveErr) {
          toast.push(`Saved on-device; Google Drive needs attention: ${driveErr}`, { kind: 'info' });
        } else {
          toast.push('Backup completed successfully!');
        }
      } else {
        haptic('error');
        toast.push(`Backup failed: ${res.error}`, { kind: 'error' });
      }
    } catch (err: unknown) {
      haptic('error');
      toast.push(err instanceof Error ? err.message : String(err), { kind: 'error' });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleOneTapDriveReconnect = async () => {
    haptic('medium');
    if (!isDriveConnected()) {
      setAccountModalOpen(true);
      return;
    }
    setIsBackingUp(true);
    try {
      const res = await backUpToDriveNow();
      if (res.success) {
        haptic('success');
        toast.push('✓ Reconnected & saved daily backup to Google Drive!');
      } else {
        setAccountModalOpen(true);
      }
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleExportDownloads = async () => {
    try {
      const exportDest = manager.getDestinations().find((d) => d.id === 'export');
      if (exportDest) {
        const payload = (manager as unknown as { buildCurrentPayload: () => unknown }).buildCurrentPayload();
        // @ts-expect-error internal payload helper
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
      (manager as unknown as { initStoragePersistence: () => void }).initStoragePersistence();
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

  const handleSelectGlobalMode = (mode: GlobalSchedulerMode) => {
    haptic('selection');
    setLocalGlobalSchedulerMode(mode);
    setGlobalScheduler(mode);
    toast.push(
      `Global scheduler set to: ${mode === 'fsrs' ? 'FSRS (All Decks)' : mode === 'sm2' ? 'SM-2 (All Decks)' : 'Per-Deck'}`,
    );
  };

  const handleSelectGlobalRetention = (retention: number) => {
    const clean = clampRetention(retention);
    setLocalGlobalRetention(clean);
    setGlobalDesiredRetention(clean);
  };

  const handlePortAllToFsrs = async () => {
    haptic('medium');
    setIsPorting(true);
    try {
      await getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
      const res = portAllDecksToFsrs(store.decks, {
        rescheduleNow: rescheduleNowOnPort,
        desiredRetention: globalRetention,
      });
      store.replaceAll({
        ...store.data,
        decks: res.updatedDecks,
      });
      setPortResultMsg(
        `Ported ${res.affectedDecksCount} deck${res.affectedDecksCount === 1 ? '' : 's'} (${res.affectedCardsCount} cards) to FSRS at ${Math.round(globalRetention * 100)}% retention.`,
      );
      setShowPortConfirm(false);
      toast.push(`Ported ${res.affectedDecksCount} decks to FSRS`, { kind: 'success' });
    } finally {
      setIsPorting(false);
    }
  };

  const handleRevertAllToSm2 = () => {
    haptic('medium');
    setIsReverting(true);
    try {
      const res = revertAllDecksToSm2(store.decks);
      store.replaceAll({
        ...store.data,
        decks: res.updatedDecks,
      });
      setRevertResultMsg(
        `Reverted ${res.affectedDecksCount} deck${res.affectedDecksCount === 1 ? '' : 's'} to SM-2 (${res.restoredCardsCount} cards restored).`,
      );
      setShowRevertConfirm(false);
      toast.push(`Reverted ${res.affectedDecksCount} decks to SM-2`, { kind: 'info' });
    } finally {
      setIsReverting(false);
    }
  };

  const handleResetOptimizer = () => {
    haptic('selection');
    resetWeightsToDefaults();
    setOptimizerResetNonce((n) => n + 1);
    toast.push('FSRS parameters reset to reference defaults');
  };

  const activeEmail = getDriveUserEmail() || getSyncUserEmail();

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Settings & Preferences"
        subtitle="Appearance, study mechanics, and 10-day rolling cloud backups"
        icon={<Settings className="h-5 w-5 text-[var(--accent)]" />}
        size="lg"
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            <button
              type="button"
              onClick={handleBackupNow}
              disabled={isBackingUp}
              className="menu-item-interactive btn-primary text-xs min-h-[44px] sm:min-h-[42px] px-4 flex items-center gap-1.5 cursor-pointer"
            >
              <AnimatedMenuIcon icon={RefreshCw} type="sync" className={cx('h-4 w-4 shrink-0', isBackingUp && 'animate-spin')} />
              <span>Back up now</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[42px] px-4 cursor-pointer"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-4 overflow-x-hidden min-w-0">
          {/* Reconnect Banner if Drive access lapsed */}
          {status.reconnectNeeded && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
                    Google Drive Reconnect Needed
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Access token expired. Backups are queued locally. Tap 1-Tap Reconnect or manage via Account to keep Drive linked across restarts.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleOneTapDriveReconnect}
                disabled={isBackingUp}
                className="btn-primary text-xs min-h-[44px] sm:min-h-[40px] px-3.5 shrink-0"
              >
                1-Tap Reconnect
              </button>
            </div>
          )}

          {/* Persistent Storage Warning Banner if denied */}
          {status.storagePersisted === false && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold">Persistent Storage Denied</p>
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    The browser may discard local data under storage pressure. Connect Google Drive for guaranteed durability.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRequestStoragePersist}
                className="text-xs font-bold text-amber-900 dark:text-amber-100 underline min-h-[44px] min-w-[44px] px-2.5 sm:min-h-[36px] sm:min-w-0 sm:px-0 inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Segmented Liquid Glass Category Bar */}
          <div
            role="tablist"
            aria-label="Settings categories"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-1"
          >
            {[
              { id: 'general' as const, label: 'Look & Study', icon: Sliders, type: 'default' as const },
              { id: 'scheduling' as const, label: 'Scheduling', icon: Compass, type: 'brain' as const },
              { id: 'backups' as const, label: 'Cloud & Backup', icon: Cloud, type: 'cloud' as const },
              { id: 'reminders' as const, label: 'Alerts & Tools', icon: Bell, type: 'bell' as const },
            ].map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    haptic('selection');
                    setActiveTab(tab.id);
                  }}
                  className={cx(
                    'menu-item-interactive flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 min-h-[44px] sm:min-h-0 text-xs font-bold transition-all cursor-pointer min-w-0',
                    isSelected
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <AnimatedMenuIcon icon={Icon} type={tab.type} className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* ================================================================ */}
          {/* TAB 1: GENERAL, THEME & STUDY FEATURES                          */}
          {/* ================================================================ */}
          <div className={activeTab === 'general' ? 'space-y-4' : 'hidden'}>
            {/* SECTION: Theme & Surface Atmosphere */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Theme & Surface Atmosphere
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-[var(--text-secondary)] sm:text-[var(--text-tertiary)]">
                  {getSurfaceModeInfo(themeMode)?.shades[themeShadeIndex]?.label ??
                    getSurfaceModeInfo(themeMode)?.desc ??
                    'Auto'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                <button
                  type="button"
                  data-testid="theme-mode-system-btn"
                  onClick={() => handleSelectThemeMode('system')}
                  className={cx(
                    'menu-item-interactive flex flex-col items-start gap-1 rounded-xl border p-2.5 min-h-[44px] sm:min-h-0 text-left transition-all cursor-pointer apple-press',
                    canonicalizeThemeMode(themeMode) === 'system'
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <AnimatedMenuIcon icon={Sun} type="theme" className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {canonicalizeThemeMode(themeMode) === 'system' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    )}
                  </div>
                  <span className="text-xs font-bold text-[var(--text-primary)]">Auto</span>
                  <span className="text-[11px] sm:text-[10px] text-[var(--text-secondary)] sm:text-[var(--text-tertiary)] truncate w-full">
                    Follow OS
                  </span>
                </button>

                {SURFACE_MODES.map((opt) => {
                  const midHex = opt.shades[opt.defaultShadeIndex]?.hex ?? opt.shades[1].hex;
                  const hiHex = opt.shades[Math.min(opt.shades.length - 1, opt.defaultShadeIndex + 1)]?.hex ?? midHex;
                  const loHex = opt.shades[Math.max(0, opt.defaultShadeIndex - 1)]?.hex ?? midHex;
                  const Icon = relativeLuminance(midHex) > 0.22 ? Sun : Moon;
                  const active = canonicalizeThemeMode(themeMode) === opt.id;
                  const swatch = `conic-gradient(${loHex} 0deg 120deg, ${midHex} 120deg 240deg, ${hiHex} 240deg 360deg)`;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`theme-mode-${opt.id}-btn`}
                      onClick={() => handleSelectThemeMode(opt.id)}
                      className={cx(
                        'menu-item-interactive flex flex-col items-start gap-1 rounded-xl border p-2.5 min-h-[44px] sm:min-h-0 text-left transition-all cursor-pointer apple-press',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <div className="flex items-center justify-between w-full">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-3.5 w-3.5 rounded-full shrink-0 border border-black/15 dark:border-white/25 shadow-2xs"
                            style={{ background: swatch }}
                          />
                          <AnimatedMenuIcon
                            icon={Icon}
                            type="theme"
                            className="h-3.5 w-3.5 text-[var(--accent)]"
                          />
                        </div>
                        {active && <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
                      </div>
                      <span className="text-xs font-bold text-[var(--text-primary)]">{opt.label}</span>
                      <span className="text-[11px] sm:text-[10px] text-[var(--text-secondary)] sm:text-[var(--text-tertiary)] truncate w-full">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>

              {canonicalizeThemeMode(themeMode) !== 'system' && (
                <div className="pt-2 border-t border-[var(--border-subtle)]">
                  <SurfaceShadePalette
                    mode={canonicalizeThemeMode(themeMode)}
                    shadeIndex={themeShadeIndex}
                    onSelectShade={handleSelectThemeShade}
                  />
                </div>
              )}

              {/* Accent Palette Swatches */}
              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  Accent Palette
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {THEME_PRESETS.slice(0, 6).map((p) => {
                    const active = themePreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`theme-preset-${p.id}-btn`}
                        onClick={() => handleSelectThemePreset(p.id)}
                        className={cx(
                          'menu-item-interactive flex items-center gap-2 rounded-xl border p-2.5 min-h-[44px] sm:min-h-0 text-left transition-all cursor-pointer apple-press min-w-0',
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--accent)] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: p.accentColor }}
                        />
                        <span className="text-xs truncate">{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  Card & UI Typography
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'default' as const, label: 'Newsreader', desc: 'Editorial Serif', family: 'var(--font-serif)' },
                    { id: 'sans' as const, label: 'Plus Jakarta', desc: 'Clean Geometric', family: 'var(--font-sans)' },
                    { id: 'mono' as const, label: 'JetBrains', desc: 'Technical Mono', family: 'var(--font-mono)' },
                    { id: 'brutalist-mono' as const, label: 'Space Mono', desc: 'Full Brutalist', family: 'var(--font-brutalist-mono)' },
                    { id: 'apple' as const, label: 'SF Pro', desc: 'Apple System', family: 'var(--font-apple)' },
                    { id: 'garamond' as const, label: 'EB Garamond', desc: 'Book Serif', family: 'var(--font-garamond)' },
                  ].map((font) => {
                    const active = fontMode === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        data-testid={`font-mode-${font.id}-btn`}
                        onClick={() => handleSelectFontMode(font.id)}
                        className={cx(
                          'menu-item-interactive flex flex-col items-start gap-0.5 rounded-xl border p-2.5 min-h-[44px] sm:min-h-0 text-left transition-all cursor-pointer apple-press',
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span className="text-xs font-bold text-[var(--text-primary)]" style={{ fontFamily: font.family }}>
                          {font.label}
                        </span>
                        <span className="text-[11px] sm:text-[10px] text-[var(--text-secondary)] sm:text-[var(--text-tertiary)] truncate w-full">{font.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* SECTION: Display & Density + Mobile Haptics */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Display & Haptics
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="density-comfortable-btn"
                  onClick={() => handleDensityChange('comfortable')}
                  className={cx(
                    'menu-item-interactive btn-secondary text-xs py-2 px-3 flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[42px] cursor-pointer',
                    density === 'comfortable' && 'ring-2 ring-[var(--accent)] font-semibold'
                  )}
                >
                  Comfortable
                </button>
                <button
                  type="button"
                  data-testid="density-compact-btn"
                  onClick={() => handleDensityChange('compact')}
                  className={cx(
                    'menu-item-interactive btn-secondary text-xs py-2 px-3 flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[42px] cursor-pointer',
                    density === 'compact' && 'ring-2 ring-[var(--accent)] font-semibold'
                  )}
                >
                  Compact
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-[var(--border-subtle)]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Mobile Haptic Feedback</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Tactile response on iOS Safari & Android when flipping cards, rating answers, and tapping controls.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="haptics-enable-toggle"
                  aria-checked={hapticsOn}
                  aria-label="Toggle Mobile Haptic Feedback"
                  onClick={handleToggleHaptics}
                  className="menu-item-interactive relative inline-flex h-11 w-11 sm:h-6 sm:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span
                    className={cx(
                      'inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out',
                      hapticsOn ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white dark:bg-zinc-950 shadow ring-0 transition duration-200 ease-in-out',
                        hapticsOn ? 'translate-x-5' : 'translate-x-0',
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>

            {/* SECTION: Study Features & Options */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Study Mechanics
                </h3>
              </div>

              <div className="space-y-2 pt-0.5">
                {(Object.keys(FEATURE_METADATA) as FeatureKey[]).map((key) => {
                  const meta = FEATURE_METADATA[key];
                  const isEnabled = featureSettings[key];

                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]"
                    >
                      <div className="space-y-0.5 min-w-0 pr-2">
                        <span className="text-xs font-bold text-[var(--text-primary)] block">
                          {meta.label}
                        </span>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          {meta.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={isEnabled}
                        aria-label={`Toggle ${meta.label}`}
                        onClick={() => handleToggleFeature(key)}
                        className="menu-item-interactive relative inline-flex h-11 w-11 sm:h-6 sm:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <span
                          className={cx(
                            'inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out',
                            isEnabled ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700'
                          )}
                        >
                          <span
                            className={cx(
                              'pointer-events-none inline-block h-5 w-5 rounded-full bg-white dark:bg-zinc-950 shadow-md transform ring-0 transition duration-200 ease-in-out',
                              isEnabled ? 'translate-x-5' : 'translate-x-0'
                            )}
                          />
                        </span>
                      </button>
                    </div>
                  );
                })}

                {/* Tesla Roadster Study Breaks Toggle */}
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <div className="space-y-0.5 min-w-0 pr-2">
                    <span className="text-xs font-bold text-[var(--text-primary)] block">
                      Tesla Roadster Study Breaks (Every 15 Cards)
                    </span>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      Trigger a 1-run retro arcade break in the hovering Tesla Roadster every 15 flashcards reviewed.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={roadsterIncentive}
                    aria-label="Toggle Tesla Roadster Study Breaks"
                    onClick={() => {
                      haptic('selection');
                      const next = !roadsterIncentive;
                      setRoadsterIncentive(next);
                      setRoadsterIncentiveEnabled(next);
                      toast.push(`Roadster Study Breaks: ${next ? 'Enabled' : 'Disabled'}`);
                    }}
                    className="relative inline-flex h-11 w-11 sm:h-6 sm:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <span
                      className={cx(
                        'inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out',
                        roadsterIncentive ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700'
                      )}
                    >
                      <span
                        className={cx(
                          'pointer-events-none inline-block h-5 w-5 rounded-full bg-white dark:bg-zinc-950 shadow-md transform ring-0 transition duration-200 ease-in-out',
                          roadsterIncentive ? 'translate-x-5' : 'translate-x-0'
                        )}
                      />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* ================================================================ */}
          {/* TAB 2: SCHEDULING (FSRS & SM-2 ENGINE)                           */}
          {/* ================================================================ */}
          <div className={activeTab === 'scheduling' ? 'space-y-4' : 'hidden'}>
            {/* SECTION 1: Global Spaced Repetition Mode */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Global Spaced Repetition Mode
                  </h3>
                </div>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {globalSchedulerMode === 'fsrs'
                    ? `FSRS · ${Math.round(globalRetention * 100)}% target`
                    : globalSchedulerMode === 'sm2'
                      ? 'SM-2 classic'
                      : 'Per-deck'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  data-testid="global-scheduler-fsrs"
                  onClick={() => handleSelectGlobalMode('fsrs')}
                  className={cx(
                    'min-h-[44px] rounded-xl border p-3 text-left transition',
                    globalSchedulerMode === 'fsrs'
                      ? 'border-[var(--accent-primary,theme(colors.stone.900))] bg-[var(--surface-base)] text-[var(--text-primary)] shadow-xs'
                      : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <div className="text-xs font-bold">Use FSRS for all decks</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Adaptive stability &amp; difficulty memory model
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="global-scheduler-sm2"
                  onClick={() => handleSelectGlobalMode('sm2')}
                  className={cx(
                    'min-h-[44px] rounded-xl border p-3 text-left transition',
                    globalSchedulerMode === 'sm2'
                      ? 'border-[var(--accent-primary,theme(colors.stone.900))] bg-[var(--surface-base)] text-[var(--text-primary)] shadow-xs'
                      : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <div className="text-xs font-bold">Use SM-2 for all decks</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Classic fixed interval progression &amp; ease factor
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="global-scheduler-per-deck"
                  onClick={() => handleSelectGlobalMode('per-deck')}
                  className={cx(
                    'min-h-[44px] rounded-xl border p-3 text-left transition',
                    globalSchedulerMode === 'per-deck'
                      ? 'border-[var(--accent-primary,theme(colors.stone.900))] bg-[var(--surface-base)] text-[var(--text-primary)] shadow-xs'
                      : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <div className="text-xs font-bold">Per-deck setting</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Each deck chooses its own scheduler independently
                  </div>
                </button>
              </div>

              {/* Retention target controls */}
              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="global-desired-retention"
                    className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    Desired retention target
                  </label>
                  <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                    {Math.round(globalRetention * 100)}%
                  </span>
                </div>

                <input
                  id="global-desired-retention"
                  type="range"
                  min={MIN_DESIRED_RETENTION}
                  max={MAX_DESIRED_RETENTION}
                  step={0.01}
                  value={globalRetention}
                  onChange={(e) => handleSelectGlobalRetention(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[var(--accent-primary)]"
                  aria-label="Desired retention target"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Presets:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {RETENTION_PRESETS.map((preset) => {
                      const active = Math.abs(globalRetention - preset.value) < 0.005;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          data-testid={preset.testId}
                          onClick={() => handleSelectGlobalRetention(preset.value)}
                          className={cx(
                            'min-h-[44px] min-w-[44px] sm:min-w-0 sm:min-h-[32px] rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition',
                            active
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <FsrsWorkloadSimulatorCard
                  cards={store.decks.flatMap((d) => d.cards)}
                  desiredRetention={globalRetention}
                  newPerDay={store.decks.reduce((acc, d) => acc + (d.settings?.newPerDay ?? 20), 0) || 20}
                  reviewsPerDay={store.decks.reduce((acc, d) => acc + (d.settings?.reviewsPerDay ?? 200), 0) || 200}
                  scopeLabel="All decks"
                />
              </div>
            </div>

            {/* SECTION 2: Port All Decks to FSRS Tool */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Port All Decks to FSRS
                  </h3>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {migrationSummary.totalDecks} decks · {migrationSummary.totalCards} cards ({migrationSummary.totalSm2Cards} with SM-2 history)
                </span>
              </div>

              {/* Pre-flight deck table */}
              <div className="space-y-1.5">
                {canScrollTableRight && (
                  <div className="flex sm:hidden items-center justify-end gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <span>Swipe table</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                  </div>
                )}
                <div className="relative rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] overflow-hidden">
                  <div ref={tableScrollRef} className="max-h-48 overflow-auto scrollbar-thin">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3 py-2">Deck / Course</th>
                          <th className="px-2 py-2 text-right">Cards</th>
                          <th className="px-2 py-2 text-center">Scheduler</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">SM-2 History</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {migrationSummary.decks.map((deck) => (
                          <tr key={deck.deckId} className="hover:bg-[var(--surface-card)]">
                            <td className="px-3 py-1.5 font-medium text-[var(--text-primary)] truncate max-w-[120px] sm:max-w-[160px]">
                              {deck.deckName}
                              {deck.folderName && (
                                <span className="ml-1 text-[10px] text-[var(--text-muted)]">({deck.folderName})</span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                              {deck.totalCards}
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <span
                                className={cx(
                                  'inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono',
                                  deck.currentScheduler === 'fsrs'
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-slate-500/10 text-slate-600 dark:text-slate-400',
                                )}
                              >
                                {deck.currentScheduler.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                              {deck.sm2HistoryCards}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-2 text-xs text-[var(--text-secondary)]">
                <p>
                  Existing intervals and due dates remain untouched until each card is re-graded under FSRS. SM-2 progress maps automatically into FSRS stability and difficulty.
                </p>

                <label className="flex items-start gap-2.5 pt-1 min-h-[44px] sm:min-h-0 py-1.5 sm:py-0 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="reschedule-all-cards-checkbox"
                    checked={rescheduleNowOnPort}
                    onChange={(e) => setRescheduleNowOnPort(e.target.checked)}
                    className="mt-0.5 h-5 w-5 sm:h-4 sm:w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
                  />
                  <div className="text-[11px] leading-snug">
                    <span className="font-semibold text-[var(--text-primary)]">Reschedule all cards now</span>
                    <span className="block text-amber-600 dark:text-amber-400">
                      Warning: Recalculates due dates from each card&apos;s last review date using current stability and target retention. Cards overdue under the new target will become due immediately.
                    </span>
                  </div>
                </label>
              </div>

              {portResultMsg && (
                <div
                  data-testid="port-fsrs-success-msg"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-medium"
                >
                  ✓ {portResultMsg}
                </div>
              )}

              {showPortConfirm ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2.5 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Port {migrationSummary.totalDecks} decks ({migrationSummary.totalCards} cards) to FSRS?
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Target retention: {Math.round(globalRetention * 100)}%. SM-2 state will be preserved losslessly for rollback.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="confirm-port-fsrs-btn"
                      onClick={handlePortAllToFsrs}
                      disabled={isPorting}
                      className="btn-primary text-xs min-h-[44px] sm:min-h-[36px] px-3.5"
                    >
                      {isPorting ? 'Porting...' : 'Yes, Port All Decks'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPortConfirm(false)}
                      className="btn-ghost text-xs min-h-[44px] sm:min-h-[36px] px-3"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="port-all-decks-btn"
                    onClick={() => setShowPortConfirm(true)}
                    className="menu-item-interactive btn-primary text-xs min-h-[44px] sm:min-h-[38px] px-4 flex items-center gap-1.5 cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-3.5 w-3.5" />
                    <span>Port all decks to FSRS</span>
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 3: Revert All Decks to SM-2 */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Revert All Decks to SM-2
                  </h3>
                </div>
              </div>

              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Restores each card&apos;s stored SM-2 ease factor and interval state losslessly without recomputation. FSRS state remains preserved in storage.
              </p>

              {revertResultMsg && (
                <div
                  data-testid="revert-sm2-success-msg"
                  className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-2.5 text-xs text-blue-700 dark:text-blue-300 font-medium"
                >
                  ✓ {revertResultMsg}
                </div>
              )}

              {showRevertConfirm ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2.5 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Revert all {migrationSummary.totalDecks} decks to SM-2?
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Cards will immediately restore their previous SM-2 ease factors and intervals.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="confirm-revert-sm2-btn"
                      onClick={handleRevertAllToSm2}
                      disabled={isReverting}
                      className="btn-primary text-xs min-h-[44px] sm:min-h-[36px] px-3.5"
                    >
                      {isReverting ? 'Reverting...' : 'Yes, Revert to SM-2'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRevertConfirm(false)}
                      className="btn-ghost text-xs min-h-[44px] sm:min-h-[36px] px-3"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-1">
                  <button
                    type="button"
                    data-testid="revert-all-decks-btn"
                    onClick={() => setShowRevertConfirm(true)}
                    className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[38px] px-4 flex items-center gap-1.5 cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={RotateCcw} type="sync" className="h-3.5 w-3.5" />
                    <span>Revert all decks to SM-2</span>
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 4: Automatic FSRS Parameter Optimizer */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Automatic FSRS Optimization
                  </h3>
                </div>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {totalReviews} reviews logged
                </span>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">Current weights:</span>
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {diagnostics.parametersType === 'optimized'
                      ? `Auto-optimized (${diagnostics.parametersReviewCount} reviews)`
                      : 'FSRS default parameters (21 weights)'}
                  </span>
                </div>

                {totalReviews < OPTIMIZER_THRESHOLD ? (
                  <p className="text-[11px] text-[var(--text-muted)] pt-1">
                    Defaults in use: {totalReviews} of {OPTIMIZER_THRESHOLD} reviews recorded. Optimization runs automatically once ready.
                  </p>
                ) : (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 pt-1">
                    Parameters optimize and apply automatically in the background as reviews grow.
                  </p>
                )}

                {storedOptimizerMetrics && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                    <div>
                      Log Loss: {storedOptimizerMetrics.logLossBefore} &rarr;{' '}
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">
                        {storedOptimizerMetrics.logLossAfter}
                      </span>
                    </div>
                    <div>
                      RMSE: {storedOptimizerMetrics.rmseBefore} &rarr;{' '}
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">
                        {storedOptimizerMetrics.rmseAfter}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {diagnostics.parametersType === 'optimized' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="reset-parameters-btn"
                    onClick={handleResetOptimizer}
                    className="menu-item-interactive btn-ghost text-xs min-h-[44px] sm:min-h-[38px] px-3 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Reset to defaults
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 5: Scheduler Diagnostics & Calibration View */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Brain className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Scheduler Diagnostics &amp; Calibration
                  </h3>
                </div>

                <select
                  data-testid="diagnostics-deck-select"
                  value={diagnosticsDeckId}
                  onChange={(e) => setDiagnosticsDeckId(e.target.value)}
                  className="input cursor-pointer min-h-[44px] sm:min-h-0 text-xs py-1 px-2.5 w-full sm:w-auto sm:max-w-[200px]"
                >
                  <option value="global">Global (All Decks)</option>
                  {store.decks.map((deck) => (
                    <option key={deck.id} value={deck.id}>
                      {deck.name || 'Untitled Deck'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Diagnostic data grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Active Scheduler &amp; Engine
                  </div>
                  <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    {diagnostics.schedulerInUse.toUpperCase()}
                    {diagnostics.isOverridden && (
                      <span className="ml-2 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500">
                        Overridden
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {diagnostics.libraryName} v{diagnostics.libraryVersion} · {diagnostics.algorithmVersion}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Desired Retention Target: <span className="font-mono font-bold text-[var(--text-primary)]">{Math.round(diagnostics.desiredRetention * 100)}%</span>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Weights &amp; Log Count
                  </div>
                  <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    {diagnostics.parametersType === 'optimized'
                      ? `Optimized (${diagnostics.parametersReviewCount} reviews)`
                      : 'Reference Defaults (21 weights)'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Stored Review Logs: <span className="font-mono font-bold text-[var(--text-primary)]">{diagnostics.totalReviewLogs}</span> immutable entries
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Optimization Threshold: 1,000 logs
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Retention Calibration (Last 30 Days)
                  </div>
                  <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    {diagnostics.retention30d.actual}% actual <span className="text-[var(--text-muted)] font-normal">vs</span> {diagnostics.retention30d.predicted}% predicted
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Based on {diagnostics.retention30d.count} reviews of due cards in last 30 days
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Retention Calibration (All-Time)
                  </div>
                  <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    {diagnostics.retentionAllTime.actual}% actual <span className="text-[var(--text-muted)] font-normal">vs</span> {diagnostics.retentionAllTime.predicted}% predicted
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Based on {diagnostics.retentionAllTime.count} total reviews of due cards
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ================================================================ */}
          {/* TAB 3: CLOUD & BACKUPS                                          */}
          {/* ================================================================ */}
          <div className={activeTab === 'backups' ? 'space-y-4' : 'hidden'}>
            {/* SECTION 1: Automatic Backup Triggers */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Backup Schedule
                  </h3>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Last: <strong className="text-[var(--text-primary)]">{formatTimeAgo(status.lastBackupAt)}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: '15min', title: 'Every 15 min', desc: 'Debounced after changes' },
                  { id: 'hourly', title: 'Hourly', desc: 'When changed (Default)' },
                  { id: 'daily', title: 'Daily', desc: 'Daily when changed' },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={cx(
                      'flex flex-col justify-center min-h-[44px] p-3 rounded-xl border cursor-pointer transition text-xs font-medium',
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
                    <span className="text-[11px] sm:text-[10px] text-[var(--text-secondary)] sm:text-[var(--text-muted)]">{opt.desc}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* SECTION 2: Storage Destinations */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Destinations
                </h3>
              </div>

              <div className="space-y-2.5">
                {/* Google Drive */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">Google Drive</span>
                      <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold">
                        10-Day Rolling Off-site
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Saves daily to &quot;Flashcard Backups&quot; and prunes backups older than 10 days.
                      {activeEmail ? ` Connected as ${activeEmail}.` : ' Not connected.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAccountModalOpen(true)}
                    className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3 shrink-0 cursor-pointer"
                  >
                    {activeEmail ? 'Manage Google Drive' : 'Connect Google Drive'}
                  </button>
                </div>

                {/* IndexedDB Rolling Snapshots */}
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">On-Device Storage</span>
                      <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold">
                        IndexedDB ({formatBytes(status.storageUsedBytes)})
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Rolling 20 local snapshots with automatic GFS retention.
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 text-[var(--state-review)] shrink-0" />
                </div>

                {/* Local Folder Sync (Desktop Chromium only) */}
                {hasFsAccess && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)]">Local Folder Sync</span>
                        <span className="rounded-md bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold">
                          File System API
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {localFolderHandle
                          ? `Syncing to: ${localFolderHandle.name}`
                          : 'Sync snapshots and deck CSVs to a local folder.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {localFolderHandle && (
                        <button
                          type="button"
                          onClick={handleClearLocalFolder}
                          className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3 cursor-pointer"
                        >
                          Disconnect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handlePickLocalFolder}
                        className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3 cursor-pointer"
                      >
                        {localFolderHandle ? 'Change Folder' : 'Choose Folder'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Manual & Scheduled File Export */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                  <div className="space-y-0.5 min-w-0">
                    <span className="text-xs font-bold text-[var(--text-primary)]">Download Export</span>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      JSON snapshot plus Question,Answer CSV per deck.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportDownloads}
                    className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Download} type="download" className="h-4 w-4" />
                    <span>Export All Decks</span>
                  </button>
                </div>
              </div>
            </div>

            {/* SECTION 3: Snapshot Integrity & Restore + Storage Durability */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[var(--state-review)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Restore & Durability
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <HardDrive className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                  <span
                    className={cx(
                      'font-bold',
                      status.storagePersisted ? 'text-[var(--state-review)]' : 'text-amber-600 dark:text-amber-400',
                    )}
                  >
                    {status.storagePersisted ? 'Persisted' : 'Not Persisted'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRestoreModalOpen(true)}
                  className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[42px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <AnimatedMenuIcon icon={Database} type="document" className="h-4 w-4 text-[var(--accent)]" />
                  <span>View & Restore Snapshots</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestSandboxRestore}
                  className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[42px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <AnimatedMenuIcon icon={ShieldCheck} type="check" className="h-4 w-4 text-[var(--state-review)]" />
                  <span>Test Sandbox Restore</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecycleBinOpen(true)}
                  data-testid="settings-recycle-bin-btn"
                  className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[42px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 text-[var(--text-secondary)]" />
                  <span>30-Day Recycle Bin</span>
                </button>
              </div>
            </div>
          </div>

          {/* ================================================================ */}
          {/* TAB 3: REMINDERS & MAINTENANCE                                  */}
          {/* ================================================================ */}
          <div className={activeTab === 'reminders' ? 'space-y-4' : 'hidden'}>
            {/* SECTION: Daily Study Reminders */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className="h-4 w-4 text-[var(--accent)] shrink-0" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider truncate">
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
                  className="relative inline-flex h-11 w-11 sm:h-6 sm:w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span
                    className={cx(
                      'inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out',
                      reminderConfig.enabled ? 'bg-[var(--accent)]' : 'bg-slate-300 dark:bg-zinc-700',
                    )}
                  >
                    <span
                      className={cx(
                        'pointer-events-none inline-block h-5 w-5 rounded-full bg-white dark:bg-zinc-950 shadow-md transform ring-0 transition duration-200 ease-in-out',
                        reminderConfig.enabled ? 'translate-x-5' : 'translate-x-0',
                      )}
                    />
                  </span>
                </button>
              </div>

              {/* Preview Copy Pill - wrapped cleanly so it never overflows mobile */}
              <div
                data-testid="reminder-preview-copy"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 text-xs font-mono"
              >
                <span className="text-[var(--text-secondary)]">Preview:</span>
                <strong className="text-[var(--text-primary)] font-bold tabular-nums break-words">
                  {formatReminderBody(dueCountForReminder)}
                </strong>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1.5 text-xs min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Reminder Time (HH:MM)
                  </span>
                  <input
                    type="time"
                    data-testid="reminder-time-input"
                    aria-label="Reminder time"
                    value={reminderConfig.time}
                    onChange={(e) => handleReminderTimeChange(e.target.value)}
                    className="input min-h-[44px] sm:min-h-[42px] text-base font-mono tabular-nums w-full"
                  />
                </label>

                <div className="flex flex-col justify-between gap-1.5 text-xs min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Push Permission
                  </span>
                  <div className="flex items-center justify-between gap-2 min-h-[44px] sm:min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]">
                    <span className="font-mono text-xs font-semibold text-[var(--text-primary)] capitalize truncate">
                      {notificationPermission === 'unsupported' ? 'Browser Fallback' : notificationPermission}
                    </span>
                    {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                      <button
                        type="button"
                        data-testid="reminder-permission-btn"
                        onClick={handleRequestReminderPermission}
                        className="menu-item-interactive text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer min-h-[44px] sm:min-h-[36px] px-1 shrink-0"
                      >
                        Allow Push
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1.5 text-xs min-w-0">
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
                    className="input min-h-[44px] sm:min-h-[42px] text-base w-full"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs min-w-0">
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
                    className="input min-h-[44px] sm:min-h-[42px] text-base w-full"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  data-testid="send-test-reminder-btn"
                  onClick={handleSendTestReminder}
                  className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3.5 flex items-center gap-1.5 cursor-pointer"
                >
                  <AnimatedMenuIcon icon={Send} type="bell" className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Send test reminder</span>
                </button>

                {reminderConfig.email && (
                  <a
                    href={buildReminderMailtoUrl(reminderConfig.email, dueCountForReminder)}
                    data-testid="reminder-mailto-link"
                    className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[40px] px-3.5 inline-flex items-center gap-1.5"
                  >
                    <AnimatedMenuIcon icon={Mail} type="document" className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Email reminder link</span>
                  </a>
                )}
              </div>
            </div>

            {/* SECTION: Safe Deck Deduplication */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-500" />
                <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Deck Deduplication &amp; Cleanup
                </h3>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-normal break-words">
                Merge duplicate study sets from repeated CSV imports. Unique cards and intervals are preserved with an automatic pre-backup.
              </p>

              <div>
                <button
                  type="button"
                  onClick={handleDeduplicate}
                  disabled={isDeduplicating}
                  className="menu-item-interactive btn-secondary text-xs min-h-[44px] sm:min-h-[42px] px-4 w-full sm:w-auto flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  aria-label="Deduplicate Sets"
                >
                  <AnimatedMenuIcon icon={Sparkles} type="sparkles" className={cx('h-4 w-4 text-amber-500', isDeduplicating && 'animate-spin')} />
                  <span>{isDeduplicating ? 'Deduplicating...' : 'Deduplicate Sets'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Persistent Deployment Version ID */}
          <div className="pt-3 pb-1 text-center border-t border-[var(--border-subtle)] mt-4">
            <p
              data-testid="deployment-version-id"
              className="text-[11px] font-mono text-[var(--text-tertiary)] tracking-wide"
            >
              Build: {liveVersion}
            </p>
          </div>
        </div>
      </Modal>

      <RestoreModal
        open={restoreModalOpen}
        onClose={() => setRestoreModalOpen(false)}
      />

      <RecycleBinModal
        open={recycleBinOpen}
        onClose={() => setRecycleBinOpen(false)}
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
