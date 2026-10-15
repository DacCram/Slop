import React, { useMemo } from 'react';
import { Info, AlertCircle, Lightbulb, AlertTriangle } from 'lucide-react';
import { cx } from '../lib/util';
import { JournalTable } from './JournalTable';
import { parseJournalEntry } from '../lib/features/journal';
import { isFeatureEnabled } from '../lib/features/featureSettings';

interface FormattedCardTextProps {
  text: string;
  isAnswer?: boolean;
  className?: string;
}

type CardBlock =
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'quote'; text: string; alertType?: 'note' | 'tip' | 'important' | 'warning' }
  | { type: 'header'; level: number; text: string }
  | { type: 'hr' }
  | { type: 'numbered'; num: string; text: string; indent: number }
  | { type: 'bullet'; text: string; indent: number }
  | { type: 'key-value'; key: string; val: string }
  | { type: 'p'; text: string }
  | { type: 'spacer' };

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
 * Parses inline formatting like **bold**, *italic*, `code`, ~~strikethrough~~, ==highlight== into React nodes.
 */
export function parseInlineFormatting(str: string): React.ReactNode[] {
  if (!str) return [];
  const regex = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`|~~[^~]+~~|==[^=]+==)/g;
  const parts = str.split(regex);

  return parts.map((part, index) => {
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

/**
 * Parses multi-line card text into structured semantic blocks (tables, code, lists, headers, etc.).
 */
function parseCardBlocks(text: string, isAnswer: boolean): CardBlock[] {
  const rawLines = text.trim().split('\n');
  const blocks: CardBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      // Avoid stacking duplicate empty spacer blocks
      if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'spacer') {
        blocks.push({ type: 'spacer' });
      }
      i++;
      continue;
    }

    // 1. Fenced code block (```lang ... ```)
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith('```')) {
        i++; // skip closing ```
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // 2. Markdown Table (with or without outer pipes)
    if (trimmed.includes('|') && !trimmed.startsWith('```')) {
      const tableDelimiterRegex = new RegExp('^\\s*\\|?[-:\\s|]+\\|?\\s*$');
      if (i + 1 < rawLines.length && tableDelimiterRegex.test(rawLines[i + 1])) {
        const parseRow = (line: string) => {
          let s = line.trim();
          if (s.startsWith('|')) s = s.slice(1);
          if (s.endsWith('|')) s = s.slice(0, -1);
          return s.split('|').map((c) => c.trim());
        };

        const headers = parseRow(trimmed);
        i += 2; // skip header and divider row
        const rows: string[][] = [];
        while (i < rawLines.length && rawLines[i].trim().includes('|')) {
          rows.push(parseRow(rawLines[i]));
          i++;
        }
        blocks.push({ type: 'table', headers, rows });
        continue;
      }
    }

    // 3. Horizontal Rule (--- or === or ___)
    if (/^[-=_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // 4. Blockquote (> Note... or > [!NOTE]...)
    if (trimmed.startsWith('>')) {
      let quoteText = trimmed.replace(/^>\s*/, '');
      let alertType: 'note' | 'tip' | 'important' | 'warning' | undefined;
      if (quoteText.startsWith('[!NOTE]')) {
        alertType = 'note';
        quoteText = quoteText.replace(/^\[!NOTE\]\s*/, '');
      } else if (quoteText.startsWith('[!TIP]')) {
        alertType = 'tip';
        quoteText = quoteText.replace(/^\[!TIP\]\s*/, '');
      } else if (quoteText.startsWith('[!IMPORTANT]')) {
        alertType = 'important';
        quoteText = quoteText.replace(/^\[!IMPORTANT\]\s*/, '');
      } else if (quoteText.startsWith('[!WARNING]')) {
        alertType = 'warning';
        quoteText = quoteText.replace(/^\[!WARNING\]\s*/, '');
      }
      blocks.push({ type: 'quote', text: quoteText, alertType });
      i++;
      continue;
    }

    // 5. Header (#, ##, ###, ####)
    const headerMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headerMatch) {
      blocks.push({
        type: 'header',
        level: headerMatch[1].length,
        text: headerMatch[2],
      });
      i++;
      continue;
    }

    // Detect indentation level (2 spaces or 1 tab = level 1, 4 spaces = level 2)
    const indentMatch = rawLine.match(/^(\s*)/);
    const indentSpaces = indentMatch ? indentMatch[1].replace(/\t/g, '  ').length : 0;
    const indentLevel = Math.min(3, Math.floor(indentSpaces / 2));

    // 6. Numbered list item (e.g. 1. Item, 1) Item, (1) Item, a) Item, i. Item)
    const numMatch =
      trimmed.match(/^(\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)]\s+(.+)$/) ||
      trimmed.match(/^\((\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)\)\s+(.+)$/);
    if (numMatch) {
      blocks.push({
        type: 'numbered',
        num: numMatch[1],
        text: numMatch[2],
        indent: indentLevel,
      });
      i++;
      continue;
    }

    // 7. Bullet list item (e.g. - Item, * Item, • Item, + Item, ▪ Item, ▫ Item, ‣ Item, – Item)
    const bulletMatch = trimmed.match(/^([-*•+▪▫‣–\u2014])\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'bullet',
        text: bulletMatch[2],
        indent: indentLevel,
      });
      i++;
      continue;
    }

    // 8. Key-Value Definition (e.g. "**Definition:** ...", "**Why it matters**: ...", or "Definition: ...")
    const kvMatch = trimmed.match(/^(\*\*[^*]+(?::\*\*|\*\*:)|\*\*[^*]+\*\*|[A-Za-z0-9\s\u2014–_-]{2,32}:)\s*(.*)$/);
    if (kvMatch) {
      const rawKey = kvMatch[1].replace(/^\*\*|\*\*$/g, '').replace(/:$/, '').trim();
      const rawVal = kvMatch[2].trim();
      if (rawKey && (rawVal || isAnswer || trimmed.length > 40)) {
        blocks.push({
          type: 'key-value',
          key: rawKey,
          val: rawVal,
        });
        i++;
        continue;
      }
    }

    // 9. Standard paragraph
    blocks.push({
      type: 'p',
      text: trimmed,
    });
    i++;
  }

  return blocks;
}

/**
 * Intelligent Flashcard Text Renderer:
 * - Automatically adapts typography scale based on length & structure.
 * - Supports multi-line lists (numbered & bulleted with nesting), headers, tables, code blocks, dividers, callouts, and definitions.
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

  // Detect whether content contains structured markdown elements
  const hasStructuredFormatting = useMemo(() => {
    return (
      lines.some((l) => /^\s*(\d+[.)]|\([a-zA-Z0-9]+\)|[-*•+▪▫‣–\u2014]|#{1,4}|>|\|)\s+/.test(l)) ||
      trimmed.includes('```') ||
      trimmed.includes('---') ||
      trimmed.includes('===')
    );
  }, [lines, trimmed]);

  // Determine size & alignment scale dynamically based on text length and structural complexity
  const typographyClass = useMemo(() => {
    if (!hasStructuredFormatting) {
      if (charCount < 100) {
        // Short question or definition (< 100 chars)
        return 'text-[clamp(1.45rem,2.5vw,1.95rem)] text-center font-normal tracking-tight leading-snug';
      }
      if (charCount <= 240) {
        // Standard definition or 1-2 sentence explanation (100 - 240 chars)
        return 'text-[clamp(1.25rem,2.1vw,1.6rem)] text-center font-normal leading-relaxed';
      }
      // Long card prose (> 240 chars)
      return 'text-[clamp(1.08rem,1.6vw,1.32rem)] text-center font-normal leading-relaxed';
    }

    // Cards with structured markdown (lists, tables, code blocks, callouts)
    if (charCount < 160 && lines.length <= 4) {
      return 'text-[clamp(1.12rem,1.7vw,1.35rem)] leading-relaxed font-normal';
    }
    if (charCount < 360) {
      return 'text-[clamp(1.02rem,1.4vw,1.18rem)] leading-relaxed font-normal';
    }
    return 'text-sm sm:text-base leading-relaxed font-normal';
  }, [charCount, lines.length, hasStructuredFormatting]);

  const blocks = useMemo(() => parseCardBlocks(trimmed, isAnswer), [trimmed, isAnswer]);

  // Check if text parses as accounting journal entry
  if (isFeatureEnabled('journalRenderer') && parseJournalEntry(trimmed)) {
    return <JournalTable text={trimmed} className={className} />;
  }

  // Fast path for simple one-line cards with no special markup
  if (!isMultiLine && !hasStructuredFormatting && !trimmed.includes('**') && !trimmed.includes('`') && !trimmed.includes('*') && !trimmed.includes('~~') && !trimmed.includes('==')) {
    return (
      <div
        className={cx(
          'font-card break-words [overflow-wrap:anywhere] select-text w-full max-w-3xl px-2 sm:px-4 text-[var(--text-primary)] text-center',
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
        'font-card break-words [overflow-wrap:anywhere] select-text w-full max-w-3xl px-2 sm:px-4 text-[var(--text-primary)] space-y-3 flex flex-col items-center justify-center text-center',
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
                {parseInlineFormatting(block.text)}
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
                <div className="flex-1 leading-relaxed">{parseInlineFormatting(block.text)}</div>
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
                          {parseInlineFormatting(h)}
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
                            {parseInlineFormatting(cell)}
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
              <div key={idx} className={cx('flex items-start gap-2.5 my-1 text-left max-w-xl mx-auto w-full', indentClass)}>
                <span className="font-mono text-xs sm:text-sm font-bold px-1.5 py-0.5 rounded-md bg-[var(--accent-subtle)] text-[var(--accent-primary)] border border-[var(--border-subtle)] shrink-0 mt-0.5 select-none min-w-[1.5rem] text-center">
                  {block.num}
                </span>
                <span className="flex-1 leading-relaxed">
                  {parseInlineFormatting(block.text)}
                </span>
              </div>
            );
          }

          case 'bullet': {
            const indentClass = block.indent === 1 ? 'ml-4' : block.indent === 2 ? 'ml-8' : block.indent >= 3 ? 'ml-12' : '';
            return (
              <div key={idx} className={cx('flex items-start gap-2.5 my-1 text-left max-w-xl mx-auto w-full', indentClass)}>
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] shrink-0 mt-2.5 ml-1 select-none" />
                <span className="flex-1 leading-relaxed">
                  {parseInlineFormatting(block.text)}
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
                <span>{parseInlineFormatting(block.val)}</span>
              </div>
            );

          case 'p':
          default:
            if (isFeatureEnabled('journalRenderer') && parseJournalEntry(block.text)) {
              return <JournalTable key={idx} text={block.text} className="my-2" />;
            }
            return (
              <p key={idx} className="leading-relaxed w-full max-w-2xl mx-auto text-center">
                {parseInlineFormatting(block.text)}
              </p>
            );
        }
      })}
    </div>
  );
}
