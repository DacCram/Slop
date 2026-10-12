import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ClipboardPaste, FileSpreadsheet, FileUp, RotateCcw, Upload, X, Zap } from 'lucide-react';
import { Modal } from './Modal';
import { deckNameFromFile, parseFlashcards } from '../lib/csv';
import { findDuplicateGroups, resolveDuplicates, type DuplicateGroup } from '../lib/duplicates';
import type { ParsedCard } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { cx } from '../lib/util';
import { getBackupManager } from '../lib/backup';

export interface ImportSeed {
  text: string;
  fileName: string;
  size: number;
  nonce: number;
}

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  seed: ImportSeed | null;
  onPickFile: (file: File) => void;
  onImported: (deckId: string) => void;
  defaultTargetDeckId?: string | null;
  defaultFolderId?: string | null;
}

const PASTE_PLACEHOLDER = `What is accounting?,"A process of recording, analysing and summarising transactions of an entity."
Who are the primary users of financial statements?,"Existing and potential investors, lenders, and other creditors."

Tab-separated (Quizlet / Anki export) also works:
Term<TAB>Definition`;

const DELIM_LABEL: Record<string, string> = { ',': 'Comma-separated', '\t': 'Tab-separated', ';': 'Semicolon-separated' };

export function ImportModal({ open, onClose, seed, onPickFile, onImported, defaultTargetDeckId, defaultFolderId }: ImportModalProps) {
  const store = useStore();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'file' | 'paste'>('file');
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [pasteText, setPasteText] = useState('');
  const [headerMode, setHeaderMode] = useState<'auto' | 'yes' | 'no'>('auto');
  const [deckName, setDeckName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [target, setTarget] = useState<'new' | 'existing'>('new');
  const [targetDeckId, setTargetDeckId] = useState<string>('');
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [malformedExpanded, setMalformedExpanded] = useState(false);
  const [customCards, setCustomCards] = useState<ParsedCard[] | null>(null);
  const [duplicatesExpanded, setDuplicatesExpanded] = useState(false);

  // Reset on open
  useEffect(() => {
    if (!open) return;
    setHeaderMode('auto');
    setTarget('new');
    setTargetDeckId(defaultTargetDeckId ?? store.decks[0]?.id ?? '');
    setTargetFolderId(defaultFolderId ?? '');
    setMalformedExpanded(false);
    setCustomCards(null);
    setDuplicatesExpanded(false);
    if (!seed) {
      setFileText('');
      setFileName('');
      setPasteText('');
      setDeckName('');
      setNameTouched(false);
      setTab('file');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A file was dropped / picked
  useEffect(() => {
    if (!seed) return;
    setTab('file');
    setFileText(seed.text);
    setFileName(seed.fileName);
    setFileSize(seed.size);
    setHeaderMode('auto');
    setDeckName(deckNameFromFile(seed.fileName));
    setNameTouched(false);
    setMalformedExpanded(false);
    setCustomCards(null);
    setDuplicatesExpanded(false);
  }, [seed]);

  const text = tab === 'file' ? fileText : pasteText;
  const result = useMemo(() => (text.trim() ? parseFlashcards(text, { header: headerMode }) : null), [text, headerMode]);

  // Reset custom overrides when text changes
  useEffect(() => {
    setCustomCards(null);
    setDuplicatesExpanded(false);
  }, [text]);

  const activeCards = useMemo(() => customCards ?? result?.cards ?? [], [customCards, result?.cards]);
  const count = activeCards.length;

  // Duplicate analysis
  const duplicateGroups = useMemo(() => findDuplicateGroups(activeCards), [activeCards]);
  const exactCount = duplicateGroups.filter((g) => g.type === 'exact').length;
  const conflictCount = duplicateGroups.filter((g) => g.type === 'question-only').length;

  const handleDeduplicate = () => {
    const res = resolveDuplicates(activeCards, 'keep-first');
    setCustomCards(res.resolvedCards);
    toast.push(`Removed ${res.removedIndices.length} duplicate card(s)`);
  };

  const handleMerge = () => {
    const res = resolveDuplicates(activeCards, 'merge');
    setCustomCards(res.resolvedCards);
    toast.push(`Merged answers across ${res.mergedIndices.length} question(s)`);
  };

  const handleKeepOnlyThis = (group: DuplicateGroup, targetIndexInCards: number) => {
    const otherIndices = new Set(group.cardIndices.filter((idx) => idx !== targetIndexInCards));
    const newCards = activeCards.filter((_, idx) => !otherIndices.has(idx));
    setCustomCards(newCards);
    toast.push(`Kept 1 card, removed ${otherIndices.size} duplicate(s)`);
  };

  useEffect(() => {
    if (tab === 'paste' && !nameTouched) setDeckName(pasteText.trim() ? 'Pasted Deck' : '');
    if (tab === 'file' && !nameTouched) setDeckName(fileName ? deckNameFromFile(fileName) : '');
  }, [tab, pasteText, fileName, nameTouched]);

  const canImport = count > 0 && (target === 'existing' ? !!targetDeckId : deckName.trim().length > 0);

  const doImport = () => {
    if (!result || !canImport) return;
    getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
    if (target === 'existing') {
      const deck = store.getDeck(targetDeckId);
      store.appendCards(targetDeckId, activeCards);
      toast.push(`Added ${count} card${count === 1 ? '' : 's'} to “${deck?.name ?? 'deck'}”`);
      onImported(targetDeckId);
    } else {
      const deck = store.addDeck(deckName.trim(), activeCards, tab === 'file' ? fileName : 'pasted text', targetFolderId || undefined);
      if (deck.cards.length === count) {
        toast.push(`Successfully created ${deck.name} with all ${count} cards loaded.`);
      } else {
        toast.push(`Imported ${deck.cards.length} cards into “${deck.name}”`);
      }
      onImported(deck.id);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={<Upload className="h-5 w-5" />}
      title="Import Deck"
      subtitle="Drop a Gemini Notebook flashcard CSV export, or paste text."
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!canImport} onClick={doImport}>
            <CheckCircle2 className="h-4 w-4" />
            {count > 0 ? `Import ${count} card${count === 1 ? '' : 's'}` : 'Import'}
          </button>
        </>
      }
    >
      {/* Deck Title & Destination Configuration */}
      <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/[0.08] dark:bg-zinc-900/60 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Import Destination
          </span>
          <div className="flex rounded-xl bg-slate-200/80 p-0.5 text-xs font-semibold dark:bg-zinc-800">
            {(['new', 'existing'] as const).map((t) => (
              <button
                key={t}
                type="button"
                disabled={t === 'existing' && store.decks.length === 0}
                onClick={() => setTarget(t)}
                className={cx(
                  'rounded-lg px-3 py-1 transition disabled:opacity-40 text-xs font-semibold',
                  target === t
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-700 dark:text-white font-bold'
                    : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200',
                )}
              >
                {t === 'new' ? 'New Deck' : 'Add to Existing'}
              </button>
            ))}
          </div>
        </div>

        {target === 'new' ? (
          <div className="grid gap-3 sm:grid-cols-[1fr,auto]">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                Deck Title <span className="text-rose-500">*</span>
              </label>
              <input
                className="input w-full text-sm font-medium"
                value={deckName}
                placeholder="Enter deck title (e.g. AC116 - Chapter 1 Financial Statements)"
                onChange={(e) => {
                  setDeckName(e.target.value);
                  setNameTouched(true);
                }}
                onKeyDown={(e) => e.key === 'Enter' && canImport && doImport()}
                aria-label="Deck title"
              />
            </div>
            <div className="space-y-1 sm:w-56">
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                Course Folder
              </label>
              <select
                className="input w-full cursor-pointer text-xs"
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                aria-label="Course Folder"
              >
                <option value="">No Course (Standalone)</option>
                {store.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    📁 {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
              Target Deck <span className="text-rose-500">*</span>
            </label>
            <select
              className="input w-full cursor-pointer text-xs"
              value={targetDeckId}
              onChange={(e) => setTargetDeckId(e.target.value)}
              aria-label="Target deck"
            >
              {store.decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cards.length} cards)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="relative mb-5 grid grid-cols-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
        {(
          [
            ['file', 'Upload File', FileUp],
            ['paste', 'Paste Text / CSV', ClipboardPaste],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cx(
              'relative z-10 flex items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold transition-colors',
              tab === key ? 'text-slate-900 dark:text-white' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400',
            )}
          >
            {tab === key && (
              <motion.span
                layoutId="import-tab"
                className="absolute inset-0 -z-10 rounded-xl bg-white shadow-sm dark:bg-slate-700"
                transition={{ type: 'spring', stiffness: 500, damping: 35 }}
              />
            )}
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept=".csv,.tsv,.txt,.json,text/csv,text/plain,text/tab-separated-values,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPickFile(f);
          e.target.value = '';
        }}
      />

      {tab === 'file' &&
        (fileText ? (
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-500/20 dark:bg-emerald-500/10">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-white">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{fileName}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {(fileSize / 1024).toFixed(1)} KB · {result ? DELIM_LABEL[result.delimiter] : '—'}
              </p>
            </div>
            <button className="btn-secondary !px-3 !py-2 text-xs" onClick={() => fileInput.current?.click()}>
              Change file
            </button>
            <button
              className="icon-btn"
              aria-label="Remove file"
              onClick={() => {
                setFileText('');
                setFileName('');
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => fileInput.current?.click()}
            className="group flex w-full flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-12 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-[var(--accent-primary)]/40 dark:hover:bg-[var(--accent-subtle)]"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-primary)] text-white shadow-md shadow-[var(--accent-glow)] transition group-hover:scale-105">
              <FileUp className="h-8 w-8" />
            </div>
            <div>
              <p className="text-base font-bold">Drag & drop your CSV here</p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                or <span className="font-semibold text-[var(--accent-primary)]">browse files</span> · .csv, .tsv, .txt
              </p>
            </div>
            <p className="max-w-sm text-xs text-slate-400 dark:text-slate-500">
              Gemini Notebook format: 2 columns (Front, Back), no header required. Quoted commas, escaped quotes and multiline answers are supported.
            </p>
          </button>
        ))}

      {tab === 'paste' && (
        <textarea
          className="input scrollbar-thin h-44 resize-y font-mono text-xs leading-relaxed"
          placeholder={PASTE_PLACEHOLDER}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          spellCheck={false}
        />
      )}

      {result && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-5 space-y-5">
          {/* Pre-Import Verification Counter */}
          <div className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
            {result.skipped === 0 && count > 0 ? (
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>✓ {count} of {result.totalCardRows} cards parsed (0 skipped)</span>
              </div>
            ) : count > 0 ? (
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>⚠ {count} of {result.totalCardRows} cards parsed ({result.skipped} skipped)</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-slate-400 dark:text-zinc-500">
                <span>Awaiting valid card rows</span>
              </div>
            )}
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {DELIM_LABEL[result.delimiter] || 'Delimited'}
            </span>
          </div>

          {/* Duplicate Flashcards Alert & Resolution Banner */}
          {duplicateGroups.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 overflow-hidden text-xs">
              <div className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold">
                  <Zap className="h-4 w-4 shrink-0 text-amber-500" />
                  <span>
                    ⚡ {duplicateGroups.length} duplicate group{duplicateGroups.length === 1 ? '' : 's'} detected ({exactCount} exact, {conflictCount} question conflict)
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleDeduplicate}
                    className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 border border-amber-500/30 px-2.5 py-1 text-xs font-semibold transition"
                    title="Keep the first card of each duplicate question"
                  >
                    Auto-Deduplicate (Keep First)
                  </button>
                  <button
                    type="button"
                    onClick={handleMerge}
                    className="rounded-lg bg-[var(--accent-subtle)] hover:bg-[var(--accent-subtle)]/80 text-[var(--accent-primary)] border border-[var(--accent-primary)]/30 px-2.5 py-1 text-xs font-semibold transition"
                    title="Combine different answers into a clean list"
                  >
                    Merge Conflicting Answers
                  </button>
                  {customCards !== null && (
                    <button
                      type="button"
                      onClick={() => setCustomCards(null)}
                      className="icon-btn"
                      title="Reset to original parsed cards"
                      aria-label="Reset to original parsed cards"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDuplicatesExpanded((e) => !e)}
                    className="rounded-lg hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 px-2 py-1 text-[11px] font-medium transition flex items-center gap-1"
                  >
                    <span>{duplicatesExpanded ? 'Hide' : 'Review groups'}</span>
                    {duplicatesExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {duplicatesExpanded && (
                <div className="border-t border-amber-500/20 p-3 space-y-3 max-h-56 overflow-y-auto scrollbar-thin bg-black/5 dark:bg-black/20">
                  {duplicateGroups.map((group, gIdx) => (
                    <div key={gIdx} className="rounded-lg border border-white/10 bg-white/40 dark:bg-white/5 p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                          Question: “{group.cards[0].front}”
                        </span>
                        <span
                          className={cx(
                            'text-[10px] font-mono px-2 py-0.5 rounded-full border',
                            group.type === 'exact'
                              ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
                          )}
                        >
                          {group.type === 'exact' ? 'Exact Duplicate' : 'Conflicting Answers'} ({group.cards.length} cards)
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {group.cards.map((c, cIdx) => (
                          <div
                            key={cIdx}
                            className="flex items-start justify-between gap-2 text-[11px] bg-white/60 dark:bg-white/[0.03] p-1.5 rounded border border-white/10"
                          >
                            <div className="font-mono text-slate-700 dark:text-zinc-300 flex-1 whitespace-pre-wrap">
                              {c.back}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleKeepOnlyThis(group, c.index)}
                              className="text-[10px] text-[var(--accent-primary)] hover:underline shrink-0 font-semibold"
                            >
                              Keep Only This
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Header Detection Confirmation */}
          {result.headerRow && (
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer select-none bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 accent-[var(--accent-primary)] cursor-pointer"
                checked={result.headerDetected}
                onChange={(e) => setHeaderMode(e.target.checked ? 'yes' : 'no')}
              />
              <span>
                Skipped header row: “<span className="font-mono text-[var(--accent-primary)]">{result.headerRow.slice(0, 2).join(',')}</span>” ({count} card rows detected)
              </span>
            </label>
          )}

          {/* Malformed Line Detection & Visual Warning Accordion */}
          {result.malformedRows.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setMalformedExpanded((e) => !e)}
                className="w-full flex items-center justify-between p-2.5 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/5 transition text-left"
              >
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    ⚠ {result.malformedRows.length} line{result.malformedRows.length === 1 ? '' : 's'} could not be parsed as Front/Back:
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-normal">
                  <span>{malformedExpanded ? 'Hide' : 'Review details'}</span>
                  {malformedExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </div>
              </button>

              {malformedExpanded && (
                <div className="border-t border-rose-500/20 p-2.5 space-y-2 max-h-48 overflow-y-auto scrollbar-thin">
                  {result.malformedRows.map((m, idx) => (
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

          {/* Sample preview */}
          {count > 0 && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="grid grid-cols-[2rem,1fr,1.4fr] gap-3 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:bg-slate-800/60">
                <span>#</span>
                <span>Front</span>
                <span>Back</span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeCards.slice(0, 5).map((c, i) => (
                  <li key={i} className="grid grid-cols-[2rem,1fr,1.4fr] gap-3 px-4 py-2.5 text-sm">
                    <span className="text-slate-400">{i + 1}</span>
                    <span className="line-clamp-3 whitespace-pre-wrap font-medium">{c.front}</span>
                    <span className="line-clamp-3 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{c.back}</span>
                  </li>
                ))}
              </ul>
              {count > 5 && (
                <div className="bg-slate-50 px-4 py-2 text-center text-xs font-medium text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                  + {count - 5} more card{count - 5 === 1 ? '' : 's'}
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </Modal>
  );
}
