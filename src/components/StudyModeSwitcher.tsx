import { useCallback, type RefObject } from 'react';
import {
  Brain,
  Sparkles,
  BookOpen,
  ClipboardCheck,
  Grid,
  Rocket,
  Flame,
  LayoutGrid,
  Keyboard,
  Target,
  Table2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';
import { useScrollAffordance } from '../lib/useScrollAffordance';
import { AnimatedMenuIcon, type MenuIconType } from './AnimatedMenuIcon';

export type StudySwitcherMode =
  | 'review'
  | 'learn'
  | 'flashcards'
  | 'test'
  | 'blocks'
  | 'roadster'
  | 'falling'
  | 'match'
  | 'typerush'
  | 'bouncematch'
  | 'edit';

export interface StudyModeSwitcherProps {
  currentMode: StudySwitcherMode | 'browse';
  onSelectMode: (mode: StudySwitcherMode) => void;
  compact?: boolean;
  includeAllGames?: boolean;
}

interface ModeTab {
  key: StudySwitcherMode;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  iconType: MenuIconType;
  tooltip: string;
}

const CORE_MODE_TABS: ModeTab[] = [
  {
    key: 'review',
    label: 'Review',
    icon: Brain,
    iconType: 'brain',
    tooltip: 'Spaced Repetition SRS Review',
  },
  {
    key: 'learn',
    label: 'Learn Mode',
    shortLabel: 'Learn',
    icon: Sparkles,
    iconType: 'learn',
    tooltip: 'Quizlet-style Adaptive Mastery Learn Mode',
  },
  {
    key: 'flashcards',
    label: 'Casual Flashcards',
    shortLabel: 'Flashcards',
    icon: BookOpen,
    iconType: 'cards',
    tooltip: 'Casual Wheel Flashcards',
  },
  {
    key: 'test',
    label: 'Practice Test',
    shortLabel: 'Test',
    icon: ClipboardCheck,
    iconType: 'test',
    tooltip: 'Practice Exam & Diagnostic Test',
  },
  {
    key: 'blocks',
    label: 'Blocks',
    shortLabel: 'Blocks',
    icon: Grid,
    iconType: 'gamepad',
    tooltip: 'Blocks Puzzle & Active Recall Game',
  },
  {
    key: 'roadster',
    label: 'Roadster',
    shortLabel: 'Roadster',
    icon: Rocket,
    iconType: 'rocket',
    tooltip: 'Hovering Tesla Roadster Arcade Game',
  },
  {
    key: 'falling',
    label: 'Falling Terms',
    shortLabel: 'Falling',
    icon: Flame,
    iconType: 'falling',
    tooltip: 'Falling Terms Arcade Game',
  },
  {
    key: 'match',
    label: 'Match',
    shortLabel: 'Match',
    icon: LayoutGrid,
    iconType: 'match',
    tooltip: 'Speed Match Game',
  },
  {
    key: 'typerush',
    label: 'Type Rush',
    shortLabel: 'Type Rush',
    icon: Keyboard,
    iconType: 'keyboard',
    tooltip: 'Type Rush Speed Recall Game',
  },
  {
    key: 'bouncematch',
    label: 'Bounce Match',
    shortLabel: 'Bounce Match',
    icon: Target,
    iconType: 'target',
    tooltip: 'Bounce Match Term & Definition Game',
  },
  {
    key: 'edit',
    label: 'Cards',
    shortLabel: 'Cards',
    icon: Table2,
    iconType: 'edit',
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

  const tabs: ModeTab[] = CORE_MODE_TABS;
  const currentTab = tabs.find((t) => t.key === activeKey) || tabs[0];
  const {
    containerRef: navRef,
    activeItemRef: selectedTabRef,
    canScrollLeft,
    canScrollRight,
  } = useScrollAffordance<HTMLElement>(activeKey);

  const setActiveButtonRef = useCallback(
    (isActive: boolean) => (el: HTMLButtonElement | null) => {
      if (isActive) {
        (selectedTabRef as { current: HTMLElement | null }).current = el;
      }
    },
    [selectedTabRef],
  );

  return (
    <div className="inline-flex items-center max-w-full">
      {/* Mobile-only compact labelled selector (< sm / 640px) */}
      <div className="menu-item-interactive relative inline-flex items-center sm:hidden" data-active="true">
        <div
          className="flex h-9 items-center gap-1.5 pl-2.5 pr-2 rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] shadow-xs select-none"
          aria-hidden="true"
        >
          <AnimatedMenuIcon
            icon={currentTab.icon}
            type={currentTab.iconType}
            className="h-3.5 w-3.5 text-[var(--accent)] shrink-0"
          />
          <span className="text-xs font-semibold text-[var(--text-primary)] truncate max-w-[96px]">
            {currentTab.shortLabel || currentTab.label}
          </span>
          <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0 ml-0.5" />
        </div>
        <label htmlFor="study-mode-mobile-select" className="sr-only">
          Select study mode
        </label>
        <select
          id="study-mode-mobile-select"
          data-testid="study-mode-mobile-select"
          value={activeKey}
          onChange={(e) => {
            haptic('selection');
            onSelectMode(e.target.value as StudySwitcherMode);
          }}
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 w-full min-h-[44px] opacity-0 cursor-pointer text-base"
          aria-label="Select study mode"
        >
          {tabs.map((tab) => (
            <option key={tab.key} value={tab.key}>
              {tab.label}
            </option>
          ))}
        </select>
      </div>

      {/* Responsive tablist (visible on sm+, meets 44px min touch target, text labels) */}
      <div className="relative hidden sm:inline-flex items-center max-w-full overflow-hidden rounded-full">
        {canScrollLeft && (
          <div
            data-testid="tab-overflow-left"
            className="pointer-events-none absolute left-0 top-0 bottom-0 w-7 bg-gradient-to-r from-[var(--surface-elevated)] via-[var(--surface-elevated)]/80 to-transparent rounded-l-full z-10 flex items-center justify-start pl-1"
            aria-hidden="true"
          >
            <ChevronLeft className="h-3 w-3 text-[var(--text-muted)]" />
          </div>
        )}
        {canScrollRight && (
          <div
            data-testid="tab-overflow-right"
            className="pointer-events-none absolute right-0 top-0 bottom-0 w-7 bg-gradient-to-l from-[var(--surface-elevated)] via-[var(--surface-elevated)]/80 to-transparent rounded-r-full z-10 flex items-center justify-end pr-1"
            aria-hidden="true"
          >
            <ChevronRight className="h-3 w-3 text-[var(--text-muted)]" />
          </div>
        )}
        <nav
          ref={navRef as RefObject<HTMLElement>}
          role="tablist"
          aria-label="Study modes"
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
          }}
          className={cx(
            'inline-flex items-center rounded-full bg-[var(--surface-elevated)]/90 border border-[var(--border-subtle)] overflow-x-auto no-scrollbar max-w-full backdrop-blur-md shadow-xs touch-pan-x scroll-smooth',
            compact ? 'gap-1 p-0.5' : 'gap-1.5 p-1.5'
          )}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeKey === tab.key;

            return (
              <button
                key={tab.key}
                ref={setActiveButtonRef(isActive)}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-active={isActive ? 'true' : undefined}
                title={tab.tooltip || tab.label}
                aria-label={tab.label}
                onClick={() => {
                  haptic('selection');
                  onSelectMode(tab.key);
                }}
                className={cx(
                  'menu-item-interactive group relative flex items-center justify-center rounded-full text-xs transition-all duration-150 cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] shrink-0',
                  compact
                    ? 'h-8 w-8'
                    : 'min-h-[44px] min-w-[44px]',
                  isActive
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm font-bold scale-[1.02]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]'
                )}
                style={
                  isActive
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' }
                    : undefined
                }
              >
                <AnimatedMenuIcon icon={Icon} type={tab.iconType} className={cx('shrink-0', compact ? 'h-4 w-4' : 'h-4 w-4')} />
                <span className="sr-only">
                  {tab.shortLabel || tab.label}
                  {tab.key === 'edit' && ' Edit'}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
