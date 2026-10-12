import { useCallback, useMemo, useRef, useState } from 'react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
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
        className="relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-zinc-950"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4.5 dark:border-white/[0.06]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-sans text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-100">
                Batch Import & Sync CSV
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Updating <span className="font-semibold text-slate-700 dark:text-zinc-200">“{deck.name}”</span> ({deck.cards.length} current cards)
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="icon-btn"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
          {/* Step 1: Input Method Tabs */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                1. Provide Updated CSV Data
              </label>
              <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold dark:border-white/[0.08] dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setTab('upload')}
                  className={cx(
                    'rounded-md px-3 py-1 transition',
                    tab === 'upload' ? 'bg-white shadow-xs text-slate-900 dark:bg-zinc-800 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400',
                  )}
                >
                  Upload File
                </button>
                <button
                  type="button"
                  onClick={() => setTab('paste')}
                  className={cx(
                    'rounded-md px-3 py-1 transition',
                    tab === 'paste' ? 'bg-white shadow-xs text-slate-900 dark:bg-zinc-800 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400',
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
                      : 'border-slate-300 dark:border-white/[0.1] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)]',
                  )}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-zinc-900 dark:text-zinc-400 group-hover:bg-[var(--accent-primary)] group-hover:text-[var(--accent-foreground)] transition">
                    {fileName ? <Check className="h-5 w-5 text-emerald-500" /> : <Upload className="h-5 w-5" />}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {fileName ? fileName : 'Choose or drop a CSV / TSV file'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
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
                  className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/50 caret-blue-400 dark:border-white/[0.1] dark:bg-zinc-900/60 dark:text-zinc-100 whitespace-pre-wrap"
                />
              </div>
            )}

            {/* Header Detection Confirmation */}
            {parseResult?.headerRow && (
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer select-none bg-slate-50 dark:bg-zinc-900/60 p-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] mt-2.5">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 accent-[var(--accent-primary)] cursor-pointer"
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
              <div className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-zinc-900/60 mt-2.5">
                {parseResult.skipped === 0 && parsedCards.length > 0 ? (
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>✓ {parsedCards.length} of {parseResult.totalCardRows} cards parsed (0 skipped)</span>
                  </div>
                ) : parsedCards.length > 0 ? (
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>⚠ {parsedCards.length} of {parseResult.totalCardRows} cards parsed ({parseResult.skipped} skipped)</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-slate-400 dark:text-zinc-500">
                    <span>Awaiting valid card rows</span>
                  </div>
                )}
                <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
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
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      ⚠ {parseResult.malformedRows.length} line{parseResult.malformedRows.length === 1 ? '' : 's'} could not be parsed as Front/Back:
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] font-normal">
                    <span>{malformedExpanded ? 'Hide' : 'Review details'}</span>
                    {malformedExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </div>
                </button>

                {malformedExpanded && (
                  <div className="border-t border-rose-500/20 p-2.5 space-y-2 max-h-48 overflow-y-auto scrollbar-thin">
                    {parseResult.malformedRows.map((m, idx) => (
                      <div key={idx} className="rounded-lg bg-black/10 dark:bg-black/30 p-2 space-y-1">
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="font-bold text-rose-500">Line #{m.rowNumber}</span>
                          <span className="text-slate-500 dark:text-zinc-400">{m.reason}</span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-800 dark:text-zinc-200 bg-white/40 dark:bg-white/5 p-1 rounded border border-white/10 break-all select-text">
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
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 block mb-2.5">
              2. Choose Sync Mode
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Option 1: Smart Merge */}
              <div
                onClick={() => setSyncMode('merge')}
                className={cx(
                  'relative rounded-2xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'merge'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent-primary)]">
                      <GitMerge className="h-4 w-4" />
                      <span>Smart Merge</span>
                    </div>
                    <span className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-bold">
                      Recommended
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Preserves SM-2 retention & stats on existing cards. Updates edited definitions and appends new cards.
                  </p>
                </div>
              </div>

              {/* Option 2: Append */}
              <div
                onClick={() => setSyncMode('append')}
                className={cx(
                  'relative rounded-2xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'append'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-zinc-200 mb-2">
                    <PlusCircle className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>Append Only</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Adds all incoming cards as new cards to the bottom of the set. Existing cards remain untouched.
                  </p>
                </div>
              </div>

              {/* Option 3: Complete Overwrite */}
              <div
                onClick={() => setSyncMode('replace')}
                className={cx(
                  'relative rounded-2xl border p-4 cursor-pointer transition-all flex flex-col justify-between',
                  syncMode === 'replace'
                    ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-500/10 ring-2 ring-rose-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-zinc-900/40 dark:hover:border-white/20',
                )}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400 mb-2">
                    <AlertTriangle className="h-4 w-4" />
                    <span>Full Replace</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Flushes all current cards and starts fresh with this CSV. Resets spaced repetition history.
                  </p>
                </div>
              </div>
            </div>

            {/* Smart Merge Extra Option: Remove cards missing from CSV */}
            {syncMode === 'merge' && (
              <label className="mt-3 flex items-center gap-2 cursor-pointer text-xs text-slate-600 dark:text-zinc-400 select-none">
                <input
                  type="checkbox"
                  checked={removeMissing}
                  onChange={(e) => setRemoveMissing(e.target.checked)}
                  className="rounded border-slate-300 accent-[var(--accent-primary)] h-4 w-4"
                />
                <span>Remove cards not present in the new CSV ({diff?.removedCards.length ?? 0} missing)</span>
              </label>
            )}
          </div>

          {/* Step 3: Diff Breakdown Preview */}
          {parsedCards.length > 0 && diff && (
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-white/[0.06] dark:bg-zinc-900/60">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Diff Breakdown Preview
                </span>
                <span className="text-xs font-mono text-slate-400 dark:text-zinc-500">
                  {parsedCards.length} incoming cards
                </span>
              </div>

              {syncMode === 'merge' ? (
                <div className="flex flex-wrap gap-2 text-xs font-mono">
                  <span className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-600 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    +{diff.newCards.length} New to add
                  </span>
                  <span className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-600 dark:text-amber-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    ~{diff.updatedCards.length} Answers updated
                  </span>
                  <span className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 dark:border-white/[0.08] dark:bg-zinc-800 dark:text-zinc-300">
                    {diff.unchangedCards.length} Unchanged
                  </span>
                  {removeMissing && diff.removedCards.length > 0 && (
                    <span className="flex items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-600 dark:text-rose-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                      -{diff.removedCards.length} Removed
                    </span>
                  )}
                </div>
              ) : syncMode === 'append' ? (
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="rounded-lg border border-[var(--accent-primary)]/20 bg-[var(--accent-subtle)] px-2.5 py-1 font-semibold text-[var(--accent-primary)]">
                    +{parsedCards.length} New cards appended to bottom
                  </span>
                  <span className="text-slate-400">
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

              {/* Sample preview rows */}
              <div className="mt-3.5 max-h-40 overflow-y-auto rounded-xl border border-slate-200/80 bg-white dark:border-white/[0.06] dark:bg-zinc-950 p-2 text-xs space-y-1 scrollbar-thin">
                {parsedCards.slice(0, 5).map((c: ParsedCard, i: number) => (
                  <div key={i} className="flex items-start gap-2 py-1 px-1.5 rounded-md hover:bg-slate-50 dark:hover:bg-zinc-900/60">
                    <span className="font-mono text-slate-400 dark:text-zinc-600 w-6 shrink-0">#{i + 1}</span>
                    <span className="font-semibold text-slate-800 dark:text-zinc-200 truncate w-1/3 shrink-0 whitespace-pre-wrap">{c.front}</span>
                    <span className="text-slate-500 dark:text-zinc-400 truncate flex-1 whitespace-pre-wrap">{c.back}</span>
                  </div>
                ))}
                {parsedCards.length > 5 && (
                  <p className="text-center text-[11px] text-slate-400 dark:text-zinc-500 py-1">
                    ...and {parsedCards.length - 5} more cards
                  </p>
                )}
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
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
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
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-6 py-4 dark:border-white/[0.06] dark:bg-zinc-900/40">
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
              'btn-primary !px-5 !py-2.5 text-xs font-bold flex items-center gap-2 shadow-lg',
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
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
