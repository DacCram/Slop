import { Home, Library, Brain, Plus, Search, Menu, BarChart3, Zap, Gamepad2 } from 'lucide-react';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';

interface BottomNavProps {
  currentView: 'home' | 'library' | 'global-srs' | 'deck' | 'stats' | 'todo';
  isGamesActive?: boolean;
  isMatchActive?: boolean;
  onNavigate: (view: 'home' | 'library' | 'global-srs' | 'stats' | 'todo') => void;
  onOpenGames?: () => void;
  onOpenMatch?: () => void;
  onQuickImport?: () => void;
  onOpenSearch?: () => void;
  onOpenStats?: () => void;
  onToggleSidebar: () => void;
  dueCount?: number;
}

export function BottomNav({
  currentView,
  isGamesActive = false,
  isMatchActive = false,
  onNavigate,
  onOpenGames,
  onOpenMatch,
  onQuickImport,
  onOpenSearch,
  onOpenStats,
  onToggleSidebar,
  dueCount = 0,
}: BottomNavProps) {
  return (
    <nav
      aria-label="Bottom Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-[var(--border-subtle)] bottom-nav-surface px-1.5 pt-1 pb-0.5 safe-bottom-padded transition-colors"
    >
      {/* 1. Home */}
      <button
        onClick={() => {
          haptic('selection');
          onNavigate('home');
        }}
        aria-current={currentView === 'home' ? 'page' : undefined}
        data-active={currentView === 'home' ? 'true' : undefined}
        className={cx(
          'menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-full transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
          currentView === 'home'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label="Home"
      >
        <AnimatedMenuIcon icon={Home} type="home" className="h-[18px] w-[18px]" />
        <span className="text-[10px] leading-none mt-0.5 tracking-tight">Home</span>
      </button>

      {/* 2. Library */}
      <button
        onClick={() => {
          haptic('selection');
          onNavigate('library');
        }}
        aria-current={currentView === 'library' ? 'page' : undefined}
        data-active={currentView === 'library' ? 'true' : undefined}
        className={cx(
          'menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-full transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
          currentView === 'library'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label="Library"
      >
        <AnimatedMenuIcon icon={Library} type="library" className="h-[18px] w-[18px]" />
        <span className="text-[10px] leading-none mt-0.5 tracking-tight">Library</span>
      </button>

      {/* 3. Global SRS Review (Matching desktop Brain icon) */}
      <button
        onClick={() => {
          haptic('selection');
          onNavigate('global-srs');
        }}
        aria-current={currentView === 'global-srs' ? 'page' : undefined}
        data-active={currentView === 'global-srs' ? 'true' : undefined}
        className={cx(
          'menu-item-interactive relative flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-full transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
          currentView === 'global-srs'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label={`Study Due Cards (${dueCount} due)`}
      >
        <div className="relative inline-flex items-center justify-center pt-0.5 px-2">
          <AnimatedMenuIcon icon={Brain} type="brain" className="h-[18px] w-[18px]" />
          {dueCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-3.5 px-1 text-[9px] font-bold leading-none flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] font-mono shadow-sm border border-[var(--surface-base)] z-10 pointer-events-none whitespace-nowrap">
              {dueCount > 99 ? '99+' : dueCount}
            </span>
          )}
        </div>
        <span className="text-[10px] leading-none mt-0.5 tracking-tight">Study</span>
      </button>

      {/* 4. Games Hub (or fallback Match / Stats / Search / Import) */}
      {onOpenGames ? (
        <button
          onClick={() => {
            haptic('selection');
            onOpenGames();
          }}
          aria-current={isGamesActive ? 'page' : undefined}
          data-active={isGamesActive ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-full transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
            isGamesActive
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Games Hub"
        >
          <AnimatedMenuIcon icon={Gamepad2} type="gamepad" className="h-[18px] w-[18px]" />
          <span className="text-[10px] leading-none mt-0.5 tracking-tight">Games</span>
        </button>
      ) : onOpenMatch ? (
        <button
          onClick={() => {
            haptic('selection');
            onOpenMatch();
          }}
          aria-current={isMatchActive ? 'page' : undefined}
          data-active={isMatchActive ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-xl transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
            isMatchActive
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Match"
        >
          <AnimatedMenuIcon icon={Zap} type="zap" className="h-[18px] w-[18px]" />
          <span className="text-[10px] leading-none mt-0.5 tracking-tight">Match</span>
        </button>
      ) : onOpenStats ? (
        <button
          onClick={() => {
            haptic('selection');
            onOpenStats();
          }}
          aria-current={currentView === 'stats' ? 'page' : undefined}
          data-active={currentView === 'stats' ? 'true' : undefined}
          className={cx(
            'menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-xl transition duration-150 active:scale-95 touch-manipulation cursor-pointer',
            currentView === 'stats'
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Stats & Activity"
        >
          <AnimatedMenuIcon icon={BarChart3} type="gauge" className="h-[18px] w-[18px]" />
          <span className="text-[10px] leading-none mt-0.5 tracking-tight">Stats</span>
        </button>
      ) : onOpenSearch ? (
        <button
          onClick={() => {
            haptic('selection');
            onOpenSearch();
          }}
          className="menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation cursor-pointer"
          aria-label="Search decks & cards"
        >
          <AnimatedMenuIcon icon={Search} type="search" className="h-[18px] w-[18px]" />
          <span className="text-[10px] leading-none mt-0.5 tracking-tight">Search</span>
        </button>
      ) : (
        <button
          onClick={() => {
            haptic('selection');
            onQuickImport?.();
          }}
          className="menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation cursor-pointer"
          aria-label="Import or create"
        >
          <AnimatedMenuIcon icon={Plus} type="plus" className="h-[18px] w-[18px]" />
          <span className="text-[10px] leading-none mt-0.5 tracking-tight">Import</span>
        </button>
      )}

      {/* 5. Mobile Sidebar Menu */}
      <button
        onClick={() => {
          haptic('light');
          onToggleSidebar();
        }}
        className="menu-item-interactive flex flex-col items-center justify-center min-h-[38px] min-w-[48px] py-0.5 px-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation cursor-pointer"
        aria-label="Open sidebar menu"
      >
        <AnimatedMenuIcon icon={Menu} type="dots" className="h-[18px] w-[18px]" />
        <span className="text-[10px] leading-none mt-0.5 tracking-tight">Menu</span>
      </button>
    </nav>
  );
}
