export interface CourseColor {
  key: string;
  label: string;
  accent: string;
  bg: string;
  text: string;
  border: string;
  bgSubtle: string;
}

/**
 * Dedicated Course Accent Palette that strictly avoids Spaced Repetition state colours:
 * - State New: Slate Sapphire Blue
 * - State Learning: Russet Amber
 * - State Review: Forest Sage Green
 */
export const COURSE_COLORS: CourseColor[] = [
  {
    key: 'terracotta',
    label: 'Terracotta',
    accent: '#9c3f23',
    bg: 'bg-[#9c3f23]',
    text: 'text-[#9c3f23] dark:text-[#e8876c]',
    border: 'border-[#9c3f23]/30',
    bgSubtle: 'bg-[#9c3f23]/10 dark:bg-[#e8876c]/15',
  },
  {
    key: 'plum',
    label: 'Mulberry Plum',
    accent: '#7e22ce',
    bg: 'bg-purple-600',
    text: 'text-purple-600 dark:text-purple-300',
    border: 'border-purple-500/30',
    bgSubtle: 'bg-purple-500/10 dark:bg-purple-500/15',
  },
  {
    key: 'rose',
    label: 'Crimson Rose',
    accent: '#be123c',
    bg: 'bg-rose-600',
    text: 'text-rose-600 dark:text-rose-300',
    border: 'border-rose-500/30',
    bgSubtle: 'bg-rose-500/10 dark:bg-rose-500/15',
  },
  {
    key: 'violet',
    label: 'Lavender Violet',
    accent: '#6d28d9',
    bg: 'bg-violet-600',
    text: 'text-violet-600 dark:text-violet-300',
    border: 'border-violet-500/30',
    bgSubtle: 'bg-violet-500/10 dark:bg-violet-500/15',
  },
  {
    key: 'walnut',
    label: 'Warm Walnut',
    accent: '#78350f',
    bg: 'bg-amber-900',
    text: 'text-amber-900 dark:text-amber-200',
    border: 'border-amber-900/30 dark:border-amber-700/30',
    bgSubtle: 'bg-amber-900/10 dark:bg-amber-900/20',
  },
  {
    key: 'teal',
    label: 'Deep Teal',
    accent: '#0f766e',
    bg: 'bg-teal-600',
    text: 'text-teal-600 dark:text-teal-300',
    border: 'border-teal-500/30',
    bgSubtle: 'bg-teal-500/10 dark:bg-teal-500/15',
  },
  {
    key: 'graphite',
    label: 'Slate Graphite',
    accent: '#334155',
    bg: 'bg-slate-600',
    text: 'text-slate-600 dark:text-slate-300',
    border: 'border-slate-500/30',
    bgSubtle: 'bg-slate-500/10 dark:bg-slate-500/15',
  },
];

export function getCourseColor(key?: string): CourseColor {
  // Map legacy folder color keys safely into distinct non-state palette
  if (key === 'emerald') return COURSE_COLORS[5]; // deep teal
  if (key === 'amber') return COURSE_COLORS[4];   // warm walnut
  if (key === 'blue' || key === 'cyan' || key === 'indigo') return COURSE_COLORS[1]; // mulberry plum
  return COURSE_COLORS.find((c) => c.key === key) || COURSE_COLORS[0];
}
