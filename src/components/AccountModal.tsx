import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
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
    setConnectError(null);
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
      subtitle="Local-first synchronization across phone and laptop"
      size="md"
    >
      <div className="space-y-5 text-sm">
        {isConnected ? (
          // --- CONNECTED STATE ---
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">Connected Account</div>
                    <div className="text-xs text-[var(--text-muted)] font-mono">{email ?? 'Authenticated'}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Disconnect</span>
                </button>
              </div>

              {/* Status details */}
              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">Current State:</span>
                <span
                  className={cx(
                    'font-medium capitalize px-2 py-0.5 rounded-full text-[11px]',
                    status.state === 'synced' && 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                    status.state === 'syncing' && 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
                    status.state === 'offline' && 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                    (status.state === 'error' || status.state === 'reconnect-needed') &&
                      'bg-rose-500/15 text-rose-600 dark:text-rose-400',
                  )}
                >
                  {status.state.replace('-', ' ')}
                </span>
              </div>

              {status.lastSyncedAt && (
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>Last synced:</span>
                  <span className="font-mono">{new Date(status.lastSyncedAt).toLocaleTimeString()}</span>
                </div>
              )}

              {status.errorMessage && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs">
                  {status.errorMessage}
                </div>
              )}
            </div>

            {/* Sync Action */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleManualSync}
                disabled={isSyncing || status.state === 'syncing'}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 font-semibold text-white hover:opacity-90 transition disabled:opacity-50"
              >
                <RefreshCw className={cx('h-4 w-4', isSyncing && 'animate-spin')} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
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
                    'p-3 rounded-lg text-xs space-y-1',
                    migrationResult.success
                      ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300',
                  )}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {migrationResult.success ? (
                      <>
                        <ShieldCheck className="h-4 w-4" />
                        <span>Migration Succeeded & Verified!</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4" />
                        <span>Migration Failed</span>
                      </>
                    )}
                  </div>
                  {migrationResult.success ? (
                    <div>
                      Verified: {migrationResult.counts.decks} decks, {migrationResult.counts.cards} cards,{' '}
                      {migrationResult.counts.reviewLogs} reviews.
                    </div>
                  ) : (
                    <div>{migrationResult.error}</div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleRunMigration}
                disabled={isMigrating}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition disabled:opacity-50"
              >
                <Database className="h-4 w-4" />
                <span>{isMigrating ? 'Creating Snapshot & Migrating...' : 'Run Cloud Migration'}</span>
              </button>
            </div>
          </div>
        ) : (
          // --- NOT CONNECTED STATE ---
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
                <CloudOff className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-bold text-[var(--text-primary)]">Cloud Account Not Connected</h3>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Connect your account to sync cards between your phone and laptop seamlessly.
                </p>
              </div>

              {/* Method 1: Google OAuth (for Desktop & Web Browsers) */}
              <a
                href="/api/auth/google"
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 border border-slate-300 font-semibold px-4 py-2.5 shadow-xs hover:bg-slate-50 transition cursor-pointer"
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
                <span>Sign in with Google</span>
              </a>
            </div>

            {/* Method 2: Mobile PWA Setup Token (Vital for standalone home-screen PWA) */}
            <form onSubmit={handleConnectWithToken} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Key className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>Mobile PWA Setup Token</span>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Installed on iPhone or Android home screen? Connect directly using your personal setup token to avoid browser cookie and redirect issues.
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
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white hover:opacity-90 transition disabled:opacity-50"
              >
                <Key className="h-4 w-4" />
                <span>{isConnecting ? 'Verifying Token...' : 'Connect Device'}</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </Modal>
  );
}
