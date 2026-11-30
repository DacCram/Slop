import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitMerge,
  PlusCircle,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { Deck, ParsedCard } from '../types';
import { parseImport } from '../lib/import';
import { computeSmartMergeDiff, type SmartMergeDiff } from '../lib/sync';
import { cx } from '../lib/util';

export type SyncMode = 'merge' | 'append' | 'replace';

interface BatchSyncModalProps {
  open: boolean;
  deck: Deck | null;
  onClose: () => void;
  onApply: (mode: SyncMode, cards: ParsedCard[], removeMissing?: boolean) => void;
}

export function BatchSyncModal({ open, deck, onClose, onApply }: BatchSyncModalProps) {
  const [tab, setTab] = useState<'upload' | 'paste'>('upload');
  const [syncMode, setSyncMode] = useState<SyncMode>('merge');
  const [removeMissing, setRemoveMissing] = useState(false);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [headerMode, setHeaderMode] = useState<'auto' | 'yes' | 'no'>('auto');
  const [malformedExpanded, setMalformedExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetState = useCallback(() => {
    setText('');
    setFileName(null);
    setSyncMode('merge');
    setRemoveMissing(false);
    setConfirmReplace(false);
    setHeaderMode('auto');
    setMalformedExpanded(false);
  }, []);

  const handleClose = () => {
    resetState();
    onClose();
  };

  useBodyScrollLock(open);
  const closeRef = useRef(handleClose);
  closeRef.current = handleClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleFile = async (file: File) => {
    try {
      const content = await file.text();
      setText(content);
      setFileName(file.name);
    } catch {
      // ignore
    }
  };

  // Parse cards from current text
  const parseResult = useMemo(() => {
    if (!text.trim()) return null;
    const res = parseImport(text);
    let cards: ParsedCard[] = res.cards.map((c) => ({
      front: c.question,
      back: c.answer,
      tags: c.tags ? c.tags.split(/\s+/).filter(Boolean) : [],
    }));

    if (headerMode === 'no' && res.hasHeader && res.headerColumns && res.headerColumns.length >= 2) {
      cards = [{ front: res.headerColumns[0], back: res.headerColumns[1], tags: [] }, ...cards];
    }

    return {
      cards,
      headerDetected: res.hasHeader,
      headerRow: res.headerColumns,
      skipped: res.reconciliation.counts.blank + res.reconciliation.counts.ignored + res.reconciliation.counts.attention,
      totalCardRows: res.cards.length + res.needsAttention.length,
      malformedRows: res.needsAttention.map((m) => ({
        rowNumber: m.lineNumber,
        rawText: m.raw,
        reason: m.message,
      })),
      delimiter: res.delimiter,
    };
  }, [text, headerMode]);

  const parsedCards = parseResult?.cards ?? [];

  // Compute diff against current deck
  const diff = useMemo<SmartMergeDiff | null>(() => {
    if (!deck || parsedCards.length === 0) return null;
    return computeSmartMergeDiff(deck.cards, parsedCards);
  }, [deck, parsedCards]);

  const handleApply = () => {
    if (!deck || parsedCards.length === 0) return;
    if (syncMode === 'replace' && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    onApply(syncMode, parsedCards, removeMissing);
    handleClose();
  };

  if (!open || !deck) return null;

  return (
    <div data-modal className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={handleClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-md"
      />

      {/* Modal Dialog */}
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        style={{ maxHeight: 'min(92dvh, calc(var(--visual-viewport-height, 100dvh) - 1rem))' }}
        className="relative z-10 flex w-full max-w-3xl flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-2xl backdrop-blur-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
              <RefreshCw className="h-5 w-5"/>
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                Batch Import & Sync CSV
              </h2>
              <p className="text-xs text-[var(--text-secondary)] line-clamp-2 break-words">
                Updating <span className="font-semibold text-[var(--text-secondary)]">“{deck.name}”</span> ({deck.cards.length} current cards)
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4"/>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6 scrollbar-thin">
          {/* Step 1: Input Method Tabs */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                1. Provide Updated CSV Data
              </label>
              <div className="flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setTab('upload')}
                  className={cx(
                    'rounded-full px-3 py-1 transition cursor-pointer',
                    tab === 'upload' ? 'bg-[var(--text-primary)] text-[var(--surface-base)] shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => setTab('paste')}
                  className={cx(
                    'rounded-full px-3 py-1 transition cursor-pointer',
                    tab === 'paste' ? 'bg-[var(--text-primary)] text-[var(--surface-base)] shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Paste Text
                </button>
              </div>
            </div>

            {tab === 'upload' ? (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                  }}
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleFile(f);
                  }}
                  className={cx(
                    'group flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition-all',
                    fileName
                      ? 'border-emerald-500/50 bg-emerald-500/5'
                      : 'border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)]',
                  )}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--text-secondary)] group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-foreground)] transition">
                    {fileName ? <Check className="h-5 w-5 text-emerald-500"/> : <Upload className="h-5 w-5"/>}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {fileName ? fileName : 'Choose or drop a CSV / TSV file'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Supports Gemini Notebook 2-column CSV, Quizlet, and Anki TSV
                    </p>
                  </div>
                  {fileName && (
                    <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                      {parsedCards.length} cards detected
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Paste question,answer rows here...&#10;What is accounting?,A process of recording...&#10;What is GAAP?,Generally Accepted Accounting Principles"
                  rows={4}
                  className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3.5 font-mono text-base sm:text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] caret-[var(--accent)] whitespace-pre-wrap"
                />
              </div>
            )}

            {/* Header Detection Confirmation */}
            {parseResult?.headerRow && (
              <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--text-secondary)] cursor-pointer select-none bg-[var(--surface-subtle)] p-2.5 rounded-xl border border-[var(--border-subtle)] mt-2.5">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] cursor-pointer"
                  checked={parseResult.headerDetected}
                  onChange={(e) => setHeaderMode(e.target.checked ? 'yes' : 'no')}
                />
                <span>
                  Skipped header row: “<span className="font-mono text-[var(--accent-primary)]">{parseResult.headerRow.slice(0, 2).join(',')}</span>” ({parsedCards.length} card rows detected)
                </span>
              </label>
            )}

            {/* Pre-Import Verification Counter */}
            {parseResult && text.trim() && (
              <div className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--surface-subtle)] mt-2.5">
                {parseResult.skipped === 0 && parsedCards.length > 0 ? (
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0"/>
                    <span>✓ {parsedCards.length} of {parseResult.totalCardRows} cards parsed (0 skipped)</span>
                  </div>
                ) : parsedCards.length > 0 ? (
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4 shrink-0"/>
                    <span>⚠ {parsedCards.length} of {parseResult.totalCardRows} cards parsed ({parseResult.skipped} skipped)</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
                    <span>Awaiting valid card rows</span>
                  </div>
                )}
                <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                  100% integrity check
                </span>
              </div>
            )}

            {/* Malformed Line Detection & Visual Warning Accordion */}
            {parseResult && parseResult.malformedRows.length > 0 && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 overflow-hidden text-xs mt-2.5">
                <button
                  type="button"
                  onClick={() => setMalformedExpanded((e) => !e)}
                  className="w-full flex items-center justify-between p-2.5 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/5 transition text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0"/>
                    <span>
                      ⚠ {parseResult.malformedRows.length} line{parseResult.malformedRows.length === 1 ? '' : 's'} could not be parsed as Front/Back:
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] font-normal">
                    <span>{malformedExpanded ? 'Hide' : 'Review details'}</span>
                    {malformedExpanded ? <ChevronUp className="h-3.5 w-3.5"/> : <ChevronDown className="h-3.5 w-3.5"/>}
                  </div>
                </button>

                {malformedExpanded && (
                  <div className="border-t border-rose-500/20 p-2.5 space-y-2 max-h-48 overflow-y-auto scrollbar-thin">
                    {parseResult.malformedRows.map((m, idx) => (
                      <div key={idx} className="rounded-lg bg-black/10 dark:bg-black/30 p-2 space-y-1">
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="font-bold text-rose-500">Line #{m.rowNumber}</span>
                          <span className="text-[var(--text-secondary)]">{m.reason}</span>
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-primary)] bg-white/40 dark:bg-white/5 p-1 rounded border border-white/10 break-all select-text">
                          {m.rawText}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Choose Sync Strategy */}
          <div>
            <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)] block mb-2.5">
              2. Choose Sync Mode
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Option 1: Smart Merge */}
              <div
                onClick={() => setSyncMode('merge')}
                className={cx(
                  'relative rounded-3xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'merge'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] shadow-[inset_0_0_0_1px_var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]',
                )}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent-primary)]">
                      <GitMerge className="h-4 w-4"/>
                      <span>Smart Merge</span>
                    </div>
                    <span className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent-subtle)] text-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold">
                      Recommended
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Preserves SM-2 retention & stats on existing cards. Updates edited definitions and appends new cards.
                  </p>
                </div>
              </div>

              {/* Option 2: Append */}
              <div
                onClick={() => setSyncMode('append')}
                className={cx(
                  'relative rounded-3xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'append'
                    ? 'border-[var(--accent)] bg-[var(--accent-subtle)] shadow-[inset_0_0_0_1px_var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]',
                )}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)] mb-2">
                    <PlusCircle className="h-4 w-4 text-[var(--accent-primary)]"/>
                    <span>Append Only</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Adds all incoming cards as new cards to the bottom of the set. Existing cards remain untouched.
                  </p>
                </div>
              </div>

              {/* Option 3: Complete Overwrite */}
              <div
                onClick={() => setSyncMode('replace')}
                className={cx(
                  'relative rounded-3xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'replace'
                    ? 'border-rose-500 bg-rose-500/10 shadow-[inset_0_0_0_1px_rgb(244_63_94)]'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-card)] hover:border-[var(--border-strong)]',
                )}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 mb-2">
                    <AlertTriangle className="h-4 w-4"/>
                    <span>Full Replace</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Flushes all current cards and starts fresh with this CSV. Resets spaced repetition history.
                  </p>
                </div>
              </div>
            </div>

            {/* Smart Merge Extra Option: Remove cards missing from CSV */}
            {syncMode === 'merge' && (
              <label className="mt-3 flex items-center gap-2 cursor-pointer text-xs text-[var(--text-secondary)] select-none">
                <input
                  type="checkbox"
                  checked={removeMissing}
                  onChange={(e) => setRemoveMissing(e.target.checked)}
                  className="rounded border-[var(--border-strong)] accent-[var(--accent-primary)] h-4 w-4"
                />
                <span>Remove cards not present in the new CSV ({diff?.removedCards.length ?? 0} missing)</span>
              </label>
            )}
          </div>

          {/* Step 3: Diff Breakdown Preview */}
          {parsedCards.length > 0 && diff && (
            <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Diff Breakdown Preview
                </span>
                <span className="text-xs font-mono text-[var(--text-tertiary)]">
                  {parsedCards.length} incoming cards
                </span>
              </div>

              {syncMode === 'merge' ? (
                <div className="flex flex-wrap gap-2 text-xs font-mono">
                  <span className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-600 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>
                    +{diff.newCards.length} New to add
                  </span>
                  <span className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-600 dark:text-amber-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500"/>
                    ~{diff.updatedCards.length} Answers updated
                  </span>
                  <span className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1 font-medium text-[var(--text-secondary)]">
                    {diff.unchangedCards.length} Unchanged
                  </span>
                  {removeMissing && diff.removedCards.length > 0 && (
                    <span className="flex items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-600 dark:text-rose-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500"/>
                      -{diff.removedCards.length} Removed
                    </span>
                  )}
                </div>
              ) : syncMode === 'append' ? (
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="rounded-lg border border-[var(--accent-primary)]/20 bg-[var(--accent-subtle)] px-2.5 py-1 font-semibold text-[var(--accent-primary)]">
                    +{parsedCards.length} New cards appended to bottom
                  </span>
                  <span className="text-[var(--text-tertiary)]">
                    (Total after sync: {deck.cards.length + parsedCards.length})
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-600 dark:text-rose-400">
                    Replaces all {deck.cards.length} cards with {parsedCards.length} cards
                  </span>
                </div>
              )}

              {/* Parsed Cards Preview */}
              <div className="mt-3.5 max-h-60 overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 text-xs space-y-1 scrollbar-thin">
                {parsedCards.map((c: ParsedCard, i: number) => (
                  <div key={i} className="flex items-start gap-2 py-1 px-1.5 rounded-md hover:bg-[var(--surface-subtle)]">
                    <span className="font-mono text-[var(--text-tertiary)] w-6 shrink-0">#{i + 1}</span>
                    <span className="font-semibold text-[var(--text-primary)] truncate w-1/3 shrink-0 whitespace-pre-wrap">{c.front}</span>
                    <span className="text-[var(--text-secondary)] truncate flex-1 whitespace-pre-wrap">{c.back}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Confirm replace banner */}
          {syncMode === 'replace' && confirmReplace && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-3"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5"/>
              <div>
                <p className="font-bold">Are you sure you want to overwrite all existing cards?</p>
                <p className="mt-1 leading-relaxed">
                  This will permanently clear spaced repetition intervals, ease factors, and review histories for this deck.
                </p>
              </div>
            </motion.div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 py-3.5 sm:px-6" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.875rem)' }}>
          <button
            type="button"
            onClick={handleClose}
            className="btn-ghost text-xs font-semibold"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={parsedCards.length === 0}
            onClick={handleApply}
            className={cx(
              'btn-primary !rounded-full !px-5 !py-2.5 text-xs font-bold flex items-center gap-2 shadow-lg min-w-0 disabled:opacity-40',
              syncMode === 'replace' && confirmReplace && '!bg-rose-600 hover:!bg-rose-500 shadow-rose-500/20',
            )}
          >
            <span>
              {syncMode === 'replace'
                ? confirmReplace
                  ? `Yes, Overwrite (${parsedCards.length} Cards)`
                  : 'Overwrite Cards…'
                : syncMode === 'append'
                ? `Append ${parsedCards.length} Cards`
                : `Apply Smart Merge (${parsedCards.length} Cards)`}
            </span>
            <ArrowRight className="h-4 w-4"/>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
