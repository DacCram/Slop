import React, { useState } from 'react';
import { BookOpen, CheckCircle2, AlertTriangle, Code, Eye } from 'lucide-react';
import { parseJournalEntry } from '../lib/features/journal';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { cx } from '../lib/util';

interface JournalTableProps {
  text: string;
  className?: string;
  fallbackRenderer?: (text: string) => React.ReactNode;
}

export function JournalTable({ text, className, fallbackRenderer }: JournalTableProps) {
  const [showRaw, setShowRaw] = useState(false);
  const featureActive = isFeatureEnabled('journalRenderer');

  const journal = featureActive ? parseJournalEntry(text) : null;

  if (!journal) {
    if (fallbackRenderer) return <>{fallbackRenderer(text)}</>;
    return <p className={cx('leading-relaxed', className)}>{text}</p>;
  }

  const formatAmount = (num?: number) => {
    if (num === undefined || num === null) return '';
    return `£${num.toLocaleString('en-GB')}`;
  };

  return (
    <div
      className={cx(
        'relative w-full max-w-xl mx-auto my-3 rounded-2xl border border-[var(--border-subtle)]',
        'bg-[var(--surface-card)]/95 backdrop-blur-md shadow-card overflow-hidden text-left transition-all duration-200',
        className
      )}
    >
      {/* Specular highlight top light catch line (Apple liquid glass) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent" />

      {/* Header bar */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            General Journal
          </span>
        </div>

        <button
          type="button"
          data-testid="toggle-raw-view"
          onClick={(e) => {
            e.stopPropagation();
            setShowRaw(!showRaw);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium min-h-[36px] sm:min-h-[32px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] border border-transparent hover:border-[var(--border-subtle)] transition cursor-pointer"
          aria-label={showRaw ? 'Switch to ledger view' : 'Show raw journal text'}
        >
          {showRaw ? (
            <>
              <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Ledger view</span>
            </>
          ) : (
            <>
              <Code className="h-3.5 w-3.5" />
              <span>Show raw</span>
            </>
          )}
        </button>
      </div>

      {/* Content */}
      {showRaw ? (
        <div className="p-4 bg-[var(--surface-base)]/50 font-mono text-xs sm:text-sm text-[var(--text-primary)] break-words select-text">
          {journal.raw}
        </div>
      ) : (
        <div className="p-4 space-y-3 font-sans">
          {/* Mobile View (< 640px / 390px screens): Vertically Stacked Debit & Credit Cards */}
          <div className="sm:hidden space-y-2.5 font-mono">
            {/* Debit Lines */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold tracking-wider text-[var(--text-tertiary)] uppercase font-sans">
                Debit Entries (Dr)
              </div>
              {journal.debits.map((d, i) => (
                <div
                  key={`mob-dr-${i}`}
                  className="flex items-center justify-between p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-700 dark:text-sky-300">
                      Dr
                    </span>{' '}
                    <span className="font-semibold truncate text-[var(--text-primary)] font-sans">
                      {d.account}
                    </span>
                  </div>
                  <span className="font-bold tabular-nums text-sky-700 dark:text-sky-300 shrink-0 ml-2">
                    {formatAmount(d.amount)}
                  </span>
                </div>
              ))}
            </div>

            {/* Credit Lines */}
            <div className="space-y-1.5 pt-1">
              <div className="text-[10px] font-bold tracking-wider text-[var(--text-tertiary)] uppercase font-sans pl-2">
                Credit Entries (Cr)
              </div>
              {journal.credits.map((c, i) => (
                <div
                  key={`mob-cr-${i}`}
                  className="flex items-center justify-between p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs pl-3 sm:pl-4"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300">
                      Cr
                    </span>{' '}
                    <span className="font-semibold truncate text-[var(--text-primary)] font-sans">
                      {c.account}
                    </span>
                  </div>
                  <span className="font-bold tabular-nums text-amber-700 dark:text-amber-300 shrink-0 ml-2">
                    {formatAmount(c.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Desktop/Tablet Table (>= 640px) */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Account & Explanation</th>
                  <th className="py-2 px-3 text-right font-mono">Debit (£)</th>
                  <th className="py-2 pl-3 text-right font-mono">Credit (£)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]/40 font-mono">
                {/* Debit lines */}
                {journal.debits.map((d, i) => (
                  <tr key={`dr-${i}`} className="hover:bg-[var(--surface-subtle)]/30 transition-colors">
                    <td className="py-2.5 pr-3 font-sans">
                      <div className="flex items-center gap-2">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-bold font-mono bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                          Dr
                        </span>{' '}
                        <span className="font-semibold text-[var(--text-primary)] select-text">
                          {d.account}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatAmount(d.amount)}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-[var(--text-secondary)] tabular-nums">-</td>
                  </tr>
                ))}

                {/* Credit lines (indented) */}
                {journal.credits.map((c, i) => (
                  <tr key={`cr-${i}`} className="hover:bg-[var(--surface-subtle)]/30 transition-colors">
                    <td className="py-2.5 pr-3 font-sans pl-6 sm:pl-8">
                      <div className="flex items-center gap-2">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-bold font-mono bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                          Cr
                        </span>{' '}
                        <span className="font-semibold text-[var(--text-primary)] select-text">
                          {c.account}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-[var(--text-secondary)] tabular-nums">-</td>
                    <td className="py-2.5 pl-3 text-right font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatAmount(c.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Balance check footer banner */}
          <div className="pt-2 border-t border-[var(--border-subtle)]">
            {journal.isBalanced === true && (
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-[var(--state-review-subtle)] border border-[var(--state-review)]/30 text-[var(--state-review)] font-medium">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Balanced entry</span>
                </div>
                {journal.totalDebit !== undefined && (
                  <span className="font-mono font-bold tabular-nums">
                    Total: {formatAmount(journal.totalDebit)}
                  </span>
                )}
              </div>
            )}

            {journal.isBalanced === false && (
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    Unbalanced: Dr {formatAmount(journal.totalDebit)} ≠ Cr {formatAmount(journal.totalCredit)}
                  </span>
                </div>
                {journal.totalDebit !== undefined && journal.totalCredit !== undefined && (
                  <span className="font-mono font-bold tabular-nums">
                    Diff: £{Math.abs(journal.totalDebit - journal.totalCredit).toLocaleString('en-GB')}
                  </span>
                )}
              </div>
            )}

            {journal.isBalanced === null && (
              <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                <span>Account names only (no amounts specified)</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
