import { Home, Library, Sparkles, Plus, Search, Menu, BarChart3, Zap, Gamepad2 } from 'lucide-react';
import { cx } from '../lib/util';

interface BottomNavProps {
  currentView: 'home' | 'library' | 'global-srs' | 'deck' | 'stats';
  isGamesActive?: boolean;
  isMatchActive?: boolean;
  onNavigate: (view: 'home' | 'library' | 'global-srs' | 'stats') => void;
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
      className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/95 backdrop-blur-xl px-2 h-[58px] safe-bottom-padded transition-colors"
      style={{
        height: 'calc(58px + var(--safe-bottom, 0px))',
        paddingBottom: 'var(--safe-bottom, 0px)',
      }}
    >
      {/* 1. Home */}
      <button
        onClick={() => onNavigate('home')}
        className={cx(
          'flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
          currentView === 'home'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label="Home"
      >
        <Home className="h-5 w-5" />
        <span className="text-[10px] mt-0.5 tracking-tight">Home</span>
      </button>

      {/* 2. Library */}
      <button
        onClick={() => onNavigate('library')}
        className={cx(
          'flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
          currentView === 'library'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label="Library"
      >
        <Library className="h-5 w-5" />
        <span className="text-[10px] mt-0.5 tracking-tight">Library</span>
      </button>

      {/* 3. Global SRS Review */}
      <button
        onClick={() => onNavigate('global-srs')}
        className={cx(
          'relative flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
          currentView === 'global-srs'
            ? 'text-[var(--accent-primary)] font-bold'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
        )}
        aria-label={`Study Due Cards (${dueCount} due)`}
      >
        <div className="relative flex items-center justify-center">
          <Sparkles className="h-5 w-5" />
          {dueCount > 0 && (
            <span className="absolute -top-1 left-[calc(50%+6px)] min-w-[15px] h-3.5 px-1 text-[9px] font-bold leading-none flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] font-mono shadow-sm border-[1.5px] border-[var(--bg-sidebar)] z-10 whitespace-nowrap">
              {dueCount > 99 ? '99+' : dueCount}
            </span>
          )}
        </div>
        <span className="text-[10px] mt-0.5 tracking-tight">Study</span>
      </button>

      {/* 4. Games Hub (or fallback Match / Stats / Search / Import) */}
      {onOpenGames ? (
        <button
          onClick={onOpenGames}
          className={cx(
            'flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
            isGamesActive
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Games Hub"
        >
          <Gamepad2 className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 tracking-tight">Games</span>
        </button>
      ) : onOpenMatch ? (
        <button
          onClick={onOpenMatch}
          className={cx(
            'flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
            isMatchActive
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Match Game"
        >
          <Zap className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 tracking-tight">Match</span>
        </button>
      ) : onOpenStats ? (
        <button
          onClick={onOpenStats}
          className={cx(
            'flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl transition duration-150 active:scale-95 touch-manipulation',
            currentView === 'stats'
              ? 'text-[var(--accent-primary)] font-bold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
          )}
          aria-label="Stats & Activity"
        >
          <BarChart3 className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 tracking-tight">Stats</span>
        </button>
      ) : onOpenSearch ? (
        <button
          onClick={onOpenSearch}
          className="flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation"
          aria-label="Search decks & cards"
        >
          <Search className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 tracking-tight">Search</span>
        </button>
      ) : (
        <button
          onClick={onQuickImport}
          className="flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation"
          aria-label="Import or create"
        >
          <Plus className="h-5 w-5" />
          <span className="text-[10px] mt-0.5 tracking-tight">Import</span>
        </button>
      )}

      {/* 5. Mobile Sidebar Menu */}
      <button
        onClick={onToggleSidebar}
        className="flex flex-col items-center justify-center min-h-[48px] min-w-[56px] py-1 px-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] transition duration-150 active:scale-95 touch-manipulation"
        aria-label="Open sidebar menu"
      >
        <Menu className="h-5 w-5" />
        <span className="text-[10px] mt-0.5 tracking-tight">Menu</span>
      </button>
    </nav>
  );
}
