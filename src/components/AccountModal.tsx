import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Database,
  ExternalLink,
  FolderCheck,
  Key,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from './Modal';
import { getRepository } from '../lib/repo';
import {
  connectWithSetupToken,
  disconnectAccount,
  getSyncAdapter,
  getSyncUserEmail,
  migrateToCloud,
  type MigrationResult,
  type SyncStatusInfo,
} from '../lib/sync/index';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getDriveUserEmail,
  getStoredDriveClientId,
  getStoredDriveToken,
  isDriveConnected,
  renewDriveTokenSilently,
  setStoredDriveClientId,
} from '../lib/backup/googleDriveAuth';
import { getBackupManager } from '../lib/backup';
import { useToast } from '../store/ToastContext';
import { cx } from '../lib/util';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
}

export function AccountModal({ open, onClose }: AccountModalProps) {
  const toast = useToast();
  const adapter = getSyncAdapter();

  const [status, setStatus] = useState<SyncStatusInfo>(() => adapter.getStatus());
  const [email, setEmail] = useState<string | null>(() => getSyncUserEmail());
  const [isSyncing, setIsSyncing] = useState(false);

  // Google Drive client state
  const [driveEmail, setDriveEmail] = useState<string | null>(() => getDriveUserEmail());
  const [isDriveAuth, setIsDriveAuth] = useState<boolean>(() => isDriveConnected());
  const [driveClientId, setDriveClientId] = useState<string>(() => getStoredDriveClientId());
  const [showClientIdInput, setShowClientIdInput] = useState(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isBackingUpDrive, setIsBackingUpDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Setup token form state
  const [setupTokenInput, setSetupTokenInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  // Cloud migration state
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationResult, setMigrationResult] = useState<MigrationResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatus(adapter.getStatus());
    setEmail(getSyncUserEmail());
    setDriveEmail(getDriveUserEmail());
    setIsDriveAuth(isDriveConnected());
    setDriveClientId(getStoredDriveClientId());
    setConnectError(null);
    setDriveError(null);
    setMigrationResult(null);

    const unsubscribe = adapter.subscribe((newStatus: SyncStatusInfo) => {
      setStatus(newStatus);
      setEmail(getSyncUserEmail());
    });

    return () => {
      unsubscribe();
    };
  }, [open, adapter]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const ok = await adapter.syncNow();
      if (ok) {
        toast.push('Sync completed successfully');
      } else {
        const s = adapter.getStatus();
        toast.push(`Sync failed: ${s.errorMessage ?? s.reconnectReason ?? 'Unknown error'}`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConnectGoogleDrive = async (idOverride?: string) => {
    setIsConnectingDrive(true);
    setDriveError(null);
    try {
      const res = await connectGoogleDrive(idOverride);
      if (res.missingClientId) {
        setShowClientIdInput(true);
      } else if (res.success) {
        setDriveEmail(res.email || 'Google User');
        setIsDriveAuth(true);
        setShowClientIdInput(false);
        toast.push(`✓ Connected to Google Drive as ${res.email}! Backup created in "Flashcard Backups" folder.`);
      } else if (res.error) {
        setDriveError(res.error);
      }
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleDisconnectGoogleDrive = () => {
    if (confirm('Disconnect from Google Drive? Your existing backup files on Google Drive will remain safe.')) {
      disconnectGoogleDrive();
      setDriveEmail(null);
      setIsDriveAuth(false);
      toast.push('Disconnected from Google Drive');
    }
  };

  const handleDriveBackupNow = async () => {
    setIsBackingUpDrive(true);
    try {
      if (!getStoredDriveToken() && isDriveConnected()) {
        await renewDriveTokenSilently();
      }
      const manager = getBackupManager();
      const res = await manager.runBackup();
      if (res.success) {
        toast.push('✓ Backup successfully saved to Google Drive ("Flashcard Backups" folder)!');
      } else {
        toast.push(`Backup failed: ${res.error || 'Unknown error'}`);
      }
    } finally {
      setIsBackingUpDrive(false);
    }
  };

  const handleConnectWithToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupTokenInput.trim() || !emailInput.trim()) {
      setConnectError('Please enter both your setup token and email address.');
      return;
    }

    setIsConnecting(true);
    setConnectError(null);

    try {
      const res = await connectWithSetupToken(setupTokenInput.trim(), emailInput.trim());
      if (res.success) {
        toast.push('Connected successfully to cloud account');
        setEmail(getSyncUserEmail());
        setSetupTokenInput('');
        await adapter.syncNow();
      } else {
        setConnectError(res.error ?? 'Authentication failed');
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = () => {
    if (confirm('Disconnect from cloud sync? Your local cards and review history will remain safe on this device.')) {
      disconnectAccount();
      setEmail(null);
      toast.push('Disconnected from cloud account');
    }
  };

  const handleRunMigration = async () => {
    setIsMigrating(true);
    try {
      const result = await migrateToCloud({
        repository: getRepository(),
        adapter,
      });
      setMigrationResult(result);
      if (result.success) {
        toast.push('Cloud migration completed and verified!');
      } else {
        toast.push(`Migration failed: ${result.error}`);
      }
    } finally {
      setIsMigrating(false);
    }
  };

  const isConnected = !!adapter.getAuthToken();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Cloud className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>Account & Cloud Sync</span>
        </div>
      }
      subtitle="Local-first synchronization and off-site Google Drive backups"
      size="md"
    >
      <div className="space-y-5 text-sm">
        {/* ========================================================= */}
        {/* SECTION 1: GOOGLE DRIVE BACKUP (PRIMARY OFF-SITE SAFETY) */}
        {/* ========================================================= */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderCheck className="h-5 w-5 text-emerald-500" />
              <h3 className="font-bold text-[var(--text-primary)]">Google Drive Backups</h3>
            </div>
            {isDriveAuth && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="h-3 w-3" />
                Connected
              </span>
            )}
          </div>

          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Saves automatic timestamped JSON snapshots and per-deck CSV spreadsheets directly to your personal Google Drive in the{' '}
            <strong className="text-[var(--text-primary)]">Flashcard Backups</strong> folder with a 7-day rolling retention loop (keeps a max of 7 days, replacing Day 1&apos;s backup as new backups are made). You can open and restore them anytime if anything goes wrong.
          </p>

          {driveError && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{driveError}</span>
            </div>
          )}

          {isDriveAuth ? (
            /* --- CONNECTED TO DRIVE --- */
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between rounded-xl bg-[var(--surface-subtle)] p-3 border border-[var(--border-subtle)]">
                <div>
                  <p className="text-xs font-bold text-[var(--text-primary)]">{driveEmail}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">Target: drive.google.com / Flashcard Backups</p>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnectGoogleDrive}
                  className="text-xs text-rose-500 hover:text-rose-600 font-medium px-2 py-1 rounded-md hover:bg-rose-500/10 transition"
                >
                  Disconnect
                </button>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDriveBackupNow}
                  disabled={isBackingUpDrive}
                  className="flex-1 min-h-[40px] h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold text-xs px-3 py-2 hover:opacity-90 transition disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={cx('h-3.5 w-3.5 text-[var(--accent-foreground)]', isBackingUpDrive && 'animate-spin')} />
                  <span>{isBackingUpDrive ? 'Backing up...' : 'Back up now'}</span>
                </button>

                <a
                  href="https://drive.google.com"
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[40px] h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] font-semibold text-xs px-3.5 py-2 hover:bg-[var(--surface-subtle)] transition shrink-0 whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                  <span>Open Drive</span>
                </a>
              </div>
            </div>
          ) : (
            /* --- NOT CONNECTED TO DRIVE --- */
            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={() => handleConnectGoogleDrive(driveClientId)}
                disabled={isConnectingDrive}
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 border border-slate-300 font-semibold px-4 py-2.5 shadow-xs hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>{isConnectingDrive ? 'Connecting to Google...' : 'Sign in with Google (Connect Google Drive)'}</span>
              </button>

              {/* Collapsible Client ID Config for custom Google Cloud projects */}
              {showClientIdInput ? (
                <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">Google Cloud OAuth Client ID</span>
                    <button
                      type="button"
                      onClick={() => setShowClientIdInput(false)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Hide
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Paste your Web Application OAuth Client ID from Google Cloud Console (with scope <code className="text-[10px]">drive.file</code> and origin <code className="text-[10px]">http://localhost:5173</code>):
                  </p>
                  <input
                    type="text"
                    value={driveClientId}
                    onChange={(e) => {
                      setDriveClientId(e.target.value);
                      setStoredDriveClientId(e.target.value);
                    }}
                    placeholder="xxxx-xxxx.apps.googleusercontent.com"
                    className="w-full min-h-[40px] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] focus:outline-hidden focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => handleConnectGoogleDrive(driveClientId)}
                    disabled={!driveClientId.trim() || isConnectingDrive}
                    className="w-full min-h-[40px] rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold text-xs py-1.5 hover:opacity-90 transition disabled:opacity-50"
                  >
                    Save & Authorize Google Drive
                  </button>
                </div>
              ) : (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setShowClientIdInput(true)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] transition"
                  >
                    Custom Google Cloud OAuth Client ID? Click to configure
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ========================================================= */}
        {/* SECTION 2: MULTI-DEVICE CLOUD SYNC (OPTIONAL PWA SYNC)   */}
        {/* ========================================================= */}
        {isConnected ? (
          // --- CONNECTED TO CLOUD SYNC ---
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[var(--text-primary)]">Connected Account</h3>
                    <p className="text-xs text-[var(--text-muted)]">{email || 'Authenticated User'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="flex items-center gap-1 text-xs text-rose-500 hover:text-rose-600 font-medium px-2 py-1 rounded-md hover:bg-rose-500/10 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-subtle)] text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">Current State:</span>
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)] mt-0.5">
                    <span
                      className={cx(
                        'h-2 w-2 rounded-full',
                        status.state === 'synced' && 'bg-emerald-500',
                        status.state === 'syncing' && 'bg-blue-500 animate-pulse',
                        status.state === 'offline' && 'bg-amber-500',
                        status.state === 'error' && 'bg-rose-500'
                      )}
                    />
                    <span className="capitalize">{status.state}</span>
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Pending Uploads:</span>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                    {status.pendingCount} record{status.pendingCount !== 1 ? 's' : ''}
                  </p>
                </div>
              </div>

              {status.errorMessage && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{status.errorMessage}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleManualSync}
                disabled={isSyncing}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-xs py-2 hover:bg-[var(--surface-subtle)] transition disabled:opacity-50"
              >
                <RefreshCw className={cx('h-4 w-4', isSyncing && 'animate-spin')} />
                <span>{isSyncing ? 'Synchronizing...' : 'Sync Now'}</span>
              </button>
            </div>

            {/* Cloud Migration Box */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Database className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>One-Time Cloud Migration</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Upload your local cards, folders, and review logs to your cloud account. An immutable backup snapshot with SHA-256 checksum is taken first. Your local copy is never deleted.
              </p>

              {migrationResult && (
                <div
                  className={cx(
                    'p-3 rounded-lg border text-xs space-y-1',
                    migrationResult.success
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300'
                  )}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {migrationResult.success ? (
                      <>
                        <ShieldCheck className="h-4 w-4 text-emerald-500" />
                        <span>Migration Successful</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-rose-500" />
                        <span>Migration Failed</span>
                      </>
                    )}
                  </div>
                  {migrationResult.success ? (
                    <p>
                      Migrated {migrationResult.counts.decks} decks, {migrationResult.counts.cards} cards, and{' '}
                      {migrationResult.counts.reviewLogs} review entries with verified SHA-256 integrity.
                    </p>
                  ) : (
                    <p>{migrationResult.error}</p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleRunMigration}
                disabled={isMigrating}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-xs py-2 hover:bg-[var(--surface-subtle)] transition disabled:opacity-50"
              >
                <Database className={cx('h-4 w-4', isMigrating && 'animate-spin')} />
                <span>{isMigrating ? 'Migrating Dataset...' : 'Run Cloud Migration'}</span>
              </button>
            </div>
          </div>
        ) : (
          // --- NOT CONNECTED TO CLOUD SYNC ---
          <div className="space-y-3">
            {/* Mobile PWA Setup Token */}
            <form onSubmit={handleConnectWithToken} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Key className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>Cross-Device PWA Sync Token (Optional)</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Installed on iPhone or Android home screen? Connect using your personal setup token to synchronize reviews across multiple devices.
              </p>

              {connectError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{connectError}</span>
                </div>
              )}

              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Your Email
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="student@example.com"
                    required
                    className="w-full min-h-[44px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-hidden focus:border-[var(--accent-primary)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Personal Setup Token
                  </label>
                  <input
                    type="password"
                    value={setupTokenInput}
                    onChange={(e) => setSetupTokenInput(e.target.value)}
                    placeholder="Paste setup token from server env"
                    required
                    className="w-full min-h-[44px] font-mono rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-hidden focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isConnecting}
                className="w-full min-h-[44px] rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-xs py-2 hover:bg-[var(--surface-subtle)] transition disabled:opacity-50"
              >
                {isConnecting ? 'Connecting...' : 'Connect Setup Token'}
              </button>
            </form>
          </div>
        )}
      </div>
    </Modal>
  );
}
