import { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  FileCheck2,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Modal } from './Modal';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import {
  diffSnapshot,
  getBackupManager,
  parseSnapshot,
  testRestore,
  verifySnapshot,
  type BackupMeta,
  type RestoreDiff,
  type Snapshot,
  type TestRestoreResult,
} from '../lib/backup';
import { cx } from '../lib/util';

interface RestoreModalProps {
  open: boolean;
  onClose: () => void;
  initialSnapshotText?: string;
}

export function RestoreModal({ open, onClose, initialSnapshotText }: RestoreModalProps) {
  const store = useStore();
  const toast = useToast();
  const manager = useMemo(() => getBackupManager(), []);

  const [snapshots, setSnapshots] = useState<BackupMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] = useState<Snapshot | null>(null);
  const [selectedMeta, setSelectedMeta] = useState<BackupMeta | null>(null);
  const [diff, setDiff] = useState<RestoreDiff | null>(null);
  const [testResult, setTestResult] = useState<TestRestoreResult | null>(null);
  const [restoreScope, setRestoreScope] = useState<'all' | 'single'>('all');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Load available snapshots from all destinations
  const loadSnapshots = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await manager.listSnapshots();
      setSnapshots(list);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadSnapshots();
      setSelectedSnapshot(null);
      setSelectedMeta(null);
      setDiff(null);
      setTestResult(null);
      setErrorMsg(null);

      if (initialSnapshotText) {
        handleSnapshotString(initialSnapshotText, 'Uploaded File');
      }
    }
  }, [open, initialSnapshotText]);

  const handleSnapshotString = (text: string, sourceName = 'File') => {
    try {
      setErrorMsg(null);
      const parsed = parseSnapshot(text);

      // Verify checksum immediately
      if (!verifySnapshot(parsed)) {
        setErrorMsg('Integrity verification failed: Checksum mismatch or corrupted data.');
        return;
      }

      let cardCount = 0;
      for (const d of parsed.data.decks ?? []) {
        cardCount += d.cards?.length ?? 0;
      }

      setSelectedSnapshot(parsed);
      setSelectedMeta({
        id: parsed.id,
        createdAt: parsed.createdAt,
        deckCount: parsed.data.decks?.length ?? 0,
        cardCount,
        checksum: parsed.checksum,
        source: sourceName,
      });

      // Compute core diff against live store
      const d = diffSnapshot(parsed, store.data);
      setDiff(d);

      if (parsed.data.decks && parsed.data.decks.length > 0) {
        setSelectedDeckId(parsed.data.decks[0].id);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSelectSnapshot = async (meta: BackupMeta) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      // Find destination that holds this snapshot
      let snap: Snapshot | null = null;
      for (const dest of manager.getDestinations()) {
        if (dest.readSnapshot) {
          try {
            snap = await dest.readSnapshot(meta.id);
            if (snap) break;
          } catch {
            // Check next destination
          }
        }
      }

      if (!snap) {
        throw new Error(`Could not load snapshot data for ID: ${meta.id}`);
      }

      // Verify checksum
      if (!verifySnapshot(snap)) {
        throw new Error('Integrity check failed: checksum mismatch on read.');
      }

      setSelectedSnapshot(snap);
      setSelectedMeta(meta);

      // Compute core diff
      const d = diffSnapshot(snap, store.data);
      setDiff(d);
      setTestResult(null);

      if (snap.data.decks && snap.data.decks.length > 0) {
        setSelectedDeckId(snap.data.decks[0].id);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      if (text) {
        handleSnapshotString(text, file.name);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunTestRestore = () => {
    if (!selectedSnapshot) return;
    try {
      const res = testRestore(selectedSnapshot);
      setTestResult(res);
      if (res.valid) {
        toast.push('Sandbox test restore passed! Checksum & counts verified.');
      } else {
        toast.push(`Sandbox test restore failed: ${res.error}`, { kind: 'error' });
      }
    } catch (err: unknown) {
      toast.push(err instanceof Error ? err.message : String(err), { kind: 'error' });
    }
  };

  const handleExecuteRestore = async () => {
    if (!selectedSnapshot) return;
    setIsRestoring(true);
    setErrorMsg(null);

    try {
      const opts = restoreScope === 'single' ? { deckId: selectedDeckId } : undefined;
      const res = await manager.restore(selectedSnapshot, opts);

      if (res.success) {
        // Hydrate store state
        store.replaceAll(manager.getRepository().getData());
        toast.push(
          `Restored ${res.restoredDeckCount} deck${res.restoredDeckCount === 1 ? '' : 's'} (${res.restoredCardCount} cards). Safety snapshot saved.`
        );
        onClose();
      } else {
        setErrorMsg(res.error ?? 'Restore failed');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Restore Backups & Safety Snapshots"
      subtitle="Preview changes with cryptographic tamper verification before restoring"
      icon={<Database className="h-5 w-5 text-indigo-500" />}
      size="xl"
      footer={
        selectedSnapshot ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedSnapshot(null);
                  setDiff(null);
                  setTestResult(null);
                }}
                className="btn-secondary text-xs min-h-[44px] px-3"
              >
                ← Back to Snapshots
              </button>
              <button
                type="button"
                onClick={handleRunTestRestore}
                className="btn-secondary text-xs min-h-[44px] px-3 flex items-center gap-1.5"
                title="Verify integrity in an isolated sandbox repository"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Test Restore
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary text-xs min-h-[44px] px-4"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteRestore}
                disabled={isRestoring}
                className="btn-primary text-xs min-h-[44px] px-5 flex items-center gap-1.5"
              >
                {isRestoring ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Confirm Restore
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between w-full">
            <label className="btn-secondary text-xs min-h-[44px] px-3 cursor-pointer flex items-center gap-1.5">
              <Upload className="h-4 w-4" />
              Upload Backup JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs min-h-[44px] px-4"
            >
              Close
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4 max-h-[70vh] overflow-y-auto px-1 py-1">
        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3.5 text-xs text-rose-600 dark:text-rose-400 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Verification Error</p>
              <p>{errorMsg}</p>
            </div>
          </div>
        )}

        {!selectedSnapshot ? (
          /* Snapshot Picker List */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                Available Snapshots ({snapshots.length})
              </span>
              <button
                type="button"
                onClick={loadSnapshots}
                disabled={loading}
                className="text-xs text-[var(--accent-primary)] hover:underline flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-2"
              >
                <RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />
                Refresh
              </button>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)] flex flex-col items-center gap-2">
                <RefreshCw className="h-6 w-6 animate-spin text-[var(--accent-primary)]" />
                Scanning storage destinations...
              </div>
            ) : snapshots.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center space-y-2">
                <Clock className="h-8 w-8 text-[var(--text-muted)] mx-auto opacity-50" />
                <p className="text-sm font-semibold text-[var(--text-primary)]">No snapshots found</p>
                <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                  Automatic backups run periodically. You can also upload a backup JSON file or click &quot;Back up now&quot; in Settings.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {snapshots.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[var(--text-primary)]">
                          {new Date(s.createdAt).toLocaleString(undefined, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                        <span className="rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-muted)] uppercase">
                          {s.source}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                        <span>{s.deckCount} deck{s.deckCount === 1 ? '' : 's'}</span>
                        <span>•</span>
                        <span>{s.cardCount} cards</span>
                        <span>•</span>
                        <span className="font-mono text-[10px] opacity-75">
                          SHA: {s.checksum.slice(0, 8)}…
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectSnapshot(s)}
                      className="btn-secondary text-xs min-h-[44px] px-3.5 flex items-center justify-center gap-1.5 shrink-0 self-stretch sm:self-auto"
                    >
                      <span>Preview & Restore</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Snapshot Diff & Confirmation Preview */
          <div className="space-y-4">
            {/* Meta summary card */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-xs font-bold text-[var(--text-primary)]">
                      Backup Snapshot from{' '}
                      {new Date(selectedSnapshot.createdAt).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'medium',
                      })}
                    </h4>
                    {selectedMeta?.source && (
                      <span className="rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] uppercase">
                        {selectedMeta.source}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono break-all">
                    Checksum: {selectedSnapshot.checksum}
                  </p>
                </div>
                <span className="rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-1 text-xs font-semibold flex items-center gap-1 shrink-0">
                  <FileCheck2 className="h-3.5 w-3.5" />
                  Verified
                </span>
              </div>
            </div>

            {/* Test Restore Sandbox Result if run */}
            {testResult && (
              <div
                className={cx(
                  'rounded-xl p-3 text-xs border',
                  testResult.valid
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300'
                )}
              >
                <div className="flex items-center gap-2 font-bold mb-1">
                  <ShieldCheck className="h-4 w-4" />
                  {testResult.valid ? 'Sandbox Test Restore Passed' : 'Sandbox Test Restore Failed'}
                </div>
                <p>
                  Schema v{testResult.schemaVersion} • {testResult.foldersCount} folders •{' '}
                  {testResult.decksCount} decks • {testResult.cardsCount} cards •{' '}
                  {testResult.reviewLogsCount} review log entries.
                </p>
                {testResult.error && <p className="font-mono mt-1 text-rose-600">{testResult.error}</p>}
              </div>
            )}

            {/* Core Diff Preview Breakdown */}
            {diff && (
              <div className="space-y-3">
                <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  Difference Against Current Live Data
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                      +{diff.counts.removedCards}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">To Restore</div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono">
                      {diff.counts.changedCards}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">Modified</div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono">
                      {diff.counts.addedCards}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">Created Since</div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-lg font-black text-[var(--text-primary)] font-mono">
                      {diff.counts.unchangedCards}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">Unchanged</div>
                  </div>
                </div>

                {/* Per-deck Diff Breakdown Table */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] overflow-hidden">
                  <div className="px-3.5 py-2 text-[11px] font-semibold text-[var(--text-muted)] bg-[var(--bg-app)] flex items-center justify-between">
                    <span>Deck Breakdown</span>
                    <span>Cards (Backup / Live)</span>
                  </div>
                  {diff.decks.map((d) => (
                    <div
                      key={d.deckId}
                      className="px-3.5 py-2.5 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-primary)] truncate">
                          {d.deckName}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          {d.counts.removed > 0 && `+${d.counts.removed} to restore `}
                          {d.counts.changed > 0 && `• ${d.counts.changed} modified `}
                          {d.counts.added > 0 && `• ${d.counts.added} new since`}
                        </p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-[var(--text-muted)] shrink-0">
                        {d.counts.snapshotTotal} / {d.counts.currentTotal}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Scope Selection: Restore All vs One Deck */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-3">
              <span className="text-xs font-semibold text-[var(--text-primary)] block">
                Select Restore Scope
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label
                  className={cx(
                    'flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer transition text-xs font-medium',
                    restoreScope === 'all'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-primary)]'
                  )}
                >
                  <input
                    type="radio"
                    name="scope"
                    value="all"
                    checked={restoreScope === 'all'}
                    onChange={() => setRestoreScope('all')}
                    className="accent-[var(--accent-primary)]"
                  />
                  <div>
                    <p className="font-semibold">Restore Everything</p>
                    <p className="text-[10px] opacity-80">All folders, decks, and cards</p>
                  </div>
                </label>

                <label
                  className={cx(
                    'flex items-center gap-2.5 p-3 rounded-lg border cursor-pointer transition text-xs font-medium',
                    restoreScope === 'single'
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-primary)]'
                  )}
                >
                  <input
                    type="radio"
                    name="scope"
                    value="single"
                    checked={restoreScope === 'single'}
                    onChange={() => setRestoreScope('single')}
                    className="accent-[var(--accent-primary)]"
                  />
                  <div>
                    <p className="font-semibold">Restore One Deck</p>
                    <p className="text-[10px] opacity-80">Preserves all other decks</p>
                  </div>
                </label>
              </div>

              {restoreScope === 'single' && (
                <div className="pt-2">
                  <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                    Choose Deck to Restore
                  </label>
                  <select
                    value={selectedDeckId}
                    onChange={(e) => setSelectedDeckId(e.target.value)}
                    className="input w-full text-xs min-h-[44px]"
                  >
                    {selectedSnapshot.data.decks?.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.cards?.length ?? 0} cards)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Non-negotiable safety notice */}
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <p>
                <strong>Safety Checkpoint:</strong> A verified snapshot of your current state is
                automatically recorded before restore. Nothing is overwritten silently.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
