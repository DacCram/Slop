import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  FileSpreadsheet,
  FileUp,
  Upload,
  X,
  Zap,
  Search,
  Edit2,
  History,
  Check,
  FileText,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from './Modal';
import { deckNameFromFile } from '../lib/csv';
import {
  parseImportAsync,
  recordImport,
  getImportHistory,
  undoImport,
  parseApkg,
  apkgResultToImportResult,
  isApkgFileName,
  readFileAsUint8Array,
  type ApkgImportResult,
  type ImportHistoryEntry,
  type ImportResult,
  type RoundTripResult,
  type ParsedCard,
  type NeedsAttentionRow,
} from '../lib/import';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { cx } from '../lib/util';
import { getBackupManager } from '../lib/backup';

export interface ImportSeed {
  text: string;
  fileName: string;
  size: number;
  nonce: number;
  apkgBytes?: Uint8Array;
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

const PASTE_PLACEHOLDER = `Create set from pasted text...
Example (Gemini Notebook / Accounting):
What is accounting?,"A process of recording, analysing and summarising transactions of an entity."
Purchase Invoice,"Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200"
Three statements,"1. Income Statement\\n2. Balance Sheet\\n3. Cash Flow"

Tab-separated (TSV) or semicolon-separated text is also supported.`;

const DELIM_LABEL: Record<string, string> = {
  ',': 'Comma-separated (,)',
  '\t': 'Tab-separated (\\t)',
  ';': 'Semicolon-separated (;)',
  '|': 'Pipe-separated (|)',
};

export function ImportModal({
  open,
  onClose,
  seed,
  onPickFile,
  onImported,
  defaultTargetDeckId,
  defaultFolderId,
}: ImportModalProps) {
  const store = useStore();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);

  // Tabs: 'paste' (primary), 'file', 'history'
  const [tab, setTab] = useState<'paste' | 'file' | 'history'>('paste');

  // Input state
  const [pasteText, setPasteText] = useState('');
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [apkgBytes, setApkgBytes] = useState<Uint8Array | null>(null);
  const [apkgData, setApkgData] = useState<ApkgImportResult | null>(null);
  const [includeAnkiScheduling, setIncludeAnkiScheduling] = useState(false);

  // Parse options
  const [overrideDelimiter, setOverrideDelimiter] = useState<string | undefined>(undefined);
  const [deckName, setDeckName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [target, setTarget] = useState<'new' | 'existing'>('new');
  const [targetDeckId, setTargetDeckId] = useState<string>('');
  const [targetFolderId, setTargetFolderId] = useState<string>('');

  // Async parse result state
  const [parseResult, setParseResult] = useState<ImportResult | null>(null);
  const [roundTripResult, setRoundTripResult] = useState<RoundTripResult | null>(null);
  const [isParsing, setIsParsing] = useState(false);

  // User resolution state
  const [userEditedCards, setUserEditedCards] = useState<ParsedCard[] | null>(null);
  const [fixedAttentionCards, setFixedAttentionCards] = useState<ParsedCard[]>([]);
  const [skippedAttentionLines, setSkippedAttentionLines] = useState<Set<number>>(new Set());
  const [editingAttentionRow, setEditingAttentionRow] = useState<{
    lineNumber: number;
    question: string;
    answer: string;
  } | null>(null);

  // Duplicate resolution
  const [duplicateOption, setDuplicateOption] = useState<'ask' | 'skip' | 'update_answer' | 'keep_both'>('ask');
  const [skippedDuplicateLines, setSkippedDuplicateLines] = useState<Set<number>>(new Set());

  // Confirmations & Accordions
  const [ignoredConfirmed, setIgnoredConfirmed] = useState(true);
  const [malformedExpanded, setMalformedExpanded] = useState(false);
  const [duplicatesExpanded, setDuplicatesExpanded] = useState(false);
  const [ignoredExpanded, setIgnoredExpanded] = useState(false);

  // Preview filtering & editing
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCardIndex, setEditingCardIndex] = useState<number | null>(null);
  const [editCardFront, setEditCardFront] = useState('');
  const [editCardBack, setEditCardBack] = useState('');

  // History state
  const [historyList, setHistoryList] = useState<ImportHistoryEntry[]>([]);
  const [isCommitting, setIsCommitting] = useState(false);
  const commitLockRef = useRef(false);
  const prevOpenRef = useRef(false);

  // Existing questions in selected target deck
  const existingQuestions = useMemo(() => {
    if (target === 'existing' && targetDeckId) {
      const d = store.getDeck(targetDeckId);
      return (d?.cards || []).map((c) => c.front);
    }
    return [];
  }, [store, target, targetDeckId]);

  // Refresh history list
  const refreshHistory = useCallback(() => {
    setHistoryList(getImportHistory());
  }, []);

  // Reset state only when modal transitions from closed -> open
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open) {
      commitLockRef.current = false;
      setIsCommitting(false);
      return;
    }
    if (!justOpened) return;

    commitLockRef.current = false;
    setIsCommitting(false);
    setTab(seed ? 'file' : 'paste');
    setTarget('new');
    setTargetDeckId(defaultTargetDeckId ?? store.decks[0]?.id ?? '');
    setTargetFolderId(defaultFolderId ?? '');
    setOverrideDelimiter(undefined);
    setUserEditedCards(null);
    setFixedAttentionCards([]);
    setSkippedAttentionLines(new Set());
    setSkippedDuplicateLines(new Set());
    setDuplicateOption('ask');
    setMalformedExpanded(false);
    setDuplicatesExpanded(false);
    setIgnoredExpanded(false);
    setEditingAttentionRow(null);
    setEditingCardIndex(null);
    setSearchQuery('');
    refreshHistory();

    if (!seed) {
      setFileText('');
      setFileName('');
      setPasteText('');
      setDeckName('');
      setNameTouched(false);
      setApkgBytes(null);
      setApkgData(null);
      setIncludeAnkiScheduling(false);
    }
  }, [open, defaultTargetDeckId, defaultFolderId, refreshHistory, seed, store.decks]);

  // Handle incoming file seed
  const lastSeedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!seed) {
      lastSeedNonceRef.current = null;
      return;
    }
    if (lastSeedNonceRef.current === seed.nonce) return;
    lastSeedNonceRef.current = seed.nonce;
    setTab('file');
    setFileText(seed.text);
    setFileName(seed.fileName);
    setFileSize(seed.size);
    setDeckName(deckNameFromFile(seed.fileName));
    setApkgBytes(seed.apkgBytes ?? null);
    setIncludeAnkiScheduling(false);
    setNameTouched(false);
    setOverrideDelimiter(undefined);
    setUserEditedCards(null);
    setFixedAttentionCards([]);
    setSkippedAttentionLines(new Set());
  }, [seed]);

  const rawText = tab === 'file' ? fileText : pasteText;

  // Parse Anki .apkg binary when loaded
  useEffect(() => {
    if (tab !== 'file' || !apkgBytes) {
      setApkgData(null);
      return;
    }
    try {
      const parsed = parseApkg(apkgBytes, { includeScheduling: includeAnkiScheduling });
      setApkgData(parsed);
      setParseResult(apkgResultToImportResult(parsed, existingQuestions));
      setRoundTripResult({
        isLossless: true,
        originalNormalised: '',
        roundTripCsv: '',
      });
      setIsParsing(false);
      if (!nameTouched && parsed.deckName) {
        setDeckName(parsed.deckName);
      }
    } catch (err) {
      console.error('Anki .apkg parse error:', err);
      toast.push('Could not parse .apkg archive. Ensure it is a valid Anki export.', { kind: 'error' });
      setApkgData(null);
      setParseResult(null);
      setIsParsing(false);
    }
  }, [tab, apkgBytes, includeAnkiScheduling, existingQuestions, nameTouched, toast]);

  // Run parser asynchronously in Web Worker
  useEffect(() => {
    const trimmed = rawText.trim();
    if (tab === 'file' && apkgBytes) return;
    if (!trimmed) {
      setParseResult(null);
      setRoundTripResult(null);
      setIsParsing(false);
      return;
    }

    let active = true;
    setIsParsing(true);

    const timer = setTimeout(() => {
      parseImportAsync(rawText, {
        delimiter: overrideDelimiter,
        existingQuestions,
      })
        .then(({ result, roundTrip }) => {
          if (!active) return;
          setParseResult(result);
          setRoundTripResult(roundTrip || null);
          setIsParsing(false);

          // Auto-suggest deck name from paste if untouched
          if (tab === 'paste' && !nameTouched && result.cards.length > 0) {
            const firstQ = result.cards[0].question.slice(0, 32).trim();
            setDeckName(firstQ ? `${firstQ}...` : 'Imported Study Set');
          }
        })
        .catch((err) => {
          if (!active) return;
          console.error('Import parse error:', err);
          setIsParsing(false);
        });
    }, 60);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [rawText, overrideDelimiter, existingQuestions, tab, nameTouched]);

  // Handle paste from clipboard
  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setPasteText(text);
        toast.push('Pasted from clipboard');
      } else {
        toast.push('Clipboard is empty');
      }
    } catch {
      toast.push('Clipboard access denied or unavailable');
    }
  };

  // Base cards from parse or user manual override
  const baseCards = useMemo(() => {
    return userEditedCards ?? parseResult?.cards ?? [];
  }, [userEditedCards, parseResult?.cards]);

  // Active cards after applying duplicate options and fixed attention cards
  const activeCards = useMemo(() => {
    let cards = [...baseCards, ...fixedAttentionCards];

    // Filter duplicates if option is 'skip' or specific lines skipped
    if (duplicateOption === 'skip' && parseResult?.duplicates) {
      const dupLineStarts = new Set(
        parseResult.duplicates
          .filter((d) => d.type === 'exact_in_paste' || d.type === 'exact_existing')
          .map((d) => d.lineNumber)
      );
      cards = cards.filter((c) => !dupLineStarts.has(c.lineStart));
    } else if (skippedDuplicateLines.size > 0) {
      cards = cards.filter((c) => !skippedDuplicateLines.has(c.lineStart));
    }

    return cards;
  }, [baseCards, fixedAttentionCards, duplicateOption, parseResult?.duplicates, skippedDuplicateLines]);

  // Filtered cards for preview search
  const filteredPreviewCards = useMemo(() => {
    if (!searchQuery.trim()) return activeCards;
    const q = searchQuery.toLowerCase();
    return activeCards.filter((c) => c.question.toLowerCase().includes(q) || c.answer.toLowerCase().includes(q));
  }, [activeCards, searchQuery]);

  const cardsCount = activeCards.length;
  const canImport = cardsCount > 0 && (target === 'existing' ? !!targetDeckId : deckName.trim().length > 0);

  // Commit Import (with synchronous re-entrancy lock so single import action strictly creates 1 deck)
  const handleCommitImport = async () => {
    if (!canImport || !parseResult || commitLockRef.current) return;
    commitLockRef.current = true;
    setIsCommitting(true);

    // Fire automatic safety snapshot via backup hook without blocking synchronous deck commit
    try {
      getBackupManager().notifyBeforeRiskyOperation().catch(() => {});
    } catch {}

    const sourceLabel = tab === 'file' ? fileName : 'Pasted Text';
    const finalCards = activeCards.map((c) => ({
      front: c.question,
      back: c.answer,
      tags: c.tags ? c.tags.split(/\s+/).filter(Boolean) : [],
      hint: c.hint,
      notes: c.notes,
    }));

    if (target === 'existing') {
      const existingDeck = store.getDeck(targetDeckId);
      const preCards = existingDeck?.cards || [];
      store.appendCards(targetDeckId, finalCards);
      if (apkgData && includeAnkiScheduling) {
        const afterDeck = store.getDeck(targetDeckId);
        if (afterDeck) {
          const appendedSlice = afterDeck.cards.slice(preCards.length);
          const mergedAppended = appendedSlice.map((card, idx) => {
            const activeRow = activeCards[idx];
            const apkgEntry = apkgData.cards[(activeRow?.lineStart ?? idx + 1) - 1] ?? apkgData.cards[idx];
            if (!apkgEntry) return card;
            return {
              ...apkgEntry.srsCard,
              id: card.id,
              front: card.front,
              back: card.back,
              tags: card.tags,
            };
          });
          store.updateDeckCards(targetDeckId, [...preCards, ...mergedAppended]);
        }
      }

      const updated = store.getDeck(targetDeckId);
      const addedIds = (updated?.cards || []).slice(preCards.length).map((c) => c.id);

      // Record in 30-day undo history
      recordImport({
        rawText,
        sourceName: sourceLabel,
        delimiter: parseResult.delimiter,
        deckId: targetDeckId,
        deckName: existingDeck?.name || 'Existing Deck',
        cardCount: finalCards.length,
        isNewDeck: false,
        addedCardIds: addedIds,
        previousDeckState: { cards: preCards },
      });

      toast.push(`Added ${finalCards.length} cards to “${existingDeck?.name}”`);
      onImported(targetDeckId);
    } else {
      const newDeck = store.addDeck(deckName.trim(), finalCards, sourceLabel, targetFolderId || undefined);
      if (apkgData && includeAnkiScheduling) {
        const scheduledCards = newDeck.cards.map((card, idx) => {
          const activeRow = activeCards[idx];
          const apkgEntry = apkgData.cards[(activeRow?.lineStart ?? idx + 1) - 1] ?? apkgData.cards[idx];
          if (!apkgEntry) return card;
          return {
            ...apkgEntry.srsCard,
            id: card.id,
            front: card.front,
            back: card.back,
            tags: card.tags,
          };
        });
        store.updateDeckCards(newDeck.id, scheduledCards);
      }

      // Record in 30-day undo history
      recordImport({
        rawText,
        sourceName: sourceLabel,
        delimiter: parseResult.delimiter,
        deckId: newDeck.id,
        deckName: newDeck.name,
        cardCount: finalCards.length,
        isNewDeck: true,
        addedCardIds: newDeck.cards.map((c) => c.id),
      });

      toast.push(`Created “${newDeck.name}” with ${finalCards.length} cards`);
      onImported(newDeck.id);
    }
  };

  // Undo an import from history
  const handleUndoHistoryEntry = (entry: ImportHistoryEntry) => {
    const success = undoImport(entry.id, store);
    if (success) {
      toast.push(`Undid import for “${entry.deckName}”. Previous state restored.`);
      refreshHistory();
    } else {
      toast.push('Could not undo import or already undone.');
    }
  };

  // Reopen an import from history
  const handleReopenHistoryEntry = (entry: ImportHistoryEntry) => {
    setTab('paste');
    setPasteText(entry.rawText);
    setDeckName(entry.deckName);
    setNameTouched(true);
    setOverrideDelimiter(entry.delimiter === ',' ? undefined : entry.delimiter);
    toast.push(`Reopened raw text for “${entry.deckName}”`);
  };

  // Needs Attention Handlers
  const handleFixAttentionRow = (row: NeedsAttentionRow) => {
    setEditingAttentionRow({
      lineNumber: row.lineNumber,
      question: row.suggested?.question || row.raw,
      answer: row.suggested?.answer || '',
    });
  };

  const handleSaveFixedAttentionRow = () => {
    if (!editingAttentionRow) return;
    const fixed: ParsedCard = {
      question: editingAttentionRow.question.trim(),
      answer: editingAttentionRow.answer.trim(),
      lineStart: editingAttentionRow.lineNumber,
      lineEnd: editingAttentionRow.lineNumber,
      raw: `"${editingAttentionRow.question}","${editingAttentionRow.answer}"`,
    };
    setFixedAttentionCards((prev) => [...prev, fixed]);
    setSkippedAttentionLines((prev) => new Set([...prev, editingAttentionRow.lineNumber]));
    setEditingAttentionRow(null);
    toast.push(`Row #${editingAttentionRow.lineNumber} fixed and added to cards`);
  };

  const handleImportAsIs = (row: NeedsAttentionRow) => {
    const asIsCard: ParsedCard = {
      question: row.raw.trim(),
      answer: '',
      lineStart: row.lineNumber,
      lineEnd: row.lineEndNumber,
      raw: row.raw,
    };
    setFixedAttentionCards((prev) => [...prev, asIsCard]);
    setSkippedAttentionLines((prev) => new Set([...prev, row.lineNumber]));
    toast.push(`Row #${row.lineNumber} imported as raw card`);
  };

  const handleSkipAttentionRow = (row: NeedsAttentionRow) => {
    setSkippedAttentionLines((prev) => new Set([...prev, row.lineNumber]));
    toast.push(`Row #${row.lineNumber} skipped`);
  };

  // Inline Preview Card Edit
  const handleSaveInlineCardEdit = (index: number) => {
    if (!editCardFront.trim() && !editCardBack.trim()) return;
    const updated = [...activeCards];
    updated[index] = {
      ...updated[index],
      question: editCardFront,
      answer: editCardBack,
    };
    setUserEditedCards(updated);
    setEditingCardIndex(null);
    toast.push(`Updated card #${index + 1}`);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={<Upload className="h-5 w-5" />}
      title="Import Flashcards"
      subtitle="Lossless import for Gemini Notebook CSV/TSV or pasted text."
      footer={
        tab === 'history' ? (
          <button className="btn-secondary min-h-[44px] sm:min-h-0" onClick={() => setTab('paste')}>
            Back to Paste
          </button>
        ) : (
          <>
            <button className="btn-ghost min-h-[44px] sm:min-h-0" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn-primary min-h-[44px] sm:min-h-0"
              disabled={!canImport || isParsing || isCommitting}
              onClick={handleCommitImport}
              data-testid="import-commit-button"
            >
              <CheckCircle2 className="h-4 w-4" />
              {isCommitting
                ? 'Importing...'
                : isParsing
                ? 'Parsing...'
                : cardsCount > 0
                ? `Import ${cardsCount} Card${cardsCount === 1 ? '' : 's'}`
                : 'Import'}
            </button>
          </>
        )
      }
    >
      {/* Navigation Tabs */}
      <div className="relative mb-4 grid grid-cols-3 rounded-2xl bg-[var(--surface-subtle)] p-1">
        {(
          [
            ['paste', 'Paste Text', ClipboardPaste],
            ['file', 'Upload File', FileUp],
            ['history', 'History (30d)', History],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cx(
              'relative z-10 flex flex-col sm:flex-row min-h-[48px] sm:min-h-[38px] items-center justify-center gap-1 sm:gap-2 rounded-xl px-1 sm:px-1.5 py-2 text-xs sm:text-sm font-semibold transition-colors min-w-0',
              tab === key ? 'text-[var(--text-primary)] font-bold' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {tab === key && (
              <motion.span
                layoutId="import-modal-tab"
                className="absolute inset-0 -z-10 rounded-xl bg-[var(--surface-card)] shadow-xs border border-[var(--border-subtle)]"
                transition={{ type: 'spring', stiffness: 500, damping: 35 }}
              />
            )}
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-full">{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 3: IMPORT HISTORY */}
      {tab === 'history' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Past Imports (Retained for 30 Days)
            </span>
            <span className="text-xs text-[var(--text-tertiary)]">{historyList.length} past record(s)</span>
          </div>

          {historyList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-[var(--text-tertiary)] text-sm">
              <History className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p>No recent import history.</p>
              <p className="text-xs mt-1">Raw pasted text is saved with each import for 30 days of 1-click undo.</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[400px] overflow-y-auto scrollbar-thin">
              {historyList.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-xs flex items-center justify-between gap-3 shadow-card"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--text-primary)] truncate">{entry.deckName}</span>
                      <span
                        className={cx(
                          'rounded-md px-1.5 py-0.5 text-xs font-mono font-semibold',
                          entry.isNewDeck
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                            : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                        )}
                      >
                        {entry.isNewDeck ? 'New Set' : 'Appended'}
                      </span>
                      {entry.undone && (
                        <span className="rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 px-1.5 py-0.5 text-xs font-semibold">
                          Undone
                        </span>
                      )}
                    </div>
                    <div className="text-[var(--text-secondary)] text-xs flex items-center gap-2">
                      <Clock className="h-3 w-3" />
                      <span>{new Date(entry.timestamp).toLocaleString()}</span>
                      <span>·</span>
                      <span>{entry.cardCount} cards</span>
                      <span>·</span>
                      <span className="truncate max-w-[120px]">{entry.sourceName}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleReopenHistoryEntry(entry)}
                      className="btn-secondary !py-1 !px-2.5 text-xs min-h-[44px] sm:min-h-[36px]"
                      title="Reopen raw text in paste tab"
                    >
                      Reopen
                    </button>
                    {!entry.undone && (
                      <button
                        type="button"
                        onClick={() => handleUndoHistoryEntry(entry)}
                        className="rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 px-2.5 py-1 text-xs font-semibold transition min-h-[44px] sm:min-h-[36px]"
                        title="Restore exact previous state"
                      >
                        Undo
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1 & 2: PASTE / FILE IMPORTER */}
      {tab !== 'history' && (
        <div className="space-y-4">
          {/* Destination & Title */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Import Destination
              </span>
              <div className="flex rounded-xl bg-[var(--surface-subtle)] p-0.5 text-xs font-semibold">
                {(['new', 'existing'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={t === 'existing' && store.decks.length === 0}
                    onClick={() => setTarget(t)}
                    className={cx(
                      'rounded-lg px-3 py-1 transition disabled:opacity-40 text-xs font-semibold min-h-[44px] sm:min-h-[32px]',
                      target === t
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs font-bold border border-[var(--border-subtle)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {t === 'new' ? 'New Set' : 'Append to Existing'}
                  </button>
                ))}
              </div>
            </div>

            {target === 'new' ? (
              <div className="grid gap-3 sm:grid-cols-[1fr,auto]">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-[var(--text-primary)]">
                    Study Set Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    className="input w-full min-h-[44px] sm:min-h-0 text-sm font-medium"
                    value={deckName}
                    placeholder="e.g. AC116 - Topic 1 Accounting Framework"
                    onChange={(e) => {
                      setDeckName(e.target.value);
                      setNameTouched(true);
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' && canImport) handleCommitImport();
                    }}
                    aria-label="Deck title"
                  />
                </div>
                <div className="space-y-1 sm:w-56">
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">Course / Folder</label>
                  <select
                    className="input w-full min-h-[44px] sm:min-h-0 cursor-pointer text-xs"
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

          {/* Primary Entry: Paste Box */}
          {tab === 'paste' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Paste Question,Answer Text (Gemini Notebook / CSV / TSV)
                </label>
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="flex items-center gap-1.5 text-xs text-[var(--accent-primary)] hover:underline font-semibold min-h-[44px] sm:min-h-0 px-1.5 sm:px-0"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
                  <span>Paste from clipboard</span>
                </button>
              </div>

              <div
                className="relative"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const file = e.dataTransfer.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      const content = ev.target?.result as string;
                      if (content) {
                        setPasteText(content);
                        setFileName(file.name);
                        setDeckName(deckNameFromFile(file.name));
                        setNameTouched(true);
                      }
                    };
                    reader.readAsText(file);
                  }
                }}
              >
                <textarea
                  className="input scrollbar-thin h-40 w-full resize-y font-mono text-sm sm:text-xs leading-relaxed"
                  placeholder={PASTE_PLACEHOLDER}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  spellCheck={false}
                  data-testid="paste-textarea"
                />
              </div>
            </div>
          )}

          {/* File Upload Tab */}
          {tab === 'file' && (
            <div>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,.tsv,.txt,.json,.apkg,text/csv,text/plain,text/tab-separated-values,application/octet-stream"
                data-testid="import-modal-file-input"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && isApkgFileName(f.name)) {
                    readFileAsUint8Array(f)
                      .then((bytes) => {
                        setTab('file');
                        setFileName(f.name);
                        setFileSize(f.size);
                        setFileText('');
                        setApkgBytes(bytes);
                        setNameTouched(false);
                      })
                      .catch(() => {
                        toast.push('Could not read .apkg file.', { kind: 'error' });
                      });
                    e.target.value = '';
                    return;
                  }
                  if (f) onPickFile(f);
                  e.target.value = '';
                }}
              />

              {fileText || apkgBytes ? (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-500/20 dark:bg-emerald-500/10">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white">
                    <FileSpreadsheet className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{fileName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {(fileSize / 1024).toFixed(1)} KB ·{' '}
                      {apkgBytes ? 'Anki .apkg package' : parseResult ? DELIM_LABEL[parseResult.delimiter] : 'Delimited'}
                    </p>
                  </div>
                  <button className="btn-secondary min-h-[44px] sm:min-h-0 !px-3 !py-2 text-xs" onClick={() => fileInput.current?.click()}>
                    Change file
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Remove file"
                    onClick={() => {
                      setFileText('');
                      setFileName('');
                      setApkgBytes(null);
                      setApkgData(null);
                      setParseResult(null);
                      setFileName('');
                    }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="group flex w-full flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-12 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] dark:border-white/10 dark:bg-white/[0.02]"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-primary)] text-[var(--accent-foreground)] shadow-md">
                    <FileUp className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="text-base font-bold">Drag & drop Anki .apkg, CSV, or TSV file here</p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      or browse files · .apkg, .csv, .tsv, .txt
                    </p>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* PARSE DIAGNOSTICS & PREVIEW (RENDERED WHEN PARSED DATA AVAILABLE) */}
          {apkgBytes && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3.5 space-y-2.5 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="include-anki-scheduling-checkbox"
                  checked={includeAnkiScheduling}
                  onChange={(e) => setIncludeAnkiScheduling(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[var(--accent-primary)] cursor-pointer"
                />
                <span className="space-y-0.5">
                  <span className="block font-bold text-[var(--text-primary)]">
                    Include Anki scheduling data (intervals, ease & review state)
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)]">
                    {includeAnkiScheduling
                      ? `Bridging Anki review state, intervals, ease factors, and history (${apkgData?.scheduledCardCount ?? 0} scheduled card(s) detected).`
                      : 'Off by default: all cards import as fresh New cards.'}
                  </span>
                </span>
              </label>

              {apkgData && apkgData.skippedMediaCount > 0 && (
                <div
                  data-testid="apkg-skipped-media-notice"
                  className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                >
                  Stripped {apkgData.skippedMediaCount} media reference{apkgData.skippedMediaCount === 1 ? '' : 's'} (images or audio) to keep cards clean plain text.
                </div>
              )}
            </div>
          )}
          {parseResult && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 pt-1">
              {/* 1. Delimiter Diagnostic & Choice (Offered ONLY when single column suspected) */}
              {parseResult.delimiterWarning?.singleColumnSuspected && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                    <span>{parseResult.delimiterWarning.message}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setOverrideDelimiter('\t')}
                      className={cx(
                        'rounded-lg min-h-[44px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold border transition',
                        overrideDelimiter === '\t'
                          ? 'bg-amber-600 text-white border-amber-700'
                          : 'bg-white dark:bg-zinc-800 text-amber-800 dark:text-amber-200 border-amber-500/30 hover:bg-amber-100'
                      )}
                    >
                      Use Tab Delimiter (\t)
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverrideDelimiter(';')}
                      className={cx(
                        'rounded-lg min-h-[44px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold border transition',
                        overrideDelimiter === ';'
                          ? 'bg-amber-600 text-white border-amber-700'
                          : 'bg-white dark:bg-zinc-800 text-amber-800 dark:text-amber-200 border-amber-500/30 hover:bg-amber-100'
                      )}
                    >
                      Use Semicolon Delimiter (;)
                    </button>
                    {overrideDelimiter && (
                      <button
                        type="button"
                        onClick={() => setOverrideDelimiter(undefined)}
                        className="text-xs text-slate-500 hover:underline min-h-[44px] sm:min-h-0 px-2 sm:px-0"
                      >
                        Reset to auto
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 2. Lossless Round-Trip Badge & Diff */}
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white/60 p-2.5 text-xs dark:border-white/10 dark:bg-zinc-900/40">
                <div className="flex items-center gap-2">
                  {roundTripResult?.isLossless ? (
                    <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <ShieldCheck className="h-4 w-4 text-emerald-500" />
                      <span>✓ Lossless check passed (exact round-trip verification)</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold">
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                      <span>Round-trip difference detected</span>
                    </div>
                  )}
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {DELIM_LABEL[parseResult.delimiter] || 'Delimited'}
                </span>
              </div>

              {/* 3. Physical Line Reconciliation Audit Bar */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-white/10 dark:bg-zinc-900/60 space-y-1.5">
                <div className="flex items-center justify-between font-semibold">
                  <div className="flex items-center gap-1.5">
                    {parseResult.reconciliation.isBalanced ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                        ✓ Reconciliation balanced:
                      </span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400 font-bold">
                        ⚠ Reconciliation discrepancy:
                      </span>
                    )}
                    <span className="font-mono text-slate-700 dark:text-zinc-300">
                      {parseResult.reconciliation.totalPhysicalLines} physical lines in
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {cardsCount} card{cardsCount === 1 ? '' : 's'} ready
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-slate-600 dark:text-zinc-400">
                  <span>{parseResult.reconciliation.counts.cardLines} card lines</span>
                  <span>+</span>
                  <span>{parseResult.reconciliation.counts.header} header</span>
                  <span>+</span>
                  <span>{parseResult.reconciliation.counts.blank} blank</span>
                  <span>+</span>
                  <span>{parseResult.reconciliation.counts.ignored} ignored</span>
                  <span>+</span>
                  <span>{parseResult.reconciliation.counts.attention} attention</span>
                  <span>=</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {parseResult.reconciliation.counts.total} total
                  </span>
                </div>
              </div>

              {/* 4. Ignored Content Confirmation (Code Fences, Surrounding Prose) */}
              {parseResult.ignored.length > 0 && (
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-blue-700 dark:text-blue-300 font-bold">
                      <FileText className="h-4 w-4 text-blue-500" />
                      <span>
                        Ignored wrapper content: {parseResult.ignored.length} line(s) detected (markdown code fences /
                        Gemini prose)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIgnoredExpanded((v) => !v)}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5"
                    >
                      <span>{ignoredExpanded ? 'Hide' : 'Review'}</span>
                      {ignoredExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      checked={ignoredConfirmed}
                      onChange={(e) => setIgnoredConfirmed(e.target.checked)}
                      className="rounded border-slate-300 text-[var(--accent-primary)]"
                    />
                    <span>I confirm these non-card wrapper lines should be excluded from import</span>
                  </label>

                  {ignoredExpanded && (
                    <div className="mt-2 space-y-1.5 max-h-36 overflow-y-auto scrollbar-thin bg-black/5 dark:bg-black/20 p-2 rounded-lg font-mono text-[11px]">
                      {parseResult.ignored.map((item, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="font-bold text-blue-500 shrink-0">Line #{item.lineNumber}</span>
                          <span className="text-slate-500 uppercase text-[9px] shrink-0">[{item.reason}]</span>
                          <span className="truncate text-slate-700 dark:text-zinc-300">{item.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 5. Needs Attention List (Malformed Rows) */}
              {parseResult.needsAttention.length > 0 && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setMalformedExpanded((v) => !v)}
                    className="w-full flex items-center justify-between p-3 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/5 transition text-left"
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        ⚠ {parseResult.needsAttention.length} line(s) need attention (malformed or wrong field count)
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-[11px] font-normal">
                      <span>{malformedExpanded ? 'Hide' : 'Review & Fix'}</span>
                      {malformedExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </div>
                  </button>

                  {malformedExpanded && (
                    <div className="border-t border-rose-500/20 p-3 space-y-3 max-h-60 overflow-y-auto scrollbar-thin">
                      {parseResult.needsAttention.map((row) => {
                        const isSkipped = skippedAttentionLines.has(row.lineNumber);
                        const isEditing = editingAttentionRow?.lineNumber === row.lineNumber;

                        return (
                          <div
                            key={row.lineNumber}
                            className={cx(
                              'rounded-lg p-2.5 space-y-2 border transition',
                              isSkipped
                                ? 'opacity-50 border-slate-200 dark:border-white/5 bg-black/5'
                                : 'border-rose-500/20 bg-white/70 dark:bg-zinc-900/80'
                            )}
                          >
                            <div className="flex items-center justify-between font-mono text-[11px]">
                              <span className="font-bold text-rose-500">Line #{row.lineNumber}</span>
                              <span className="text-slate-500 dark:text-zinc-400 capitalize">
                                {row.reason.replace(/_/g, ' ')}
                              </span>
                            </div>

                            <div className="font-mono text-[11px] bg-black/5 dark:bg-black/30 p-1.5 rounded border border-black/5 dark:border-white/5 whitespace-pre-wrap break-all">
                              {row.raw}
                            </div>

                            {/* Inline Edit Form for Malformed Row */}
                            {isEditing ? (
                              <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-white/10">
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500">Front (Question)</label>
                                  <input
                                    className="input w-full text-xs font-mono"
                                    value={editingAttentionRow.question}
                                    onChange={(e) =>
                                      setEditingAttentionRow((prev) =>
                                        prev ? { ...prev, question: e.target.value } : null
                                      )
                                    }
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500">Back (Answer)</label>
                                  <input
                                    className="input w-full text-xs font-mono"
                                    value={editingAttentionRow.answer}
                                    onChange={(e) =>
                                      setEditingAttentionRow((prev) =>
                                        prev ? { ...prev, answer: e.target.value } : null
                                      )
                                    }
                                  />
                                </div>
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={handleSaveFixedAttentionRow}
                                    className="btn-primary !py-1 !px-2.5 text-xs"
                                  >
                                    Apply Fix
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingAttentionRow(null)}
                                    className="btn-ghost !py-1 !px-2 text-xs"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 pt-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleFixAttentionRow(row)}
                                  className="btn-secondary !py-1 !px-2 text-xs flex items-center gap-1"
                                >
                                  <Edit2 className="h-3 w-3" />
                                  <span>Fix inline</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleImportAsIs(row)}
                                  className="btn-secondary !py-1 !px-2 text-xs"
                                >
                                  Import as is
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSkipAttentionRow(row)}
                                  className="text-xs text-rose-600 hover:underline px-1 font-semibold"
                                >
                                  Skip
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 6. Duplicates Alert & Controls */}
              {parseResult.duplicates.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 overflow-hidden text-xs">
                  <div className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold">
                      <Zap className="h-4 w-4 shrink-0 text-amber-500" />
                      <span>
                        ⚡ {parseResult.duplicates.length} duplicate match(es) detected (in paste or target deck)
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        className="input !py-1 !px-2 text-xs bg-white dark:bg-zinc-800"
                        value={duplicateOption}
                        onChange={(e) => setDuplicateOption(e.target.value as any)}
                        aria-label="Duplicate strategy"
                      >
                        <option value="ask">Strategy: Ask me</option>
                        <option value="skip">Strategy: Skip duplicates</option>
                        <option value="update_answer">Strategy: Update answers</option>
                        <option value="keep_both">Strategy: Keep both</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => setDuplicatesExpanded((v) => !v)}
                        className="text-[11px] text-amber-800 dark:text-amber-200 hover:underline flex items-center gap-0.5"
                      >
                        <span>{duplicatesExpanded ? 'Hide' : 'Review'}</span>
                        {duplicatesExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {duplicatesExpanded && (
                    <div className="border-t border-amber-500/20 p-3 space-y-2 max-h-48 overflow-y-auto scrollbar-thin bg-black/5 dark:bg-black/20 font-mono text-[11px]">
                      {parseResult.duplicates.map((dup, idx) => {
                        const isSkipped = skippedDuplicateLines.has(dup.lineNumber);
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 p-1.5 rounded bg-white/60 dark:bg-zinc-900/60"
                          >
                            <div className="min-w-0 flex-1 truncate">
                              <span className="font-bold text-amber-600 mr-1.5">#{dup.lineNumber}</span>
                              <span>“{dup.question}”</span>
                              <span className="text-[10px] text-slate-400 ml-1.5">[{dup.type}]</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSkippedDuplicateLines((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(dup.lineNumber)) next.delete(dup.lineNumber);
                                  else next.add(dup.lineNumber);
                                  return next;
                                });
                              }}
                              className="text-[10px] font-semibold text-[var(--accent-primary)] hover:underline shrink-0"
                            >
                              {isSkipped ? 'Include' : 'Skip card'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 7. First and Last Rows Preview Summary */}
              {activeCards.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-white/70 p-2.5 dark:border-white/10 dark:bg-zinc-900/60 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">First Card</span>
                    <p className="font-medium text-slate-800 dark:text-zinc-100 truncate">
                      Q: {activeCards[0].question}
                    </p>
                    <p className="text-slate-500 dark:text-zinc-400 truncate">A: {activeCards[0].answer}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white/70 p-2.5 dark:border-white/10 dark:bg-zinc-900/60 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Last Card (#{activeCards.length})
                    </span>
                    <p className="font-medium text-slate-800 dark:text-zinc-100 truncate">
                      Q: {activeCards[activeCards.length - 1].question}
                    </p>
                    <p className="text-slate-500 dark:text-zinc-400 truncate">
                      A: {activeCards[activeCards.length - 1].answer}
                    </p>
                  </div>
                </div>
              )}

              {/* 8. Virtualised Cards Preview with Search & Inline Edit */}
              {activeCards.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-zinc-900/40 space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      Parsed Cards Preview ({filteredPreviewCards.length})
                    </span>

                    <div className="relative w-full sm:w-60">
                      <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search cards..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="input !py-1 !pl-8 text-xs w-full min-h-[44px] sm:min-h-0"
                      />
                    </div>
                  </div>

                  <VirtualizedCardList
                    cards={filteredPreviewCards}
                    editingIndex={editingCardIndex}
                    editFront={editCardFront}
                    editBack={editCardBack}
                    onStartEdit={(idx, card) => {
                      setEditingCardIndex(idx);
                      setEditCardFront(card.question);
                      setEditCardBack(card.answer);
                    }}
                    onCancelEdit={() => setEditingCardIndex(null)}
                    onSaveEdit={handleSaveInlineCardEdit}
                    onEditFrontChange={setEditCardFront}
                    onEditBackChange={setEditCardBack}
                  />
                </div>
              )}
            </motion.div>
          )}
        </div>
      )}
    </Modal>
  );
}

/**
 * Lightweight, high-performance virtualized card row window.
 * Keeps DOM element count tiny (~15 rows) whether parsing 50 or 5,000 cards.
 */
function VirtualizedCardList({
  cards,
  editingIndex,
  editFront,
  editBack,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onEditFrontChange,
  onEditBackChange,
}: {
  cards: ParsedCard[];
  editingIndex: number | null;
  editFront: string;
  editBack: string;
  onStartEdit: (index: number, card: ParsedCard) => void;
  onCancelEdit: () => void;
  onSaveEdit: (index: number) => void;
  onEditFrontChange: (val: string) => void;
  onEditBackChange: (val: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const ROW_HEIGHT = 68;
  const CONTAINER_HEIGHT = 260;
  const totalHeight = cards.length * ROW_HEIGHT;

  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 2);
  const endIndex = Math.min(cards.length, Math.ceil((scrollTop + CONTAINER_HEIGHT) / ROW_HEIGHT) + 2);
  const visibleCards = cards.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="overflow-y-auto scrollbar-thin rounded-xl border border-slate-100 dark:border-white/5 bg-slate-50/50 dark:bg-black/20"
      style={{ height: CONTAINER_HEIGHT }}
      data-testid="virtualized-card-container"
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}>
          {visibleCards.map((card, i) => {
            const actualIndex = startIndex + i;
            const isEditing = editingIndex === actualIndex;

            return (
              <div
                key={actualIndex}
                className="grid grid-cols-[2rem,1fr,1.3fr,auto] gap-2.5 px-3 py-2 border-b border-slate-100 dark:border-white/[0.04] text-xs items-center hover:bg-white/70 dark:hover:bg-zinc-800/40 transition"
                style={{ minHeight: ROW_HEIGHT }}
              >
                <span className="text-slate-400 font-mono text-[11px]">{actualIndex + 1}</span>

                {isEditing ? (
                  <>
                    <input
                      className="input !py-1 text-xs font-medium"
                      value={editFront}
                      onChange={(e) => onEditFrontChange(e.target.value)}
                      autoFocus
                    />
                    <input
                      className="input !py-1 text-xs"
                      value={editBack}
                      onChange={(e) => onEditBackChange(e.target.value)}
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSaveEdit(actualIndex)}
                        className="btn-primary min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 !p-2 sm:!p-1 text-xs"
                        title="Save inline edit"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={onCancelEdit}
                        className="btn-ghost min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 !p-2 sm:!p-1 text-xs"
                        title="Cancel edit"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="font-medium text-slate-800 dark:text-zinc-200 line-clamp-2 select-text">
                      {card.question}
                    </span>
                    <span className="text-slate-600 dark:text-zinc-400 line-clamp-2 select-text">
                      {card.answer}
                    </span>
                    <button
                      type="button"
                      onClick={() => onStartEdit(actualIndex, card)}
                      className="icon-btn min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 !p-2 sm:!p-1 opacity-60 hover:opacity-100"
                      title="Edit card text"
                    >
                      <Edit2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
