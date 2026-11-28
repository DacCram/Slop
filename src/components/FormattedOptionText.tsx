import { splitInlineNumberedList } from '../lib/cardContentFormatter';
import { parseInlineFormatting } from './FormattedCardText';
import { cx } from '../lib/util';

interface FormattedOptionTextProps {
  text: string;
  className?: string;
}

const NUMBER_MARKER_CLASS =
  'font-mono text-[11px] sm:text-xs font-semibold tabular-nums text-[var(--text-muted)] shrink-0 min-w-[1.25rem] text-right select-none leading-[inherit]';

function NumberedOptionRow({ num, content }: { num: string; content: string }) {
  return (
    <div className="flex items-start gap-1.5 leading-[inherit]">
      <span className={NUMBER_MARKER_CLASS}>{num}.</span>
      <span className="flex-1 min-w-0 break-words text-[var(--text-primary)]">
        {parseInlineFormatting(content)}
      </span>
    </div>
  );
}

/**
 * Formats multiple-choice options with clean visual separation when the option
 * contains sequential numbered points (e.g. "1. Point one; 2. Point two")
 * or newline-separated points, preventing crammed/run-on text.
 */
export function FormattedOptionText({ text, className }: FormattedOptionTextProps) {
  const trimmed = text.trim();

  // 1. Check for inline sequential numbered items (e.g. "1. The agent ... 2. The agent ...")
  const inlineSplit = splitInlineNumberedList(trimmed);
  if (inlineSplit && inlineSplit.items.length >= 2) {
    return (
      <div className={cx('space-y-1.5 w-full text-left', className)}>
        {inlineSplit.prefix && (
          <div className="font-medium text-[var(--text-secondary)] mb-1 min-w-0 break-words">
            {parseInlineFormatting(inlineSplit.prefix)}
          </div>
        )}
        {inlineSplit.items.map((item, idx) => (
          <NumberedOptionRow key={idx} num={item.num} content={item.text} />
        ))}
      </div>
    );
  }

  // 2. Check for multiline options with numbered or distinct lines
  if (trimmed.includes('\n')) {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1) {
      return (
        <div className={cx('space-y-1.5 w-full text-left', className)}>
          {lines.map((line, idx) => {
            const numMatch =
              line.match(/^(\d+|[a-zA-Z])[.)]\s+(.+)$/) ||
              line.match(/^\((\d+)\)\s+(.+)$/);
            if (numMatch) {
              return <NumberedOptionRow key={idx} num={numMatch[1]} content={numMatch[2]} />;
            }
            return (
              <div key={idx} className="min-w-0 break-words leading-[inherit] text-[var(--text-primary)]">
                {parseInlineFormatting(line)}
              </div>
            );
          })}
        </div>
      );
    }
  }

  // Fallback for simple flat option
  return (
    <span className={cx('break-words', className)}>
      {parseInlineFormatting(trimmed)}
    </span>
  );
}
