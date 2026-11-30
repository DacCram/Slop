import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ClipboardCheck,
  DatabaseBackup,
  Download,
  Flame,
  Grid,
  Keyboard,
  LayoutGrid,
  Moon,
  MoreHorizontal,
  Rocket,
  Sparkles,
  Sun,
  Table2,
  Target,
  Upload,
} from 'lucide-react';
import type { Deck, StudyMode } from '../types';
import type { Theme } from '../hooks/useTheme';
import { cx } from '../lib/util';
import { BrandLogo } from './BrandLogo';

export const MODES: { key: StudyMode; label: string; icon: typeof Brain }[] = [
  { key: 'review', label: 'Review', icon: Brain },
  { key: 'learn', label: 'Learn Mode', icon: Sparkles },
  { key: 'flashcards', label: 'Casual Flashcards', icon: BookOpen },
  { key: 'test', label: 'Practice Test', icon: ClipboardCheck },
  { key: 'blocks', label: 'Blocks', icon: Grid },
  { key: 'roadster', label: 'Roadster', icon: Rocket },
  { key: 'falling', label: 'Falling Terms', icon: Flame },
  { key: 'match', label: 'Match', icon: LayoutGrid },
  { key: 'typerush', label: 'Type Rush', icon: Keyboard },
  { key: 'bouncematch', label: 'Bounce Match', icon: Target },
  { key: 'browse', label: 'Cards', icon: Table2 },
];

interface TopNavProps {
  decks: Deck[];
  activeDeck?: Deck;
  mode: StudyMode;
  theme: Theme;
  onHome: () => void;
  onMode: (m: StudyMode) => void;
  onSelectDeck: (id: string) => void;
  onImport: () => void;
  onToggleTheme: () => void;
  onExportBackup: () => void;
  onRestoreBackup: (file: File) => void;
  onShortcuts: () => void;
}

export function TopNav(p: TopNavProps) {
  const [deckMenu, setDeckMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const restoreInput = useRef<HTMLInputElement>(null);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/70">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        {/* Logo */}
        <button onClick={p.onHome} className="flex shrink-0 items-center gap-2.5" aria-label="Library">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.12] border border-white/20 shadow-xs">
            <BrandLogo size={22} />
          </div>
          <span className="hidden text-[15px] font-semibold tracking-[-0.02em] sm:inline">SlopCards</span>
        </button>

        {/* Deck switcher */}
        {p.activeDeck && (
          <div className="relative min-w-0">
            <button
              onClick={() => setDeckMenu((o) => !o)}
              className="flex min-w-0 max-w-[11rem] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 sm:max-w-[16rem]"
              aria-expanded={deckMenu}
            >
              <span className="truncate">{p.activeDeck.name}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
            <Dropdown open={deckMenu} onClose={() => setDeckMenu(false)} align="left">
              <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Switch deck</p>
              <div className="scrollbar-thin max-h-72 overflow-y-auto">
                {p.decks.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => {
                      p.onSelectDeck(d.id);
                      setDeckMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <span className="flex-1 truncate font-medium">{d.name}</span>
                    <span className="text-xs text-slate-400">{d.cards.length}</span>
                    {d.id === p.activeDeck?.id && <Check className="h-4 w-4 text-[var(--accent-primary)]" />}
                  </button>
                ))}
              </div>
            </Dropdown>
          </div>
        )}

        {/* Mode tabs (desktop) */}
        {p.activeDeck && (
          <nav className="mx-auto hidden items-center rounded-full bg-[var(--surface-elevated)]/90 border border-[var(--border-subtle)] p-1 backdrop-blur-md shadow-xs md:flex" aria-label="Study modes">
            <ModeTabs mode={p.mode} onMode={p.onMode} />
          </nav>
        )}

        <div className="ml-auto flex items-center gap-1">
          <button className="btn-primary !px-3 !py-2" onClick={p.onImport} title="Import deck (I)">
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Import</span>
          </button>
          <button className="icon-btn" onClick={p.onToggleTheme} aria-label="Toggle dark mode" title="Toggle theme">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={p.theme}
                initial={{ rotate: -90, opacity: 0, scale: 0.6 }}
                animate={{ rotate: 0, opacity: 1, scale: 1 }}
                exit={{ rotate: 90, opacity: 0, scale: 0.6 }}
                transition={{ duration: 0.18 }}
              >
                {p.theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </motion.span>
            </AnimatePresence>
          </button>
          <div className="relative">
            <button className="icon-btn" onClick={() => setMoreMenu((o) => !o)} aria-label="More options" aria-expanded={moreMenu}>
              <MoreHorizontal className="h-5 w-5" />
            </button>
            <Dropdown open={moreMenu} onClose={() => setMoreMenu(false)} align="right">
              <MenuButton
                icon={<Download className="h-4 w-4" />}
                label="Export backup (JSON)"
                onClick={() => {
                  p.onExportBackup();
                  setMoreMenu(false);
                }}
              />
              <MenuButton
                icon={<DatabaseBackup className="h-4 w-4" />}
                label="Restore from backup…"
                onClick={() => {
                  restoreInput.current?.click();
                  setMoreMenu(false);
                }}
              />
              <div className="hidden sm:block">
                <MenuButton
                  icon={<Keyboard className="h-4 w-4" />}
                  label="Keyboard shortcuts"
                  hint="?"
                  onClick={() => {
                    p.onShortcuts();
                    setMoreMenu(false);
                  }}
                />
              </div>
            </Dropdown>
            <input
              ref={restoreInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) p.onRestoreBackup(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>

      {/* Mode tabs (mobile) */}
      {p.activeDeck && (
        <nav className="flex border-t border-slate-200/70 px-2 py-1.5 dark:border-slate-800/70 md:hidden" aria-label="Study modes">
          <div className="mx-auto flex w-full max-w-md items-center rounded-2xl bg-slate-100/80 p-1 dark:bg-slate-800/70">
            <ModeTabs mode={p.mode} onMode={p.onMode} compact />
          </div>
        </nav>
      )}
    </header>
  );
}

function ModeTabs({ mode, onMode, compact = false }: { mode: StudyMode; onMode: (m: StudyMode) => void; compact?: boolean }) {
  return (
    <>
      {MODES.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          onClick={() => onMode(key)}
          title={label}
          aria-label={label}
          className={cx(
            'group relative flex items-center justify-center rounded-full h-8 w-8 text-xs font-semibold transition-all duration-150 shrink-0 cursor-pointer',
            compact && 'h-7 w-7',
            mode === key
              ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm font-bold scale-[1.02]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]',
          )}
          style={
            mode === key
              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' }
              : undefined
          }
          aria-current={mode === key ? 'page' : undefined}
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </>
  );
}

function Dropdown({ open, onClose, align, children }: { open: boolean; onClose: () => void; align: 'left' | 'right'; children: React.ReactNode }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.12 }}
            className={cx(
              'absolute z-50 top-full mt-2 w-64 rounded-2xl border border-[var(--border-subtle)] dark:border-white/[0.08] bg-white dark:bg-[linear-gradient(180deg,rgba(30,34,43,0.92)_0%,rgba(19,22,28,0.96)_100%)] p-1.5 shadow-xl dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14),0_12px_32px_-6px_rgba(0,0,0,0.55)] backdrop-blur-xl',
              align === 'right' ? 'right-0' : 'left-0',
            )}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function MenuButton({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
      <span className="text-slate-400">{icon}</span>
      <span className="flex-1">{label}</span>
      {hint && <span className="kbd hidden sm:inline-flex">{hint}</span>}
    </button>
  );
}
