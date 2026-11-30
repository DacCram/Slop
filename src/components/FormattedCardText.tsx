import React, { useMemo } from 'react';
import { Info, AlertCircle, Lightbulb, AlertTriangle } from 'lucide-react';
import { cx } from '../lib/util';
import { JournalTable } from './JournalTable';
import { parseJournalEntry } from '../lib/features/journal';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { splitFormula, type FormulaSplit } from '../lib/formulaFormatter';
import {
  parseCardBlocks,
  hasStructuredCardFormatting,
  type CardBlock,
} from '../lib/cardContentFormatter';

interface FormattedCardTextProps {
  text: string;
  isAnswer?: boolean;
  className?: string;
}

export { parseCardBlocks, hasStructuredCardFormatting, type CardBlock };

/**
 * Toggles bold/key-term markers (**...**) around a selected phrase within fullText.
 * If the selected text is already wrapped in **...**, the markers are removed.
 * Otherwise, **...** is wrapped around the selected phrase.
 */
export function toggleKeyTermHighlight(fullText: string, selectedText: string): string {
  let trimmed = selectedText.trim();
  if (!trimmed || !fullText) return fullText;

  // Case 1: The user selected text that already includes the ** wrappers
  if (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4) {
    const inner = trimmed.slice(2, -2);
    return fullText.replace(trimmed, inner);
  }

  // Case 2: The selected text is already wrapped in ** in fullText
  const boldWrapped = `**${trimmed}**`;
  if (fullText.includes(boldWrapped)) {
    return fullText.replace(boldWrapped, trimmed);
  }

  // Case 3: Wrap the first unwrapped instance of trimmed
  const idx = fullText.indexOf(trimmed);
  if (idx !== -1) {
    return fullText.slice(0, idx) + boldWrapped + fullText.slice(idx + trimmed.length);
  }

  return fullText;
}

/**
 * Parses inline formatting like cloze deletions, **bold**, *italic*, `code`, ~~strikethrough~~, ==highlight== into React nodes.
 */
export function parseInlineFormatting(str: string, isAnswer = false): React.ReactNode[] {
  if (!str) return [];
  const regex = /(\{\{c\d+::.*?\}\}|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`|~~[^~]+~~|==[^=]+==)/g;
  const parts = str.split(regex);

  return parts.map((part, index) => {
    if (part.startsWith('{{c') && part.endsWith('}}')) {
      const match = /^\{\{c(\d+)::(.*?)(?:::([^}]+))?\}\}$/.exec(part);
      if (match) {
        const idx = match[1];
        const ans = match[2];
        const hint = match[3];
        return (
          <span
            key={index}
            className={cx(
              'inline-flex items-center gap-1 mx-1 px-2 py-0.5 rounded-lg border font-semibold text-sm shadow-xs transition-colors',
              isAnswer
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                : 'bg-[var(--accent)]/15 border-[var(--accent)]/30 text-[var(--accent)]',
            )}
          >
            <span className="text-[10px] font-mono opacity-70">c{idx}</span>
            <span>{isAnswer ? ans : (hint ? `[...${hint}]` : '[...]')}</span>
          </span>
        );
      }
    }
    if (part.startsWith('***') && part.endsWith('***') && part.length >= 6) {
      return (
        <strong key={index} className="font-semibold text-[var(--text-primary)] underline decoration-[var(--accent)]/40 decoration-2 underline-offset-4">
          <em className="italic">{part.slice(3, -3)}</em>
        </strong>
      );
    }
    if ((part.startsWith('**') && part.endsWith('**') && part.length >= 4) ||
        (part.startsWith('__') && part.endsWith('__') && part.length >= 4)) {
      return (
        <strong key={index} className="font-semibold text-[var(--text-primary)] underline decoration-[var(--accent)]/40 decoration-2 underline-offset-4">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if ((part.startsWith('*') && part.endsWith('*') && part.length >= 2) ||
        (part.startsWith('_') && part.endsWith('_') && part.length >= 2)) {
      return (
        <em key={index} className="italic text-[var(--text-primary)]">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length >= 4) {
      return (
        <del key={index} className="line-through text-slate-400 dark:text-zinc-500">
          {part.slice(2, -2)}
        </del>
      );
    }
    if (part.startsWith('==') && part.endsWith('==') && part.length >= 4) {
      return (
        <mark
          key={index}
          className="bg-amber-300/35 text-amber-900 dark:bg-amber-400/25 dark:text-amber-200 px-1 py-0.2 rounded font-medium"
        >
          {part.slice(2, -2)}
        </mark>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={index}
          className="font-mono text-xs bg-slate-200/80 dark:bg-white/10 px-1.5 py-0.5 rounded text-sky-600 dark:text-sky-300 border border-slate-300/40 dark:border-white/10"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}


/** Ledger-style formula: one term per row, operators in a gutter, the result under a rule. */
function FormulaBlock({ formula, isAnswer }: { formula: FormulaSplit; isAnswer: boolean }) {
  const eqIndex = formula.terms.findIndex((t) => t.op === '=');
  const lhs = formula.terms.slice(0, eqIndex);
  const rhs = formula.terms.slice(eqIndex);

  if (formula.inline) {
    return (
      <div data-testid="card-formula" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-2">
        {formula.terms.map((t, i) => (
          <span key={i} className="inline-flex items-center gap-2">
            {t.op && (
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] font-mono text-sm text-[var(--accent)]">
                {t.op}
              </span>
            )}
            <span className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]/60 px-3 py-1 font-semibold">
              {parseInlineFormatting(t.text, isAnswer)}
            </span>
          </span>
        ))}
      </div>
    );
  }

  const row = (t: { op: string | null; text: string }, i: number, result = false) => (
    <div key={i} className={cx('grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-3 py-1', result && 'font-semibold')}>
      <span
        className={cx(
          'inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-sm',
          t.op
            ? 'border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--accent)]'
            : 'text-transparent',
        )}
        aria-hidden={!t.op}
      >
        {t.op ?? '+'}
      </span>
      <span className="text-left leading-snug">{parseInlineFormatting(t.text, isAnswer)}</span>
    </div>
  );

  return (
    <div
      data-testid="card-formula"
      className="mx-auto w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 py-3 text-left"
    >
      {formula.label && (
        <div className="mb-1.5 text-[10px] font-mono uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
          {formula.label}
        </div>
      )}
      <div className="text-[0.92em]">{lhs.map((t, i) => row(t, i))}</div>
      <div className="my-1 border-t border-[var(--border-strong)]" />
      <div className="text-[0.92em]">{rhs.map((t, i) => row(t, i + 100, true))}</div>
    </div>
  );
}

/**
 * Intelligent Flashcard Text Renderer:
 * - Automatically adapts typography scale based on length & structure.
 * - Supports inline & multi-line lists (numbered & bulleted with nesting), headers, tables, code blocks, dividers, callouts, and definitions.
 * - Eliminates flexbox centering clipping traps on long/complex flashcards.
 */
export function FormattedCardText({
  text,
  isAnswer = false,
  className,
}: FormattedCardTextProps) {
  const trimmed = text.trim();

  const lines = useMemo(() => trimmed.split('\n'), [trimmed]);
  const isMultiLine = lines.length > 1;
  const charCount = trimmed.length;

  const hasStructuredFormatting = useMemo(() => {
    return hasStructuredCardFormatting(trimmed);
  }, [trimmed]);

  const blocks = useMemo(() => parseCardBlocks(trimmed, isAnswer), [trimmed, isAnswer]);

  const blockCount = useMemo(
    () => blocks.filter((b) => b.type !== 'spacer').length,
    [blocks],
  );

  // Determine size & alignment scale dynamically based on text length and structural complexity
  const typographyClass = useMemo(() => {
    if (!hasStructuredFormatting && blockCount <= 1) {
      if (charCount < 100) {
        return 'text-[clamp(1.45rem,2.5vw,1.95rem)] text-center font-normal tracking-tight leading-snug';
      }
      if (charCount <= 240) {
        return 'text-[clamp(1.25rem,2.1vw,1.6rem)] text-center font-normal leading-relaxed';
      }
      return 'text-[clamp(1.08rem,1.6vw,1.32rem)] text-center font-normal leading-relaxed';
    }

    // Cards with structured markdown or multi-item lists
    if (charCount < 160 && blockCount <= 4) {
      return 'text-[clamp(1.08rem,1.6vw,1.3rem)] leading-relaxed font-normal';
    }
    if (charCount < 380) {
      return 'text-[clamp(0.98rem,1.35vw,1.14rem)] leading-relaxed font-normal';
    }
    return 'text-sm sm:text-base leading-relaxed font-normal';
  }, [charCount, blockCount, hasStructuredFormatting]);

  // Check if text parses as accounting journal entry
  if (isFeatureEnabled('journalRenderer') && parseJournalEntry(trimmed)) {
    return <JournalTable text={trimmed} className={className} />;
  }

  // Formulas ("... Formula: A + B - C = D" or a bare "A = B + C") get a readable ledger layout
  const formula = !isMultiLine && !hasStructuredFormatting ? splitFormula(trimmed) : null;
  if (formula) {
    return (
      <div
        className={cx(
          'font-card break-words select-text w-fit max-w-3xl mx-auto px-2 sm:px-4 text-[var(--text-primary)] text-center flex flex-col items-center gap-3',
          formula.before || formula.after ? 'text-[clamp(1.08rem,1.7vw,1.4rem)] leading-relaxed' : 'text-[clamp(1.2rem,2.1vw,1.6rem)] leading-snug',
          className,
        )}
      >
        {formula.before && <p className="max-w-2xl">{parseInlineFormatting(formula.before, isAnswer)}</p>}
        <FormulaBlock formula={formula} isAnswer={isAnswer} />
        {formula.after && <p className="max-w-2xl text-[0.9em] text-[var(--text-secondary)]">{parseInlineFormatting(formula.after, isAnswer)}</p>}
      </div>
    );
  }

  // Fast path for simple one-line cards with no special markup
  if (!isMultiLine && !hasStructuredFormatting && blockCount <= 1 && !trimmed.includes('**') && !trimmed.includes('`') && !trimmed.includes('*') && !trimmed.includes('~~') && !trimmed.includes('==') && !trimmed.includes('{{c')) {
    return (
      <div
        className={cx(
          'font-card break-words [overflow-wrap:anywhere] select-text w-fit max-w-3xl mx-auto px-2 sm:px-4 text-[var(--text-primary)] text-center',
          typographyClass,
          className,
        )}
      >
        {trimmed}
      </div>
    );
  }

  return (
    <div
      className={cx(
        'font-card break-words [overflow-wrap:anywhere] select-text w-fit max-w-3xl mx-auto px-2 sm:px-4 text-[var(--text-primary)] space-y-2 flex flex-col items-center justify-center text-center',
        typographyClass,
        className,
      )}
    >
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'spacer':
            return <div key={idx} className="h-1.5 w-full" />;

          case 'hr':
            return <hr key={idx} className="my-3 w-full border-[var(--border-subtle)] border-t opacity-80" />;

          case 'header': {
            const hStyles = [
              'text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] mt-3 mb-1.5',
              'text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-2.5 mb-1',
              'text-base sm:text-lg font-bold uppercase tracking-wider text-[var(--accent-primary)] mt-2 mb-1',
              'text-sm sm:text-base font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400 mt-1.5 mb-0.5',
            ];
            return (
              <div key={idx} className={cx(hStyles[block.level - 1] || hStyles[0], 'w-full text-center')}>
                {parseInlineFormatting(block.text, isAnswer)}
              </div>
            );
          }

          case 'quote': {
            const alertIcons = {
              note: <Info className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />,
              tip: <Lightbulb className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />,
              important: <AlertCircle className="h-4 w-4 text-violet-500 shrink-0 mt-0.5" />,
              warning: <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />,
            };
            return (
              <blockquote
                key={idx}
                className={cx(
                  'my-2.5 border-l-2 pl-3 py-1.5 text-slate-600 dark:text-zinc-300 rounded-r-lg max-w-xl mx-auto w-full flex items-start gap-2 text-left',
                  block.alertType
                    ? 'bg-slate-100/70 dark:bg-white/[0.04] border-[var(--accent-primary)]'
                    : 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]/40 italic',
                )}
              >
                {block.alertType && alertIcons[block.alertType]}
                <div className="flex-1 leading-relaxed">{parseInlineFormatting(block.text, isAnswer)}</div>
              </blockquote>
            );
          }

          case 'code':
            return (
              <div
                key={idx}
                className="my-3 overflow-hidden rounded-xl border border-slate-200 dark:border-white/10 bg-slate-900 text-slate-100 font-mono text-xs sm:text-sm shadow-inner max-w-2xl mx-auto w-full text-left"
              >
                {block.lang && (
                  <div className="px-3 py-1 bg-slate-800/80 text-[10px] text-slate-400 font-bold uppercase tracking-wider border-b border-slate-700/50">
                    {block.lang}
                  </div>
                )}
                <pre className="p-3 overflow-x-auto leading-relaxed select-text whitespace-pre">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case 'table':
            return (
              <div
                key={idx}
                className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10 shadow-xs max-w-2xl mx-auto w-full text-left"
              >
                <table className="w-full text-left text-xs sm:text-sm font-sans divide-y divide-slate-200 dark:divide-white/10">
                  <thead className="bg-slate-100/90 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-200 font-semibold">
                    <tr>
                      {block.headers.map((h, i) => (
                        <th
                          key={i}
                          className="px-3 py-2 border-r last:border-r-0 border-slate-200 dark:border-white/10"
                        >
                          {parseInlineFormatting(h, isAnswer)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-150 dark:divide-white/5 bg-white/40 dark:bg-zinc-900/30">
                    {block.rows.map((row, ri) => (
                      <tr key={ri} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="px-3 py-2 border-r last:border-r-0 border-slate-200 dark:border-white/10"
                          >
                            {parseInlineFormatting(cell, isAnswer)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'numbered': {
            const indentClass = block.indent === 1 ? 'ml-4' : block.indent === 2 ? 'ml-8' : block.indent >= 3 ? 'ml-12' : '';
            return (
              <div
                key={idx}
                className={cx(
                  'flex items-start gap-3 text-left max-w-2xl mx-auto w-full py-1.5 my-1.5',
                  indentClass,
                )}
              >
                <span className="font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)] border border-[var(--border-subtle)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] shrink-0 mt-0.5 select-none min-w-[1.65rem] text-center">
                  {block.num}
                </span>
                <span className="flex-1 leading-relaxed text-[var(--text-primary)]">
                  {parseInlineFormatting(block.text, isAnswer)}
                </span>
              </div>
            );
          }

          case 'bullet': {
            const indentClass = block.indent === 1 ? 'ml-4' : block.indent === 2 ? 'ml-8' : block.indent >= 3 ? 'ml-12' : '';
            return (
              <div
                key={idx}
                className={cx(
                  'flex items-start gap-3 text-left max-w-2xl mx-auto w-full py-0.5',
                  indentClass,
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-glow)] shrink-0 mt-2.5 ml-1.5 select-none" />
                <span className="flex-1 leading-relaxed text-[var(--text-primary)]">
                  {parseInlineFormatting(block.text, isAnswer)}
                </span>
              </div>
            );
          }

          case 'key-value':
            return (
              <div key={idx} className="my-1.5 leading-relaxed text-center w-full max-w-2xl mx-auto">
                <strong className="font-bold text-[var(--text-primary)]">
                  {block.key}:
                </strong>{' '}
                <span>{parseInlineFormatting(block.val, isAnswer)}</span>
              </div>
            );

          case 'p':
          default:
            if (isFeatureEnabled('journalRenderer') && parseJournalEntry(block.text)) {
              return <JournalTable key={idx} text={block.text} className="my-2" />;
            }
            return (
              <p key={idx} className="leading-relaxed w-full max-w-2xl mx-auto text-center">
                {parseInlineFormatting(block.text, isAnswer)}
              </p>
            );
        }
      })}
    </div>
  );
}
