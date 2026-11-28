import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  GitMerge,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Deck } from '../types';
import { Modal } from './Modal';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import { downloadFile } from '../lib/storage';
import {
  applyFolderAiSyncPlan,
  buildAiAssistantPrompt,
  computeFolderAiSyncPlan,
  exportFolderToAiCsv,
  parseFolderAiCsv,
} from '../lib/folderAiSync';
import { cx } from '../lib/util';

export interface FolderAiExportSyncModalProps {
  open: boolean;
  onClose: () => void;
  folderId?: string;
  folderName: string;
  decks: Deck[];
}

type ModalTab = 'export' | 'import';
type DiffFilter = 'all' | 'added' | 'edited' | 'removed';

export function FolderAiExportSyncModal({
  open,
  onClose,
  folderId,
  folderName,
  decks,
}: FolderAiExportSyncModalProps) {
  const store = useStore();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<ModalTab>('export');
  const [copiedMode, setCopiedMode] = useState<'csv' | 'prompt' | null>(null);
  const [rawCsvText, setRawCsvText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [removeMissing, setRemoveMissing] = useState(false);
  const [protectLearned, setProtectLearned] = useState(true);
  const [unselectedAsHidden, setUnselectedAsHidden] = useState(false);
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(() => new Set());
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('all');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setExcludedKeys(new Set());
    setDiffFilter('all');
  }, [rawCsvText, removeMissing, protectLearned]);

  const exportBundle = useMemo(
    () => exportFolderToAiCsv(folderName, decks),
    [folderName, decks],
  );

  const aiPrompt = useMemo(
    () => buildAiAssistantPrompt(folderName, decks),
    [folderName, decks],
  );

  const defaultDeckName = decks[0]?.name || `${folderName} Deck`;

  const parseResult = useMemo(() => {
    if (!rawCsvText.trim()) return null;
    return parseFolderAiCsv(rawCsvText, defaultDeckName);
  }, [rawCsvText, defaultDeckName]);

  const syncPlan = useMemo(() => {
    if (!parseResult || parseResult.rows.length === 0) return null;
    return computeFolderAiSyncPlan(decks, parseResult.rows, {
      removeMissing,
      protectLearnedFromRemoval: protectLearned,
    });
  }, [decks, parseResult, removeMissing, protectLearned]);

  const allChangeKeys = useMemo(() => {
    if (!syncPlan) return [] as string[];
    return [
      ...syncPlan.edited.map((item) => `edit:${item.existing.id}`),
      ...syncPlan.added.map((_, idx) => `add:${idx}`),
      ...syncPlan.removed.map((item) => `rem:${item.card.id}`),
    ];
  }, [syncPlan]);

  const unselectedHiddenCounts = useMemo(() => {
    if (!syncPlan || !unselectedAsHidden) {
      return { added: 0, edited: 0, total: 0 };
    }
    const added = syncPlan.added.filter((_, idx) => excludedKeys.has(`add:${idx}`)).length;
    const edited = syncPlan.edited.filter((item) => excludedKeys.has(`edit:${item.existing.id}`)).length;
    return { added, edited, total: added + edited };
  }, [syncPlan, unselectedAsHidden, excludedKeys]);

  const filteredSyncPlan = useMemo(() => {
    if (!syncPlan) return null;
    const edited = unselectedAsHidden
      ? syncPlan.edited.map((item) =>
          excludedKeys.has(`edit:${item.existing.id}`)
            ? { ...item, newHidden: true, hidden: true }
            : item,
        )
      : syncPlan.edited.filter((item) => !excludedKeys.has(`edit:${item.existing.id}`));
    const added = unselectedAsHidden
      ? syncPlan.added.map((item, idx) =>
          excludedKeys.has(`add:${idx}`) ? { ...item, hidden: true } : item,
        )
      : syncPlan.added.filter((_, idx) => !excludedKeys.has(`add:${idx}`));
    const removed = syncPlan.removed.filter((item) => !excludedKeys.has(`rem:${item.card.id}`));
    const existingNames = new Set(decks.map((d) => d.name.trim().toLowerCase()));
    const newDeckNameSet = new Set<string>();
    for (const item of [...added, ...edited]) {
      const target = item.targetDeckName.trim();
      if (target && !existingNames.has(target.toLowerCase())) {
        newDeckNameSet.add(target);
      }
    }
    return {
      ...syncPlan,
      edited,
      added,
      removed,
      newDeckNames: Array.from(newDeckNameSet),
    };
  }, [syncPlan, excludedKeys, decks, unselectedAsHidden]);

  const toggleChangeKey = (key: string) => {
    setExcludedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleClose = () => {
    setCopiedMode(null);
    setExcludedKeys(new Set());
    setDiffFilter('all');
    onClose();
  };

  const handleDownloadCsv = () => {
    downloadFile(exportBundle.filename, exportBundle.csv, 'text/csv;charset=utf-8');
    toast.push(`Exported ${exportBundle.cardCount} cards from "${folderName}"`);
  };

  const handleCopy = async (mode: 'csv' | 'prompt') => {
    const payload =
      mode === 'csv'
        ? exportBundle.csv
        : `${aiPrompt}\n\n\`\`\`csv\n${exportBundle.csv.trim()}\n\`\`\``;
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedMode(mode);
      toast.push(
        mode === 'csv'
          ? 'Folder CSV copied to clipboard'
          : 'AI prompt + Folder CSV copied — paste into ChatGPT, Claude, or Gemini',
      );
      setTimeout(() => setCopiedMode((curr) => (curr === mode ? null : curr)), 2200);
    } catch {
      toast.push('Clipboard blocked — use Download CSV instead', { kind: 'error' });
    }
  };

  const handleFilePick = async (file: File) => {
    try {
      const text = await file.text();
      setRawCsvText(text);
      setUploadedFileName(file.name);
    } catch {
      toast.push('Could not read CSV file', { kind: 'error' });
    }
  };

  const handleApplyAiChanges = () => {
    if (!filteredSyncPlan) return;
    const applied = applyFolderAiSyncPlan(decks, filteredSyncPlan);

    // 1. Update existing decks while keeping 100% of SRS progress on unchanged & edited cards
    for (const deck of decks) {
      const nextCards = applied.updatedDecks.get(deck.id);
      if (nextCards) {
        store.updateDeckCards(deck.id, nextCards);
      }
    }

    // 2. Create any new decks introduced by the AI inside this folder
    for (const newDeck of applied.newDecks) {
      const created = store.addDeck(newDeck.name, [], 'AI Folder CSV Sync', folderId);
      store.updateDeckCards(created.id, newDeck.cards);
    }

    const parts: string[] = [];
    if (applied.summary.added > 0) parts.push(`+${applied.summary.added} added`);
    if (applied.summary.edited > 0) parts.push(`~${applied.summary.edited} updated (progress preserved)`);
    if (applied.summary.removed > 0) parts.push(`-${applied.summary.removed} removed`);
    if (applied.summary.newDecksCount > 0) parts.push(`${applied.summary.newDecksCount} new set(s)`);
    if (applied.summary.protectedCount > 0) {
      parts.push(`${applied.summary.protectedCount} learned card(s) protected`);
    }

    toast.push(
      parts.length > 0
        ? `Folder synced: ${parts.join(', ')}`
        : 'No changes needed — all cards already match',
      { kind: 'success' },
    );

    setRawCsvText('');
    setUploadedFileName(null);
    handleClose();
  };

  const hasChangesToApply =
    !!filteredSyncPlan &&
    (filteredSyncPlan.added.length > 0 ||
      filteredSyncPlan.edited.length > 0 ||
      filteredSyncPlan.removed.length > 0);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      icon={<FileSpreadsheet className="h-5 w-5 text-[var(--accent)]" />}
      title={`AI Folder CSV · ${folderName}`}
      subtitle={`${exportBundle.deckCount} ${exportBundle.deckCount === 1 ? 'deck' : 'decks'} · ${exportBundle.cardCount} cards (${exportBundle.learnedCount} with learning progress${exportBundle.hiddenCount > 0 ? `, ${exportBundle.hiddenCount} hidden` : ''})`}
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="btn-ghost text-xs cursor-pointer"
          >
            Close
          </button>

          {activeTab === 'export' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('import')}
                className="btn-secondary text-xs cursor-pointer"
              >
                Submit AI Results →
              </button>
              <button
                type="button"
                data-testid="folder-ai-download-csv-btn"
                onClick={handleDownloadCsv}
                disabled={exportBundle.cardCount === 0}
                className="btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download CSV</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="folder-ai-apply-btn"
              onClick={handleApplyAiChanges}
              disabled={!syncPlan || !hasChangesToApply}
              className="btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <GitMerge className="h-3.5 w-3.5" />
              <span>
                {unselectedHiddenCounts.total > 0
                  ? `Apply Changes (${unselectedHiddenCounts.total} unselected as Hidden)`
                  : 'Apply Changes (Preserve Progress)'}
              </span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Segmented Step Switcher */}
        <div
          role="tablist"
          aria-label="Folder AI CSV workflow"
          className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-subtle)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            data-testid="folder-ai-tab-export"
            onClick={() => setActiveTab('export')}
            className={cx(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition duration-150 cursor-pointer',
              activeTab === 'export'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>1. Export for AI</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            data-testid="folder-ai-tab-import"
            onClick={() => setActiveTab('import')}
            className={cx(
              'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition duration-150 cursor-pointer',
              activeTab === 'import'
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>2. Submit AI Results</span>
          </button>
        </div>

        {/* TAB 1: EXPORT FOR AI */}
        {activeTab === 'export' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Safe Round-Trip Format (`card_id,deck,front,back,tags,hidden`)
                  </p>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Every card includes its stable <code className="font-mono text-[11px]">card_id</code> and marks hidden cards in the <code className="font-mono text-[11px]">hidden</code> column. When your AI assistant edits wording, adds new cards, or suggests removals, submitting the updated CSV back will keep 100% of your FSRS/SM-2 reviews, intervals, and due dates untouched.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="folder-ai-copy-prompt-btn"
                  onClick={() => handleCopy('prompt')}
                  disabled={exportBundle.cardCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-base)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] transition duration-150 cursor-pointer disabled:opacity-50"
                >
                  {copiedMode === 'prompt' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
                  <span>{copiedMode === 'prompt' ? 'Copied Prompt + CSV' : 'Copy AI Prompt + CSV'}</span>
                </button>

                <button
                  type="button"
                  data-testid="folder-ai-copy-csv-btn"
                  onClick={() => handleCopy('csv')}
                  disabled={exportBundle.cardCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-base)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition duration-150 cursor-pointer disabled:opacity-50"
                >
                  {copiedMode === 'csv' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedMode === 'csv' ? 'Copied CSV' : 'Copy CSV Only'}</span>
                </button>
              </div>
            </div>

            {/* Ready-to-use AI Instructions Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                <span>AI Instructions Preview</span>
                <span>{exportBundle.filename}</span>
              </div>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)] scrollbar-thin">
                {aiPrompt}
              </pre>
            </div>
          </div>
        )}

        {/* TAB 2: SUBMIT AI RESULTS */}
        {activeTab === 'import' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--text-secondary)]">
                Upload the AI&apos;s CSV file or paste its CSV output (markdown code blocks are stripped automatically).
              </p>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFilePick(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] transition duration-150 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadedFileName ? uploadedFileName : 'Upload .csv'}</span>
                </button>
              </div>
            </div>

            <textarea
              data-testid="folder-ai-paste-input"
              value={rawCsvText}
              onChange={(e) => setRawCsvText(e.target.value)}
              rows={6}
              placeholder={`Paste AI CSV here...\ncard_id,deck,front,back,tags,hidden`}
              className="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-[var(--surface-base)] p-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />

            {/* Warnings */}
            {parseResult && parseResult.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>CSV Parse Notes ({parseResult.warnings.length})</span>
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {parseResult.warnings.slice(0, 4).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Safety Options */}
            <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-3.5 space-y-2.5">
              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="folder-ai-unselected-as-hidden-toggle"
                  checked={unselectedAsHidden}
                  onChange={(e) => setUnselectedAsHidden(e.target.checked)}
                  className="mt-0.5 rounded border-stone-300 accent-[var(--accent)] cursor-pointer"
                />
                <span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Import unselected cards as Hidden
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)]">
                    Unchecked new or edited cards will still be included in the set, but marked as hidden (`hidden: true`) instead of skipped.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none border-t border-stone-200 dark:border-stone-800 pt-2.5">
                <input
                  type="checkbox"
                  data-testid="folder-ai-remove-missing-checkbox"
                  checked={removeMissing}
                  onChange={(e) => setRemoveMissing(e.target.checked)}
                  className="mt-0.5 rounded border-stone-300 accent-[var(--accent)] cursor-pointer"
                />
                <span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Remove cards omitted from the AI CSV
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)]">
                    Turn on if the AI returned the full folder CSV with deletions. Leave off if you only pasted new/edited cards.
                  </span>
                </span>
              </label>

              {removeMissing && (
                <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none pl-5 border-t border-stone-200 dark:border-stone-800 pt-2.5">
                  <input
                    type="checkbox"
                    data-testid="folder-ai-protect-learned-checkbox"
                    checked={protectLearned}
                    onChange={(e) => setProtectLearned(e.target.checked)}
                    className="mt-0.5 rounded border-stone-300 accent-[var(--accent)] cursor-pointer"
                  />
                  <span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Protect already learned, learning, &amp; due cards from deletion
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)]">
                      Only unstudied (New) cards can be deleted; any card with SRS progress is kept safely.
                    </span>
                  </span>
                </label>
              )}
            </div>

            {/* Live Diff Preview */}
            {syncPlan && filteredSyncPlan && (
              <div
                data-testid="folder-ai-diff-preview"
                className="rounded-xl border border-stone-200 dark:border-stone-800 bg-[var(--surface-card)] p-3.5 space-y-3"
              >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] px-2 py-1.5">
                    <div className="font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      +{filteredSyncPlan.added.length}
                      {filteredSyncPlan.added.length !== syncPlan.added.length && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">
                          /{syncPlan.added.length}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      New Cards
                      {unselectedHiddenCounts.added > 0 && (
                        <span className="block text-[9px] font-mono text-amber-600 dark:text-amber-400">
                          ({unselectedHiddenCounts.added} as hidden)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] px-2 py-1.5">
                    <div className="font-mono text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      ~{filteredSyncPlan.edited.length}
                      {filteredSyncPlan.edited.length !== syncPlan.edited.length && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">
                          /{syncPlan.edited.length}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Edited (SRS Kept)
                      {unselectedHiddenCounts.edited > 0 && (
                        <span className="block text-[9px] font-mono text-amber-600 dark:text-amber-400">
                          ({unselectedHiddenCounts.edited} as hidden)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] px-2 py-1.5">
                    <div className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {syncPlan.unchanged.length}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Unchanged
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] px-2 py-1.5">
                    <div className="font-mono text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
                      -{filteredSyncPlan.removed.length}
                      {filteredSyncPlan.removed.length !== syncPlan.removed.length && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">
                          /{syncPlan.removed.length}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      To Remove
                    </div>
                  </div>
                </div>

                {syncPlan.protectedFromRemoval.length > 0 && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>{syncPlan.protectedFromRemoval.length}</strong> already learned/due card(s) omitted from the CSV are protected and will NOT be deleted.
                    </span>
                  </div>
                )}

                {filteredSyncPlan.newDeckNames.length > 0 && (
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    New sets to create in <strong>{folderName}</strong>:{' '}
                    <span className="font-mono text-[var(--text-primary)]">
                      {filteredSyncPlan.newDeckNames.join(', ')}
                    </span>
                  </div>
                )}

                {/* Full interactive review list (all additions, edits, and removals with checkboxes) */}
                {(syncPlan.edited.length > 0 || syncPlan.added.length > 0 || syncPlan.removed.length > 0) && (
                  <div className="space-y-2 border-t border-stone-200 dark:border-stone-800 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { id: 'all' as const, label: `All (${allChangeKeys.length})`, show: true },
                          { id: 'added' as const, label: `Added (${syncPlan.added.length})`, show: syncPlan.added.length > 0 },
                          { id: 'edited' as const, label: `Edited (${syncPlan.edited.length})`, show: syncPlan.edited.length > 0 },
                          { id: 'removed' as const, label: `Removed (${syncPlan.removed.length})`, show: syncPlan.removed.length > 0 },
                        ]
                          .filter((tab) => tab.show)
                          .map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setDiffFilter(tab.id)}
                              className={cx(
                                'rounded-md border px-2 py-1 font-mono text-[10px] font-semibold transition duration-150 cursor-pointer',
                                diffFilter === tab.id
                                  ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                                  : 'border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                              )}
                            >
                              {tab.label}
                            </button>
                          ))}
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[10px]">
                        <button
                          type="button"
                          data-testid="folder-ai-select-all-btn"
                          onClick={() => setExcludedKeys(new Set())}
                          className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Select all
                        </button>
                        <span className="text-[var(--text-muted)]">·</span>
                        <button
                          type="button"
                          data-testid="folder-ai-deselect-all-btn"
                          onClick={() => setExcludedKeys(new Set(allChangeKeys))}
                          className="font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                        >
                          Deselect all
                        </button>
                      </div>
                    </div>

                    <div
                      data-testid="folder-ai-changes-list"
                      className="max-h-[42vh] overflow-y-auto divide-y divide-stone-200 dark:divide-stone-800 rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] px-2.5 text-xs scrollbar-thin"
                    >
                      {(diffFilter === 'all' || diffFilter === 'edited') &&
                        syncPlan.edited.map((item) => {
                          const key = `edit:${item.existing.id}`;
                          const checked = !excludedKeys.has(key);
                          const importAsHidden = !checked && unselectedAsHidden;
                          return (
                            <label
                              key={key}
                              className={cx(
                                'flex items-start gap-2.5 py-2.5 cursor-pointer transition-opacity',
                                !checked && !unselectedAsHidden && 'opacity-45',
                              )}
                            >
                              <input
                                type="checkbox"
                                data-testid={`folder-ai-item-checkbox-${key}`}
                                checked={checked}
                                onChange={() => toggleChangeKey(key)}
                                className="mt-1 rounded border-stone-300 accent-[var(--accent)] cursor-pointer shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                      EDIT
                                    </span>
                                    {importAsHidden ? (
                                      <span
                                        data-testid={`folder-ai-item-hidden-badge-${key}`}
                                        className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300"
                                      >
                                        ADD AS HIDDEN
                                      </span>
                                    ) : item.newHidden ? (
                                      <span className="rounded bg-stone-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                                        HIDDEN
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                    {item.targetDeckName}
                                  </span>
                                </div>
                                <p className="font-medium text-[var(--text-primary)] whitespace-pre-wrap break-words leading-snug">
                                  {item.newFront}
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap break-words leading-relaxed">
                                  {item.newBack}
                                </p>
                              </div>
                            </label>
                          );
                        })}

                      {(diffFilter === 'all' || diffFilter === 'added') &&
                        syncPlan.added.map((item, idx) => {
                          const key = `add:${idx}`;
                          const checked = !excludedKeys.has(key);
                          const importAsHidden = !checked && unselectedAsHidden;
                          return (
                            <label
                              key={key}
                              data-testid={`folder-ai-add-row-${idx}`}
                              className={cx(
                                'flex items-start gap-2.5 py-2.5 cursor-pointer transition-opacity',
                                !checked && !unselectedAsHidden && 'opacity-45',
                              )}
                            >
                              <input
                                type="checkbox"
                                data-testid={`folder-ai-item-checkbox-${key}`}
                                checked={checked}
                                onChange={() => toggleChangeKey(key)}
                                className="mt-1 rounded border-stone-300 accent-[var(--accent)] cursor-pointer shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                      ADD #{idx + 1}
                                    </span>
                                    {importAsHidden ? (
                                      <span
                                        data-testid={`folder-ai-item-hidden-badge-${key}`}
                                        className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300"
                                      >
                                        ADD AS HIDDEN
                                      </span>
                                    ) : item.hidden ? (
                                      <span className="rounded bg-stone-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                                        HIDDEN
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                    {item.targetDeckName}
                                  </span>
                                </div>
                                <p className="font-medium text-[var(--text-primary)] whitespace-pre-wrap break-words leading-snug">
                                  {item.front}
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap break-words leading-relaxed">
                                  {item.back}
                                </p>
                              </div>
                            </label>
                          );
                        })}

                      {(diffFilter === 'all' || diffFilter === 'removed') &&
                        syncPlan.removed.map((item) => {
                          const key = `rem:${item.card.id}`;
                          const checked = !excludedKeys.has(key);
                          return (
                            <label
                              key={key}
                              className={cx(
                                'flex items-start gap-2.5 py-2.5 cursor-pointer transition-opacity',
                                !checked && 'opacity-45',
                              )}
                            >
                              <input
                                type="checkbox"
                                data-testid={`folder-ai-item-checkbox-${key}`}
                                checked={checked}
                                onChange={() => toggleChangeKey(key)}
                                className="mt-1 rounded border-stone-300 accent-[var(--accent)] cursor-pointer shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-600 dark:text-rose-400">
                                    DEL
                                  </span>
                                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                    {item.deckName}
                                  </span>
                                </div>
                                <p className="font-medium text-[var(--text-secondary)] line-through whitespace-pre-wrap break-words leading-snug">
                                  {item.card.front}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)] whitespace-pre-wrap break-words leading-relaxed">
                                  {item.card.back}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
