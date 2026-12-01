import { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  Download,
  ExternalLink,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import {
  buildNotesBackupSnapshot,
  verifyNotesBackupSnapshot,
  type NotesDriveBackupMeta,
} from '../backup/driveBackup';
import { useNotes } from '../data/NotesContext';
import { triggerFileDownload } from '../features/exportPage';

interface BackupRestoreModalProps {
  open: boolean;
  onClose: () => void;
}

export function BackupRestoreModal({ open, onClose }: BackupRestoreModalProps) {
  const {
    getAllState,
    restoreFullBackupState,
    activeNotebooks,
    activePages,
    isAuthenticated,
    driveLastBackupAt,
    startGoogleSignIn,
    backUpToDriveNow,
    listDriveBackups,
    restoreFromDriveBackup,
  } = useNotes();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [driveBackups, setDriveBackups] = useState<NotesDriveBackupMeta[]>([]);

  const refreshDriveList = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingList(true);
    try {
      const items = await listDriveBackups();
      setDriveBackups(items);
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, [isAuthenticated, listDriveBackups]);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    void refreshDriveList();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, refreshDriveList]);

  if (!open) return null;

  const handleDriveBackupNow = async () => {
    setDriveBusy(true);
    setStatusMsg(null);
    const res = await backUpToDriveNow();
    setDriveBusy(false);
    if (res.success) {
      setStatusMsg('Saved backup to Google Drive ("Slopnotes Backups", 10-day rolling).');
      await refreshDriveList();
    } else {
      setStatusMsg(res.error ?? 'Drive backup failed.');
    }
  };

  const handleDriveRestore = async (meta: NotesDriveBackupMeta) => {
    if (
      !confirm(
        `Restore snapshot from ${new Date(meta.createdAt || meta.createdTime).toLocaleString()}?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await restoreFromDriveBackup(meta.id);
      setStatusMsg(`Restored ${res.notebookCount} notebooks and ${res.pageCount} pages from Drive.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLocalExport = () => {
    const snap = buildNotesBackupSnapshot(getAllState());
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    triggerFileDownload(blob, `slopnotes-backup-${new Date().toISOString().slice(0, 10)}.json`);
    setStatusMsg(`Exported local backup (${snap.notebookCount} notebooks, ${snap.pageCount} pages).`);
  };

  const handleLocalRestore = async (file: File) => {
    setBusy(true);
    try {
      const json = JSON.parse(await file.text());
      const verified = verifyNotesBackupSnapshot(json);
      if (!verified) throw new Error('Invalid or corrupted SlopNotes backup file.');
      await restoreFullBackupState(verified.state);
      setStatusMsg(`Restored ${verified.notebookCount} notebooks and ${verified.pageCount} pages.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="backup-restore-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="sn-sheet-host fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sn-sheet lg-surface-strong max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-[32px] p-6 text-[var(--sn-ink)] sn-scrollbar-thin"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <div>
            <h2 className="sn-serif text-2xl font-medium">Backups &amp; Restore</h2>
            <p className="text-xs text-[var(--sn-muted)]">
              {activeNotebooks.length} notebooks and {activePages.length} pages stored locally in IndexedDB.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backup modal"
            className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-5 text-xs">
          {/* Section 1: Google Drive 10-Day Rolling Backups */}
          <div className="space-y-3 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-[var(--sn-accent)]" />
                <span className="font-semibold">Google Drive Backups (10-Day Rolling)</span>
              </div>
              <a
                href="https://drive.google.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
              >
                Open Drive <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <p className="leading-relaxed text-[var(--sn-muted)]">
              Automatic daily snapshots are saved in your{' '}
              <strong className="text-[var(--sn-ink)]">Slopnotes Backups</strong> folder with a
              10-day rolling retention loop (oldest day is pruned once day 11 lands).
            </p>

            {isAuthenticated ? (
              <div className="space-y-3">
                {driveLastBackupAt && (
                  <div className="text-[11px] text-[var(--sn-muted)]">
                    Last Drive backup: {new Date(driveLastBackupAt).toLocaleString()}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="btn-drive-backup-now"
                    disabled={driveBusy}
                    onClick={() => void handleDriveBackupNow()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-4 py-2 font-semibold text-[var(--sn-active-ink)] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                    {driveBusy ? 'Backing up...' : 'Back up to Drive now'}
                  </button>
                  <button
                    type="button"
                    disabled={loadingList}
                    onClick={() => void refreshDriveList()}
                    className="lg-pill inline-flex items-center gap-1.5 px-4 py-2 font-medium text-[var(--sn-ink)] disabled:opacity-50"
                  >
                    {loadingList ? 'Refreshing...' : 'Refresh List'}
                  </button>
                </div>

                {driveBackups.length > 0 && (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pt-1 sn-scrollbar-thin">
                    {driveBackups.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-[16px] bg-[var(--sn-glass-strong)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{item.name}</div>
                          <div className="text-[11px] text-[var(--sn-muted)]">
                            {new Date(item.createdAt || item.createdTime).toLocaleString()}
                            {item.notebookCount > 0 ? ` · ${item.notebookCount} nb · ${item.pageCount} pg` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDriveRestore(item)}
                          className="lg-pill inline-flex shrink-0 items-center gap-1 px-3 py-1 font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-glass-bg-hover)] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" /> Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void startGoogleSignIn()}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--sn-active-bg)] px-5 py-2.5 font-semibold text-[var(--sn-active-ink)]"
              >
                <Cloud className="h-3.5 w-3.5" /> Connect Google Drive
              </button>
            )}
          </div>

          {/* Section 2: Local .json Export & Restore */}
          <div className="space-y-3 border-t border-[var(--sn-glass-border)] pt-4">
            <div className="flex items-center gap-3 rounded-[22px] bg-[var(--sn-surface-soft)] p-3.5 text-[var(--sn-muted)]">
              <span className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-accent)]">
                <HardDrive className="h-4 w-4" />
              </span>
              <span>
                Export a portable <code className="font-mono text-[var(--sn-ink)]">.json</code> snapshot
                anytime to back up or transfer your notebooks locally.
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="btn-local-backup-export"
                onClick={handleLocalExport}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-5 py-2.5 font-semibold text-[var(--sn-active-ink)]"
              >
                <Download className="h-3.5 w-3.5" /> Export .json Backup
              </button>

              <label className="lg-pill inline-flex cursor-pointer items-center gap-1.5 px-5 py-2.5 font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-glass-bg-hover)]">
                <Upload className="h-3.5 w-3.5" /> {busy ? 'Restoring...' : 'Restore .json File'}
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleLocalRestore(f);
                  }}
                />
              </label>
            </div>
          </div>

          {statusMsg && (
            <div className="rounded-[18px] bg-[var(--sn-surface-soft)] px-3.5 py-2.5 text-xs text-[var(--sn-ink)]">
              {statusMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
