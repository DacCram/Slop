import { useEffect, useMemo, useState } from 'react';
import { Archive, Download, RotateCcw, Settings2, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { FsrsWorkloadSimulatorCard } from './FsrsWorkloadSimulatorCard';
import type { Deck } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import {
  clampRetention,
  countSm2CardsPendingBridge,
  DEFAULT_DESIRED_RETENTION,
  getDeckDesiredRetention,
  getDeckScheduler,
  getGlobalDesiredRetention,
  getGlobalScheduler,
  isDeckSchedulerOverridden,
  MAX_DESIRED_RETENTION,
  MIN_DESIRED_RETENTION,
  setDeckDesiredRetention,
  setDeckScheduler,
  setDeckSchedulerOverride,
  type SchedulerType,
} from '../lib/fsrs';
import { cx } from '../lib/util';
import { getVacationStatus, pauseNewCardsForDays, resumeNewCards } from '../lib/features/vacationBacklog';
import { clearCasualModeState } from '../lib/casualMode';
import {
  deleteDeckBackupPoint,
  downloadDeckBackupJson,
  listDeckBackupPoints,
  saveDeckBackupPoint,
  type DeckBackupEntry,
} from '../lib/backup/deckBackup';
import { parseSnapshot, verifySnapshot } from '../lib/backup/snapshot';

interface DeckSettingsModalProps {
  open: boolean;
  deck: Deck | undefined;
  onClose: () => void;
  onDeleted?: () => void;
}

const RETENTION_PRESETS: readonly { label: string; value: number; testId: string }[] = [
  { label: '85%', value: 0.85, testId: 'retention-preset-85' },
  { label: '90%', value: 0.90, testId: 'retention-preset-90' },
  { label: '95%', value: 0.95, testId: 'retention-preset-95' },
];

export function DeckSettingsModal({ open, deck, onClose, onDeleted }: DeckSettingsModalProps) {
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [newPerDay, setNewPerDay] = useState(20);
  const [reviewsPerDay, setReviewsPerDay] = useState(200);
  const [scheduler, setScheduler] = useState<SchedulerType>('sm2');
  const [desiredRetention, setDesiredRetention] = useState<number>(DEFAULT_DESIRED_RETENTION);
  const [overrideGlobal, setOverrideGlobal] = useState<boolean>(false);
  const [confirm, setConfirm] = useState<'reset' | 'reset-casual' | 'delete' | null>(null);
  const [vacationNonce, setVacationNonce] = useState(0);
  const [deckBackups, setDeckBackups] = useState<DeckBackupEntry[]>([]);
  const vacationStatus = useMemo(() => getVacationStatus(), [vacationNonce, open]);

  const globalMode = useMemo(() => getGlobalScheduler(), [open]);
  const globalRetention = useMemo(() => getGlobalDesiredRetention(), [open]);

  useEffect(() => {
    if (open && deck) {
      setName(deck.name);
      setFolderId(deck.folderId || '');
      setNewPerDay(deck.settings.newPerDay);
      setReviewsPerDay(deck.settings.reviewsPerDay);
      const isOverridden = isDeckSchedulerOverridden(deck.id, deck.settings);
      setOverrideGlobal(isOverridden);
      setScheduler(getDeckScheduler(deck.id, deck.settings));
      setDesiredRetention(getDeckDesiredRetention(deck.id, deck.settings));
      setConfirm(null);
      setDeckBackups(listDeckBackupPoints(deck.id));
    }
  }, [open, deck]);

  const bridgeSummary = useMemo(() => {
    if (!deck) return { pendingCount: 0, fsrsGradedCount: 0 };
    const pendingCount = countSm2CardsPendingBridge(deck.cards);
    const fsrsGradedCount = deck.cards.filter(
      (c) => !c.hidden && ((c.fsrs && c.fsrs.reps > 0) || (c.history && c.history.some((h) => h.scheduler === 'fsrs'))),
    ).length;
    return { pendingCount, fsrsGradedCount };
  }, [deck]);

  if (!deck) return null;

  const save = () => {
    const cleanRetention = clampRetention(desiredRetention);
    const shouldOverride = globalMode === 'per-deck' ? true : overrideGlobal;
    setDeckSchedulerOverride(deck.id, shouldOverride);
    setDeckScheduler(deck.id, scheduler);
    setDeckDesiredRetention(deck.id, cleanRetention);
    store.updateDeckMeta(deck.id, {
      name,
      folderId: folderId || undefined,
      settings: {
        newPerDay: Math.max(0, Math.min(9999, Math.round(newPerDay) || 0)),
        reviewsPerDay: Math.max(0, Math.min(99999, Math.round(reviewsPerDay) || 0)),
        scheduler,
        desiredRetention: cleanRetention,
        overrideGlobal: shouldOverride,
      },
    });
    toast.push('Deck settings saved');
    onClose();
  };

  const retentionPercent = Math.round(clampRetention(desiredRetention) * 100);

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<Settings2 className="h-5 w-5" />}
      title="Deck settings"
      subtitle={`${deck.cards.length} cards${deck.source ? ` · from ${deck.source}` : ''}`}
      size="xl"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={save} disabled={!name.trim()}>
            Save changes
          </button>
        </>
      }
    >
      {/* Phones: one column (basics, scheduler, pause, backups, danger). Large screens: scheduler on the right. */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6">
        <div className="contents lg:flex lg:flex-col lg:gap-5">
        <div className="order-1 space-y-5">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Deck name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Course Folder</span>
          <select className="input cursor-pointer" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">No Course (Standalone)</option>
            {store.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">New cards / day</span>
            <input type="number" min={0} className="input" value={newPerDay} onChange={(e) => setNewPerDay(Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Max reviews / day</span>
            <input type="number" min={0} className="input" value={reviewsPerDay} onChange={(e) => setReviewsPerDay(Number(e.target.value))} />
          </label>
        </div>
        </div>
        </div>

        {/* Spaced Repetition Scheduler Selector */}
        <div className="order-2 lg:order-none lg:col-start-2 lg:row-start-1 lg:row-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset,var(--surface-subtle))] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary,theme(colors.slate.500))]">
              Spaced repetition scheduler
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted,theme(colors.slate.400))]">
              {scheduler === 'fsrs' ? `FSRS · ${retentionPercent}% target` : 'SM-2 default'}
            </span>
          </div>

          {/* Section 2 Step 2: Global Setting status & Override control */}
          {globalMode !== 'per-deck' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[var(--text-primary)]">
                  Global setting: {globalMode.toUpperCase()} ({Math.round(globalRetention * 100)}% target)
                </span>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  {overrideGlobal
                    ? 'Per-deck override is active for this deck'
                    : `Following global ${globalMode.toUpperCase()} schedule`}
                </p>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0">
                <input
                  type="checkbox"
                  data-testid="deck-scheduler-override-toggle"
                  checked={overrideGlobal}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setOverrideGlobal(checked);
                    if (!checked) {
                      setScheduler(globalMode);
                      setDesiredRetention(globalRetention);
                    }
                  }}
                  className="rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer"
                />
                <span>Override</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="scheduler-option-sm2"
              onClick={() => {
                if (globalMode !== 'per-deck' && !overrideGlobal) {
                  setOverrideGlobal(true);
                }
                setScheduler('sm2');
              }}
              className={cx(
                'min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left transition',
                scheduler === 'sm2'
                  ? 'border-[var(--accent-primary,theme(colors.stone.900))] bg-[var(--surface-card,theme(colors.white))] text-[var(--text-primary)] shadow-xs'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <div className="text-xs font-bold">SM-2 (Classic)</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted,theme(colors.slate.500))]">
                Fixed 1d to 6d step progression with ease multiplier
              </div>
            </button>

            <button
              type="button"
              data-testid="scheduler-option-fsrs"
              onClick={() => {
                if (globalMode !== 'per-deck' && !overrideGlobal) {
                  setOverrideGlobal(true);
                }
                setScheduler('fsrs');
              }}
              className={cx(
                'min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left transition',
                scheduler === 'fsrs'
                  ? 'border-[var(--accent-primary,theme(colors.stone.900))] bg-[var(--surface-card,theme(colors.white))] text-[var(--text-primary)] shadow-xs'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <div className="text-xs font-bold">FSRS (Modern Memory Model)</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted,theme(colors.slate.500))]">
                Adaptive stability and difficulty with target retention
              </div>
            </button>
          </div>

          {scheduler === 'fsrs' && (
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="deck-desired-retention"
                  className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary,theme(colors.slate.500))]"
                >
                  Desired retention
                </label>
                <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                  {retentionPercent}%
                </span>
              </div>

              <input
                id="deck-desired-retention"
                type="range"
                min={MIN_DESIRED_RETENTION}
                max={MAX_DESIRED_RETENTION}
                step={0.01}
                value={desiredRetention}
                onChange={(e) => setDesiredRetention(clampRetention(Number(e.target.value)))}
                className="w-full cursor-pointer accent-[var(--accent-primary)]"
                aria-label="Desired retention"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-muted,theme(colors.slate.500))]">
                  Presets (lower = fewer reviews, higher = stronger recall):
                </span>
                <div className="flex items-center gap-1.5">
                  {RETENTION_PRESETS.map((preset) => {
                    const active = Math.abs(desiredRetention - preset.value) < 0.005;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        data-testid={preset.testId}
                        onClick={() => setDesiredRetention(preset.value)}
                        className={cx(
                          'min-h-[32px] rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition',
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <FsrsWorkloadSimulatorCard
                cards={deck.cards}
                desiredRetention={desiredRetention}
                newPerDay={newPerDay}
                reviewsPerDay={reviewsPerDay}
              />

              {/* Section 3 Bug 4 Fix: Honest bridge status note */}
              <div
                data-testid="fsrs-bridge-note"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2.5 text-xs text-[var(--text-secondary)]"
              >
                {bridgeSummary.pendingCount > 0 ? (
                  <>
                    <span className="font-semibold text-[var(--text-primary)]">SM-2 bridge active: </span>
                    <span>
                      {bridgeSummary.pendingCount} card{bridgeSummary.pendingCount === 1 ? '' : 's'} with existing SM-2 progress will be mapped automatically into FSRS stability and difficulty upon first review. Switching back to SM-2 is lossless.
                    </span>
                  </>
                ) : bridgeSummary.fsrsGradedCount > 0 ? (
                  <>
                    <span className="font-semibold text-[var(--text-primary)]">Native FSRS active: </span>
                    <span>All cards now running native FSRS: SM-2 state preserved for rollback.</span>
                  </>
                ) : (
                  <span>
                    All {deck.cards.length} card{deck.cards.length === 1 ? '' : 's'} are currently new. Existing SM-2 intervals and ease factors bridge losslessly in either direction.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="contents lg:col-start-1 lg:flex lg:flex-col lg:gap-5">
        {/* Vacation / Pause New Cards */}
        <div className="order-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset,var(--surface-subtle))] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Vacation &amp; New Cards Pause
            </span>
            <span className="font-mono text-[11px] tabular-nums text-amber-400">
              {vacationStatus.active
                ? `Paused (${vacationStatus.daysRemaining}d left)`
                : 'Active (0d paused)'}
            </span>
          </div>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Pause new cards across study sessions while away so due cards don&apos;t overwhelm you upon return.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {[3, 7, 14].map((days) => (
              <button
                key={days}
                type="button"
                data-testid={`deck-pause-${days}d-btn`}
                onClick={() => {
                  pauseNewCardsForDays(days);
                  setVacationNonce((n) => n + 1);
                  toast.push(`New cards paused for ${days} days`, { kind: 'success' });
                }}
                className="min-h-[36px] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-amber-500/40 hover:bg-amber-500/10 transition cursor-pointer"
              >
                Pause {days} days
              </button>
            ))}

            {vacationStatus.active && (
              <button
                type="button"
                data-testid="deck-resume-new-btn"
                onClick={() => {
                  resumeNewCards();
                  setVacationNonce((n) => n + 1);
                  toast.push('New cards unpaused', { kind: 'success' });
                }}
                className="min-h-[36px] rounded-lg border border-amber-500/40 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 transition cursor-pointer"
              >
                Resume new cards now
              </button>
            )}
          </div>
        </div>

        {/* Specific Deck Backups */}
        <div className="order-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-inset,var(--surface-subtle))] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary,theme(colors.slate.500))]">
              Deck backups
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted,theme(colors.slate.400))]">
              {deckBackups.length} saved
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Save an isolated restore point or download a checksummed JSON backup of this deck with all card progress.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="deck-save-backup-btn"
              onClick={() => {
                const parentFolder = deck.folderId ? store.getFolder(deck.folderId) : undefined;
                saveDeckBackupPoint(deck, parentFolder);
                setDeckBackups(listDeckBackupPoints(deck.id));
                toast.push(`Saved restore point for “${deck.name}”`, { kind: 'success' });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition duration-150 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              Save restore point
            </button>
            <button
              type="button"
              data-testid="deck-download-backup-btn"
              onClick={() => {
                const parentFolder = deck.folderId ? store.getFolder(deck.folderId) : undefined;
                downloadDeckBackupJson(deck, parentFolder);
                toast.push(`Downloaded backup for “${deck.name}”`, { kind: 'success' });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition duration-150 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Download backup (.json)
            </button>
          </div>

          {deckBackups.length > 0 && (
            <div className="divide-y divide-stone-200 dark:divide-stone-800 border-t border-stone-200 dark:border-stone-800 pt-2">
              {deckBackups.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] tabular-nums text-[var(--text-primary)] truncate">
                      {new Date(entry.createdAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">{entry.cardCount} cards</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`deck-restore-backup-${entry.id}`}
                      onClick={() => {
                        const snap = parseSnapshot(entry.snapshotJson);
                        if (!verifySnapshot(snap) || !snap.data.decks[0]) {
                          toast.push('Deck backup failed integrity check', { kind: 'error' });
                          return;
                        }
                        store.restoreSingleDeck(snap.data.decks[0]);
                        toast.push(`Restored “${deck.name}” from restore point`, { kind: 'success' });
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-stone-300 dark:border-stone-700 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition duration-150 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteDeckBackupPoint(entry.id);
                        setDeckBackups(listDeckBackupPoints(deck.id));
                      }}
                      className="rounded-md p-1 text-[var(--text-muted)] hover:text-rose-500 transition duration-150 cursor-pointer"
                      aria-label="Delete restore point"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Danger zone */}
        <div className="order-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-4 dark:border-rose-500/20 dark:bg-rose-500/5">
          <p className="text-sm font-bold text-rose-700 dark:text-rose-300">Danger zone</p>
          {confirm === null && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-secondary !py-2 text-xs" onClick={() => setConfirm('reset')}>
                <RotateCcw className="h-4 w-4" /> Reset all progress
              </button>
              <button
                type="button"
                data-testid="deck-reset-casual-btn"
                className="btn-secondary !py-2 text-xs"
                onClick={() => setConfirm('reset-casual')}
              >
                <RotateCcw className="h-4 w-4" /> Reset Casual mode
              </button>
              <button className="btn-secondary !py-2 text-xs text-rose-600 dark:text-rose-400" onClick={() => setConfirm('delete')}>
                <Trash2 className="h-4 w-4" /> Delete deck
              </button>
            </div>
          )}
          {confirm && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="flex-1 text-slate-600 dark:text-slate-300">
                {confirm === 'reset'
                  ? 'All cards become New again and their history is cleared.'
                  : confirm === 'reset-casual'
                  ? 'Unhide all cards and reset Casual mode state for this deck.'
                  : `Move “${deck.name}” and its ${deck.cards.length} cards to the 30-day Recycle Bin?`}
              </span>
              <button className="btn-ghost !py-2 text-xs" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn-danger !py-2 text-xs"
                data-testid="deck-confirm-danger-btn"
                onClick={() => {
                  if (confirm === 'reset') {
                    store.resetCards(deck.id, 'all');
                    toast.push('Progress reset: all cards are new again', { kind: 'info' });
                    setConfirm(null);
                  } else if (confirm === 'reset-casual') {
                    clearCasualModeState(deck.id);
                    toast.push('Casual mode reset: all cards unhidden', { kind: 'info' });
                    setConfirm(null);
                  } else {
                    store.deleteDeck(deck.id);
                    toast.push(`Moved “${deck.name}” to Recycle Bin (kept 30 days)`, { kind: 'info' });
                    onClose();
                    onDeleted?.();
                  }
                }}
              >
                {confirm === 'reset'
                  ? 'Reset progress'
                  : confirm === 'reset-casual'
                  ? 'Reset Casual mode'
                  : 'Delete deck'}
              </button>
            </div>
          )}
        </div>
        </div>
      </div>
    </Modal>
  );
}
