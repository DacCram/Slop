import { Calendar, AlertCircle, Sparkles, CheckCircle2, Info, TrendingUp } from 'lucide-react';
import type { Folder, SRSCard } from '../types';
import { calculateExamPlan } from '../lib/features/exam';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { srsToday } from '../lib/date';
import { cx } from '../lib/util';

interface ExamReadinessBadgeProps {
  folder: Folder;
  cards: SRSCard[];
  today?: string;
  className?: string;
  compact?: boolean;
}

function formatDisplayDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  } catch {
    return dateStr;
  }
}

export function ExamReadinessBadge({
  folder,
  cards,
  today,
  className,
  compact = false,
}: ExamReadinessBadgeProps) {
  const isEnabled = isFeatureEnabled('examMode');
  const examDate = folder.settings?.examDate;

  if (!isEnabled || !examDate) {
    return null;
  }

  const currentToday = today || srsToday();
  const currentCap = folder.settings?.newPerDay ?? 20;

  const totalCards = cards.length;
  const cardsNotIntroduced = cards.filter((c) => c.state === 'new').length;

  const plan = calculateExamPlan({
    today: currentToday,
    examDate,
    totalCards,
    cardsNotIntroduced,
    currentNewPerDayCap: currentCap,
    cardProgress: cards,
  });

  const formattedExam = formatDisplayDate(examDate);
  const formattedFinish = formatDisplayDate(plan.projectedFinishDate);
  const readiness = Math.round(plan.readinessPercentage);

  const readinessTooltip =
    'Readiness Definition: Percentage of total cards mastered with reps ≥ 2 and interval ≥ 7 days.';

  if (compact) {
    return (
      <div
        className={cx(
          'inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)]',
          'bg-[var(--surface-subtle)]/70 backdrop-blur-md text-xs font-medium',
          className
        )}
      >
        <Calendar className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
        <span className="text-[var(--text-secondary)]">Exam:</span>
        <span className="font-semibold text-[var(--text-primary)]">{formattedExam}</span>
        <span className="text-[var(--border-subtle)]">·</span>
        <span
          data-testid="readiness-tooltip"
          title={readinessTooltip}
          className="font-bold text-[var(--state-review)] cursor-help"
        >
          {readiness}% Ready
        </span>
      </div>
    );
  }

  return (
    <div
      className={cx(
        'relative rounded-2xl border border-[var(--border-subtle)]',
        'bg-[var(--surface-card)]/90 backdrop-blur-md p-3.5 sm:p-4 shadow-sm space-y-2.5 text-left',
        className
      )}
    >
      {/* Specular highlight (Apple liquid glass) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />

      {/* Header bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Exam Target: {formattedExam}
          </span>
          <span className="text-xs font-mono text-[var(--text-secondary)]">
            ({plan.daysUntilExam >= 0 ? `${plan.daysUntilExam}d left` : 'Past'})
          </span>
        </div>

        {/* Readiness Pill with Tooltip */}
        <div
          data-testid="readiness-tooltip"
          title={readinessTooltip}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--state-review-subtle)] border border-[var(--state-review)]/30 text-[var(--state-review)] text-xs font-bold cursor-help transition hover:opacity-90"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{readiness}% Ready</span>
          <Info className="h-3 w-3 opacity-70" />
        </div>
      </div>

      {/* Pacing plan and finish projection */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="flex items-center gap-2 p-2 rounded-xl bg-[var(--surface-subtle)]/60 text-[var(--text-secondary)]">
          <TrendingUp className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
          <span>
            Pacing:{' '}
            <strong className="text-[var(--text-primary)] font-mono font-bold">
              {plan.requiredNewPerDay > 0
                ? `${plan.requiredNewPerDay} new/day until ${formattedExam}`
                : 'All introduced'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2 p-2 rounded-xl bg-[var(--surface-subtle)]/60 text-[var(--text-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>
            Projected finish:{' '}
            <strong className="text-[var(--text-primary)] font-mono font-bold">
              {formattedFinish || 'N/A'}
            </strong>
          </span>
        </div>
      </div>

      {/* Contextual warnings */}
      {plan.warnings.length > 0 && (
        <div className="space-y-1 pt-1">
          {plan.warnings.map((w, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-medium"
            >
              <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
