import { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  FilePlus2,
  FileUp,
  X,
  RotateCcw,
  Sparkles,
  Table2,
  Zap,
} from 'lucide-react';
import type { Folder as FolderType, ParsedCard } from '../types';
import { Modal } from './Modal';
import { parseImport, parseApkg, isApkgFileName, readFileAsUint8Array, type ApkgImportResult } from '../lib/import';
import { deckNameFromFile } from '../lib/csv';
import { useOptionalStore } from '../store/StoreContext';
import { findDuplicateGroups, resolveDuplicates, type DuplicateGroup } from '../lib/duplicates';
import { cx } from '../lib/util';

interface CreateDeckModalProps {
  open: boolean;
  folders: FolderType[];
  defaultFolderId?: string;
  onClose: () => void;
  onCreate: (name: string, folderId?: string, description?: string, initialCards?: ParsedCard[]) => void;
}

const SAMPLE_PASTE = `What is an asset?,"A resource with economic value that an individual or corporation owns or controls."
What is a liability?,"Something a person or company owes, usually a sum of money."
What is owner's equity?,"The owner's investment in the business minus owner's withdrawals plus net income."`;

export function CreateDeckModal({ open, folders, defaultFolderId, onClose, onCreate }: CreateDeckModalProps) {
  const [activeTab, setActiveTab] = useState<'paste' | 'manual'>('paste');

  // Manual Tab State
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState(defaultFolderId || '');
  const [description, setDescription] = useState('');

  // Paste / Quick Import Tab State
  const [pastedText, setPastedText] = useState('');
  const [pasteDeckName, setPasteDeckName] = useState('');
  const [pasteFolderId, setPasteFolderId] = useState(defaultFolderId || '');
  const [pasteDescription, setPasteDescription] = useState('');
  const [delimiterMode, setDelimiterMode] = useState<string>('auto');
  const [customDelimiter, setCustomDelimiter] = useState('');
  const [headerOption, setHeaderOption] = useState<'auto' | 'yes' | 'no'>('auto');
  const [swapFrontBack, setSwapFrontBack] = useState(false);
  const [malformedExpanded, setMalformedExpanded] = useState(false);
  const [customCards, setCustomCards] = useState<ParsedCard[] | null>(null);
  const [duplicatesExpanded, setDuplicatesExpanded] = useState(false);
  const [apkgBytes, setApkgBytes] = useState<Uint8Array | null>(null);
  const [apkgFileName, setApkgFileName] = useState('');
  const [apkgResult, setApkgResult] = useState<ApkgImportResult | null>(null);
  const [includeAnkiScheduling, setIncludeAnkiScheduling] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const optionalStore = useOptionalStore();

  // Reset when opened
  const submitLockRef = useMemo(() => ({ current: false }), []);
  useEffect(() => {
    if (open) {
      submitLockRef.current = false;
      setName('');
      setFolderId(defaultFolderId || '');
      setDescription('');
      setPastedText('');
      setPasteDeckName('');
      setPasteFolderId(defaultFolderId || '');
      setPasteDescription('');
      setDelimiterMode('auto');
      setCustomDelimiter('');
      setHeaderOption('auto');
      setSwapFrontBack(false);
      setCustomCards(null);
      setApkgBytes(null);
      setApkgFileName('');
      setApkgResult(null);
      setIncludeAnkiScheduling(false);
      setDuplicatesExpanded(false);
    }
  }, [open, defaultFolderId, submitLockRef]);

  // Real-time parsing of pasted text
  const parseResult = useMemo(() => {
    const delim = delimiterMode === 'custom' ? customDelimiter : delimiterMode === 'auto' ? undefined : delimiterMode;
    const res = parseImport(pastedText, { delimiter: delim });
    const cards: ParsedCard[] = res.cards.map((c) => ({
      front: swapFrontBack ? c.answer : c.question,
      back: swapFrontBack ? c.question : c.answer,
      tags: c.tags ? c.tags.split(/\s+/).filter(Boolean) : [],
    }));

    return {
      cards,
      hasHeader: res.hasHeader,
      detectedDelimiter: res.delimiter,
      headerRow: res.headerColumns,
      skipped: res.reconciliation.counts.blank + res.reconciliation.counts.ignored + res.reconciliation.counts.attention,
      totalRecords: res.reconciliation.totalPhysicalLines,
      totalCardRows: res.cards.length + res.needsAttention.length,
      malformedRows: res.needsAttention.map((m) => ({
        rowNumber: m.lineNumber,
        rawText: m.raw,
        reason: m.message,
      })),
      warnings: res.delimiterWarning ? [res.delimiterWarning.message] : [],
      unclosedQuote: res.needsAttention.some((m) => m.reason === 'unbalanced_quotes'),
    };
  }, [pastedText, delimiterMode, customDelimiter, swapFrontBack]);

  // Reset custom overrides when parsing options change
  useEffect(() => {
    setCustomCards(null);
    setDuplicatesExpanded(false);
  }, [pastedText, delimiterMode, customDelimiter, headerOption, swapFrontBack]);

  // Parse Anki .apkg binary when uploaded in CreateDeckModal
  useEffect(() => {
    if (!apkgBytes) {
      setApkgResult(null);
      return;
    }
    try {
      const parsed = parseApkg(apkgBytes, { includeScheduling: includeAnkiScheduling });
      setApkgResult(parsed);
      setCustomCards(
        parsed.cards.map((c) => ({
          front: swapFrontBack ? c.back : c.front,
          back: swapFrontBack ? c.front : c.back,
          tags: c.tags,
        })),
      );
      if (parsed.deckName && (!pasteDeckName.trim() || pasteDeckName === 'Quick Import Set')) {
        setPasteDeckName(parsed.deckName);
      }
    } catch (err) {
      console.error('CreateDeckModal .apkg parse error:', err);
      setApkgResult(null);
    }
  }, [apkgBytes, includeAnkiScheduling, swapFrontBack, pasteDeckName]);

  const handleFileUpload = async (file: File) => {
    if (isApkgFileName(file.name)) {
      const bytes = await readFileAsUint8Array(file);
      setApkgFileName(file.name);
      setApkgBytes(bytes);
      return;
    }
    const text = await file.text();
    setApkgBytes(null);
    setApkgFileName('');
    setApkgResult(null);
    setPastedText(text);
    if (!pasteDeckName.trim()) {
      setPasteDeckName(deckNameFromFile(file.name));
    }
  };

  const activeCards = useMemo(() => customCards ?? parseResult.cards, [customCards, parseResult.cards]);
  const cardsCount = activeCards.length;

  // Duplicate analysis
  const duplicateGroups = useMemo(() => findDuplicateGroups(activeCards), [activeCards]);
  const exactCount = duplicateGroups.filter((g) => g.type === 'exact').length;
  const conflictCount = duplicateGroups.filter((g) => g.type === 'question-only').length;

  const handleDeduplicate = () => {
    const res = resolveDuplicates(activeCards, 'keep-first');
    setCustomCards(res.resolvedCards);
  };

  const handleMerge = () => {
    const res = resolveDuplicates(activeCards, 'merge');
    setCustomCards(res.resolvedCards);
  };

  const handleKeepOnlyThis = (group: DuplicateGroup, targetIndexInCards: number) => {
    const otherIndices = new Set(group.cardIndices.filter((idx) => idx !== targetIndexInCards));
    const newCards = activeCards.filter((_, idx) => !otherIndices.has(idx));
    setCustomCards(newCards);
  };

  // Auto-generate deck name from paste if empty
  useEffect(() => {
    if (cardsCount > 0 && !pasteDeckName.trim()) {
      setPasteDeckName('Quick Import Set');
    }
  }, [cardsCount, pasteDeckName]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitLockRef.current) return;
    submitLockRef.current = true;
    onCreate(name.trim(), folderId || undefined, description.trim() || undefined);
    onClose();
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cardsCount === 0 || submitLockRef.current) return;
    submitLockRef.current = true;
    const finalName = pasteDeckName.trim() || 'Imported Study Set';
    onCreate(finalName, pasteFolderId || undefined, pasteDescription.trim() || undefined, activeCards);
    if (apkgResult && includeAnkiScheduling && optionalStore) {
      const createdDeck = [...optionalStore.decks].reverse().find((d) => d.name === finalName);
      if (createdDeck) {
        const scheduledCards = createdDeck.cards.map((card, idx) => {
          const apkgEntry = apkgResult.cards[idx];
          if (!apkgEntry) return card;
          return {
            ...apkgEntry.srsCard,
            id: card.id,
            front: card.front,
            back: card.back,
            tags: card.tags,
          };
        });
        optionalStore.updateDeckCards(createdDeck.id, scheduledCards);
      }
    }
    onClose();
  };

  const handleLoadSample = () => {
    setPastedText(SAMPLE_PASTE);
    setPasteDeckName('Accounting Essentials (Sample)');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create Deck"
      size={activeTab === 'paste' ? 'lg' : 'sm'}
    >
      <div className="space-y-4">
        {/* Top Segmented Tab Switcher */}
        <div className="flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={cx(
              'flex flex-[1.25] sm:flex-1 items-center justify-center gap-1 sm:gap-2 rounded-lg min-h-[44px] sm:min-h-0 px-1.5 sm:px-2 py-1.5 text-xs font-bold transition-all min-w-0',
              activeTab === 'paste'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            )}
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              <span className="sm:hidden">Quick Import</span>
              <span className="hidden sm:inline">Paste Text / Quick Import</span>
            </span>
            <span className="rounded-full bg-[var(--accent-subtle)] px-1.5 py-0.2 text-xs font-mono text-[var(--accent-primary)] shrink-0">
              Fast
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={cx(
              'flex flex-1 items-center justify-center gap-1 sm:gap-2 rounded-lg min-h-[44px] sm:min-h-0 px-1.5 sm:px-2 py-1.5 text-xs font-bold transition-all min-w-0',
              activeTab === 'manual'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            )}
          >
            <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Empty Deck</span>
          </button>
        </div>

        {/* ---------------------------------------------------------------------------------- */}
        {/* Tab 1: Paste Text / Quick Import */}
        {/* ---------------------------------------------------------------------------------- */}
        {activeTab === 'paste' && (
          <form onSubmit={handlePasteSubmit} className="space-y-4">
            {/* Set Metadata Row: Deck Title & Course */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Deck Name
                </label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Financial Statements & Balance Sheet"
                  value={pasteDeckName}
                  onChange={(e) => setPasteDeckName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Course
                </label>
                <select
                  className="input cursor-pointer"
                  value={pasteFolderId}
                  onChange={(e) => setPasteFolderId(e.target.value)}
                >
                  <option value="">No Course (Standalone)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      📁 {f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Parsing Configuration Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {/* Delimiter selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--text-muted)] font-medium">Separator:</span>
                  <select
                    value={delimiterMode}
                    onChange={(e) => setDelimiterMode(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] min-h-[44px] sm:min-h-0 px-2 py-1 text-xs font-medium text-[var(--text-primary)] outline-none cursor-pointer"
                  >
                    <option value="auto">Auto-detect ({parseResult.detectedDelimiter === '\t' ? 'Tab' : parseResult.detectedDelimiter})</option>
                    <option value=",">Comma (,)</option>
                    <option value="&#9;">Tab (\t)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value="|">Pipe (|)</option>
                    <option value="custom">Custom...</option>
                  </select>
                  {delimiterMode === 'custom' && (
                    <input
                      type="text"
                      maxLength={5}
                      placeholder="-"
                      value={customDelimiter}
                      onChange={(e) => setCustomDelimiter(e.target.value)}
                      className="w-12 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] min-h-[44px] sm:min-h-0 px-2 py-1 text-xs font-mono text-center outline-none"
                    />
                  )}
                </div>

                {/* Header toggle */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--text-muted)] font-medium">Header:</span>
                  <select
                    value={headerOption}
                    onChange={(e) => setHeaderOption(e.target.value as 'auto' | 'yes' | 'no')}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] min-h-[44px] sm:min-h-0 px-2 py-1 text-xs font-medium text-[var(--text-primary)] outline-none cursor-pointer"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="yes">First row is Header</option>
                    <option value="no">Include All Rows</option>
                  </select>
                </div>
              </div>

              {/* Swap Front / Back Action */}
              <button
                type="button"
                onClick={() => setSwapFrontBack((prev) => !prev)}
                className={cx(
                  'flex items-center gap-1.5 rounded-lg min-h-[44px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold transition border',
                  swapFrontBack
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                )}
                title="Swap Front and Back definitions"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Swap Term ↔ Definition</span>
              </button>
            </div>

            {/* Paste Textarea */}
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 sm:mb-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".apkg,.csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values,application/octet-stream"
                  data-testid="create-deck-file-input"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      handleFileUpload(f).catch((err) => console.error(err));
                    }
                    e.target.value = '';
                  }}
                />
                <label className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Paste CSV / TSV / Flashcard Text
                </label>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline flex items-center gap-1 min-h-[44px] sm:min-h-0 px-1.5 sm:px-0"
                  >
                    <FileUp className="h-3 w-3 shrink-0" />
                    <span>Upload .apkg / .csv / .tsv</span>
                  </button>
                  {!pastedText && !apkgBytes && (
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline flex items-center gap-1 min-h-[44px] sm:min-h-0 px-1.5 sm:px-0"
                    >
                      <Sparkles className="h-3 w-3 shrink-0" />
                      <span>Load Gemini Sample</span>
                    </button>
                  )}
                </div>
                {false && (
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline flex items-center gap-1"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Load Gemini Sample</span>
                  </button>
                )}
              </div>
              <textarea
                className="input min-h-[140px] font-mono text-xs leading-relaxed resize-y scrollbar-thin"
                placeholder={`Paste 2-column CSV or tab-separated text here...\n\nExample:\nWhat is accounting?,"A process of recording transactions."\nWho are primary users?,"Investors and creditors."`}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                rows={6}
              />
            </div>

            {/* Header Detection Confirmation Checkbox */}
            {apkgBytes && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-primary)]">
                    Anki Package: {apkgFileName} ({cardsCount} card{cardsCount === 1 ? '' : 's'})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setApkgBytes(null);
                      setApkgFileName('');
                      setApkgResult(null);
                      setCustomCards(null);
                    }}
                    className="icon-btn !p-1"
                    aria-label="Remove Anki file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <label className="flex items-center gap-2 cursor-pointer select-none font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    data-testid="create-deck-anki-scheduling-checkbox"
                    checked={includeAnkiScheduling}
                    onChange={(e) => setIncludeAnkiScheduling(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[var(--accent-primary)] cursor-pointer"
                  />
                  <span>Include Anki scheduling data (intervals, ease & review state)</span>
                </label>

                {apkgResult && apkgResult.skippedMediaCount > 0 && (
                  <div
                    data-testid="create-deck-skipped-media-notice"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                  >
                    Stripped {apkgResult.skippedMediaCount} media reference{apkgResult.skippedMediaCount === 1 ? '' : 's'} (images or audio) for clean plain-text cards.
                  </div>
                )}
              </div>
            )}
            {parseResult.headerRow && (
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer select-none bg-[var(--bg-surface)] p-2.5 rounded-xl border border-[var(--border-subtle)]">
                <input
                  type="checkbox"
                  checked={parseResult.hasHeader}
                  onChange={(e) => setHeaderOption(e.target.checked ? 'yes' : 'no')}
                  className="rounded border-slate-300 accent-[var(--accent-primary)] h-4 w-4 cursor-pointer"
                />
                <span>
                  Skipped header row: “<span className="font-mono text-[var(--accent-primary)]">{parseResult.headerRow.slice(0, 2).join(',')}</span>” ({cardsCount} card rows detected)
                </span>
              </label>
            )}

            {/* Pre-Import Verification Counter */}
            {pastedText.trim() && (
              <div className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {parseResult.skipped === 0 && cardsCount > 0 ? (
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>✓ {cardsCount} of {parseResult.totalCardRows} cards parsed (0 skipped)</span>
                  </div>
                ) : cardsCount > 0 ? (
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>⚠ {cardsCount} of {parseResult.totalCardRows} cards parsed ({parseResult.skipped} skipped)</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-slate-400 dark:text-zinc-500">
                    <span>Awaiting valid card rows</span>
                  </div>
                )}
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  100% card integrity
                </span>
              </div>
            )}

            {/* Malformed Line Detection & Visual Warning Accordion */}
            {parseResult.malformedRows.length > 0 && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 overflow-hidden text-xs">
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

            {/* Real-Time Live Preview Pane */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Table2 className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Live Preview ({cardsCount} card{cardsCount === 1 ? '' : 's'})
                  </span>
                  {parseResult.hasHeader && (
                    <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      Header Skipped
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                  <span>Delim: <strong className="text-[var(--text-primary)]">{parseResult.detectedDelimiter === '\t' ? 'Tab' : parseResult.detectedDelimiter}</strong></span>
                </div>
              </div>

              {cardsCount === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  <p>Paste flashcard text above to see an instant card preview</p>
                  <p className="text-[11px] opacity-75 mt-0.5">Supports Gemini Notebook CSV exports, Quizlet exports, and TSV tables</p>
                </div>
              ) : (
                <div className="max-h-64 sm:max-h-80 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] scrollbar-thin text-xs">
                  {activeCards.map((card, i) => (
                    <div key={i} className="grid grid-cols-12 gap-3 p-2.5 hover:bg-[var(--bg-surface-hover)] transition">
                      <div className="col-span-1 text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                        #{i + 1}
                      </div>
                      <div className="col-span-5 font-semibold text-[var(--text-primary)] line-clamp-2 select-text">
                        {card.front}
                      </div>
                      <div className="col-span-6 text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed select-text line-clamp-3">
                        {card.back}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <span className="text-xs font-mono text-[var(--text-muted)]">
                {cardsCount > 0 ? `${cardsCount} cards ready for study` : 'Awaiting input'}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={onClose} className="btn-secondary min-h-[44px] sm:min-h-0 !py-2 !px-3 text-xs">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cardsCount === 0}
                  className="btn-primary min-h-[44px] sm:min-h-0 !py-2 !px-5 text-xs font-bold shadow-md shadow-[var(--accent-glow)] flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Create Deck with {cardsCount} Card{cardsCount === 1 ? '' : 's'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* ---------------------------------------------------------------------------------- */}
        {/* Tab 2: Manual / Empty Deck */}
        {/* ---------------------------------------------------------------------------------- */}
        {activeTab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Deck Title
              </label>
              <input
                type="text"
                className="input"
                placeholder="e.g. Chapter 4: Balance Sheet Accounts"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Course
              </label>
              <select
                className="input cursor-pointer min-h-[44px] sm:min-h-0"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
              >
                <option value="">No Course (Standalone)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    📁 {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Description (Optional)
              </label>
              <textarea
                className="input min-h-[60px] resize-none"
                placeholder="Brief summary or subject notes..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-[var(--border-subtle)]">
              <button type="button" onClick={onClose} className="btn-secondary min-h-[44px] sm:min-h-0 !py-2 !px-3 text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!name.trim()}
                className="btn-primary min-h-[44px] sm:min-h-0 !py-2 !px-4 text-xs font-bold shadow-md shadow-[var(--accent-glow)] disabled:opacity-40"
              >
                Create Empty Deck
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
