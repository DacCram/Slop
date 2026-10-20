import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar,
  Check,
  Folder as FolderIcon,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { Deck, Folder } from '../types';
import {
  type FolderExamConfig,
  saveFolderExamConfig,
  clearFolderExamConfig,
  calculateFolderExamMetrics,
} from '../lib/examCountdown';
import { srsToday } from '../lib/date';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { cx } from '../lib/util';

export interface ExamCountdownModalProps {
  open: boolean;
  folder: Folder;
  decks: Deck[];
  initialConfig?: FolderExamConfig | null;
  onClose: () => void;
  onSaved: (config: FolderExamConfig | null) => void;
}

export function ExamCountdownModal({
  open,
  folder,
  decks,
  initialConfig,
  onClose,
  onSaved,
}: ExamCountdownModalProps) {
  useBodyScrollLock(open);

  const folderDecks = useMemo(
    () => decks.filter((d) => d.folderId === folder.id),
    [decks, folder.id],
  );

  const [examName, setExamName] = useState(
    initialConfig?.examName || `${folder.name} Final Exam`,
  );
  const [targetDate, setTargetDate] = useState(
    initialConfig?.targetDate || '',
  );
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>(
    initialConfig?.selectedDeckIds && initialConfig.selectedDeckIds.length > 0
      ? initialConfig.selectedDeckIds
      : folderDecks.map((d) => d.id),
  );

  useEffect(() => {
    if (open) {
      setExamName(initialConfig?.examName || `${folder.name} Final Exam`);
      setTargetDate(initialConfig?.targetDate || '');
      setSelectedDeckIds(
        initialConfig?.selectedDeckIds && initialConfig.selectedDeckIds.length > 0
          ? initialConfig.selectedDeckIds
          : folderDecks.map((d) => d.id),
      );
    }
  }, [open, folder.name, folderDecks, initialConfig]);

  // Esc key to close
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const previewConfig: FolderExamConfig | null = useMemo(() => {
    if (!targetDate) return null;
    return {
      folderId: folder.id,
      examName: examName.trim() || `${folder.name} Exam`,
      targetDate,
      selectedDeckIds,
    };
  }, [examName, folder.id, folder.name, selectedDeckIds, targetDate]);

  const metrics = useMemo(() => {
    if (!previewConfig) return null;
    return calculateFolderExamMetrics(previewConfig, decks);
  }, [decks, previewConfig]);

  if (!open) return null;

  const handleToggleDeck = (id: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(id) ? prev.filter((dId) => dId !== id) : [...prev, id],
    );
  };

  const handleSelectAll = () => {
    setSelectedDeckIds(folderDecks.map((d) => d.id));
  };

  const handleDeselectAll = () => {
    setSelectedDeckIds([]);
  };

  const handleSave = () => {
    if (!targetDate) return;
    const config: FolderExamConfig = {
      folderId: folder.id,
      examName: examName.trim() || `${folder.name} Exam`,
      targetDate,
      selectedDeckIds: selectedDeckIds.length > 0 ? selectedDeckIds : folderDecks.map((d) => d.id),
    };
    saveFolderExamConfig(config);
    onSaved(config);
    onClose();
  };

  const handleClear = () => {
    clearFolderExamConfig(folder.id);
    onSaved(null);
    onClose();
  };

  const minDate = srsToday();

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 8 }}
          transition={{ duration: 0.18 }}
          className="relative w-full max-w-lg rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
        >
          {/* Top specular highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-subtle)]">
                <Calendar className="h-5 w-5" />
              </span>
              <div>
                <h2 id="exam-modal-title" className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Course Exam Countdown
                </h2>
                <p className="text-xs text-[var(--text-secondary)] flex items-center gap-1">
                  <FolderIcon className="h-3 w-3" />
                  <span>{folder.name}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-lg"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Form */}
          <div className="space-y-3.5">
            {/* Exam Name */}
            <div>
              <label htmlFor="exam-name-input" className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono mb-1">
                Exam Title
              </label>
              <input
                id="exam-name-input"
                type="text"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                placeholder="e.g. AC116 Audit Final Exam"
                className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {/* Target Date */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="exam-date-input" className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                  Target Exam Date
                </label>
                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                  YYYY-MM-DD
                </span>
              </div>
              <input
                id="exam-date-input"
                type="date"
                min={minDate}
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="exam-date-text-fallback"
                  data-testid="exam-date-text-fallback"
                  type="text"
                  placeholder="Or type date: YYYY-MM-DD"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value.trim())}
                  pattern="\d{4}-\d{2}-\d{2}"
                  className="w-full h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  aria-label="Target exam date text entry fallback (YYYY-MM-DD)"
                />
              </div>
            </div>

            {/* Included Decks */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                  Study Sets in Scope ({selectedDeckIds.length}/{folderDecks.length})
                </span>
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--accent)]">
                  <button type="button" onClick={handleSelectAll} className="hover:underline">
                    All
                  </button>
                  <span className="text-[var(--border-subtle)]">·</span>
                  <button type="button" onClick={handleDeselectAll} className="hover:underline">
                    None
                  </button>
                </div>
              </div>

              <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-2 scrollbar-thin">
                {folderDecks.map((deck) => {
                  const isChecked = selectedDeckIds.includes(deck.id);
                  return (
                    <label
                      key={deck.id}
                      className={cx(
                        'flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition',
                        isChecked
                          ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]',
                      )}
                    >
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleDeck(deck.id)}
                          className="rounded border-[var(--border-subtle)] text-[var(--accent)] focus:ring-[var(--accent)]"
                        />
                        <span className="truncate">{deck.name}</span>
                      </div>
                      <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                        {deck.cards.length} cards
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Live Calculation Preview Banner */}
            {metrics && (
              <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-subtle)]/40 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between font-bold">
                  <span className="flex items-center gap-1.5 text-[var(--accent)]">
                    <Sparkles className="h-4 w-4" />
                    <span>Exam Readiness Projection</span>
                  </span>
                  <span className="font-mono text-sm text-[var(--text-primary)]">
                    {metrics.daysRemaining} Days Left
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="p-2 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                    <div className="text-base font-bold text-[var(--text-primary)]">{metrics.totalCards}</div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Total Cards</div>
                  </div>
                  <div className="p-2 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                    <div className="text-base font-bold text-emerald-400">{metrics.coveragePercent}%</div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">Covered</div>
                  </div>
                  <div className="p-2 rounded-xl bg-[var(--surface-card)] border border-[var(--border-subtle)]">
                    <div className="text-base font-bold text-amber-300">
                      {metrics.requiredDailyPace}
                    </div>
                    <div className="text-[9px] text-[var(--text-muted)] uppercase">New/Day Req</div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <TrendingUp className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>
                    Need ~{metrics.requiredDailyPace} cards/day to reach 100% maturity before the exam.
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
            {initialConfig ? (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove Target</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary text-xs px-3.5 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!targetDate || selectedDeckIds.length === 0}
                className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>Save Exam Target</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
