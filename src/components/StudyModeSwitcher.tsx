import {
  Brain,
  GraduationCap,
  BookOpen,
  ClipboardCheck,
  Grid2X2,
  Zap,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import { cx } from '../lib/util';

export type StudySwitcherMode =
  | 'review'
  | 'learn'
  | 'flashcards'
  | 'test'
  | 'blocks'
  | 'match'
  | 'edit';

export interface StudyModeSwitcherProps {
  currentMode: StudySwitcherMode | 'browse';
  onSelectMode: (mode: StudySwitcherMode) => void;
  compact?: boolean;
}

interface ModeTab {
  key: StudySwitcherMode;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  tooltip: string;
}

const MODE_TABS: ModeTab[] = [
  {
    key: 'review',
    label: 'Review',
    icon: Brain,
    tooltip: 'Spaced Repetition SRS Review',
  },
  {
    key: 'learn',
    label: 'Learn',
    icon: GraduationCap,
    tooltip: 'Quizlet-style Adaptive Mastery Learn Mode',
  },
  {
    key: 'flashcards',
    label: 'Flashcards',
    icon: BookOpen,
    tooltip: 'Casual Wheel Flashcards',
  },
  {
    key: 'test',
    label: 'Test',
    icon: ClipboardCheck,
    tooltip: 'Practice Exam & Diagnostic Test',
  },
  {
    key: 'blocks',
    label: 'Blocks',
    icon: Grid2X2,
    tooltip: 'Blocks Puzzle & Active Recall Game',
  },
  {
    key: 'match',
    label: 'Match',
    icon: Zap,
    tooltip: 'Speed Match Game',
  },
  {
    key: 'edit',
    label: 'Cards / Edit',
    shortLabel: 'Edit',
    icon: Table2,
    tooltip: 'Card Table & Editor',
  },
];

export function StudyModeSwitcher({
  currentMode,
  onSelectMode,
  compact = false,
}: StudyModeSwitcherProps) {
  const activeKey: StudySwitcherMode =
    currentMode === 'browse' ? 'edit' : currentMode;

  return (
    <nav
      role="tablist"
      aria-label="Study modes"
      className={cx(
        'inline-flex items-center gap-1 p-1 rounded-full bg-[var(--bg-inset)] border border-[var(--border-subtle)] overflow-x-auto no-scrollbar max-w-full backdrop-blur-md shadow-xs',
        compact ? 'gap-0.5 p-0.5' : 'gap-1 p-1'
      )}
    >
      {MODE_TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeKey === tab.key;

        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            title={tab.tooltip}
            onClick={() => onSelectMode(tab.key)}
            className={cx(
              'relative flex items-center gap-1.5 rounded-full text-xs transition-all duration-150 whitespace-nowrap cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]',
              compact
                ? 'px-2 py-0.5 text-[11px]'
                : 'px-2.5 py-1 sm:px-3 sm:py-1 text-xs',
              isActive
                ? 'bg-white text-[#0a0c10] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.08]'
            )}
          >
            <Icon className={cx('shrink-0', compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} />
            <span className={compact ? 'hidden xs:inline' : 'inline'}>
              {compact && tab.shortLabel ? tab.shortLabel : tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
