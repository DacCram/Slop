import { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Folder as FolderIcon, BookOpen, Sparkles, Check } from 'lucide-react';
import { useOptionalStore } from '../store/StoreContext';
import { cx } from '../lib/util';
import { getCourseColor } from '../lib/courseColors';

export interface StudySourceSelectorProps {
  currentDeckId: string;
  currentDeckName: string;
  onSelectSource: (sourceId: string) => void;
  compact?: boolean;
  className?: string;
  align?: 'left' | 'right';
}

export function StudySourceSelector({
  currentDeckId,
  currentDeckName,
  onSelectSource,
  compact = false,
  className,
  align = 'left',
}: StudySourceSelectorProps) {
  const store = useOptionalStore();
  const folders = store?.folders ?? [];
  const decks = store?.decks ?? [];

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Determine current active source display info
  const activeSourceInfo = useMemo(() => {
    if (currentDeckId === 'all') {
      const totalCards = decks.reduce((sum, d) => sum + d.cards.length, 0);
      return {
        type: 'all' as const,
        title: 'All Courses',
        subtitle: `${totalCards} cards`,
      };
    }
    if (currentDeckId.startsWith('folder:')) {
      const folderId = currentDeckId.slice(7);
      const folder = folders.find((f) => f.id === folderId);
      const folderDecks = decks.filter((d) => d.folderId === folderId);
      const totalCards = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);
      return {
        type: 'folder' as const,
        title: folder?.name || 'Course Folder',
        subtitle: `${totalCards} cards`,
        color: folder ? getCourseColor(folder.color) : undefined,
      };
    }
    const deck = decks.find((d) => d.id === currentDeckId);
    return {
      type: 'deck' as const,
      title: deck?.name || currentDeckName || 'Study Set',
      subtitle: `${deck?.cards.length ?? 0} cards`,
    };
  }, [currentDeckId, currentDeckName, decks, folders]);

  const handleSelect = (sourceId: string) => {
    setIsOpen(false);
    if (sourceId !== currentDeckId) {
      onSelectSource(sourceId);
    }
  };

  const totalAllCards = useMemo(
    () => decks.reduce((sum, d) => sum + d.cards.length, 0),
    [decks],
  );

  return (
    <div ref={containerRef} className={cx('relative inline-block text-left', isOpen && 'z-50', className)}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Change study source set or folder"
        className={cx(
          'inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] font-semibold text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer',
          compact
            ? 'h-7 sm:h-8 px-2 sm:px-3 text-[11px] sm:text-xs max-w-[145px] sm:max-w-[260px]'
            : 'h-8 px-2.5 sm:px-3 text-xs max-w-[240px] sm:max-w-[280px]',
        )}
        title="Click to switch source set or course folder"
      >
        {activeSourceInfo.type === 'all' ? (
          <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
        ) : activeSourceInfo.type === 'folder' ? (
          <FolderIcon className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
        ) : (
          <BookOpen className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
        )}

        <span className="truncate">{activeSourceInfo.title}</span>

        <ChevronDown
          className={cx(
            'h-3 w-3 text-[var(--text-muted)] shrink-0 transition-transform duration-150',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label="Study sources"
          className={cx(
            'absolute top-full mt-1.5 z-[100] w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] dark:bg-[#181d27] backdrop-blur-xl p-1.5 shadow-2xl space-y-1 text-xs divide-y divide-[var(--border-subtle)]/50 max-h-[min(70vh,30rem)] overflow-y-auto scrollbar-thin',
            align === 'right' ? 'right-0' : 'left-0',
          )}
          style={{
            backgroundColor: 'var(--surface-card)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          {/* Header */}
          <div className="px-2.5 py-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
              Choose Source
            </span>
          </div>

          {/* All Courses Option */}
          <div className="pt-1">
            <button
              type="button"
              role="option"
              aria-selected={currentDeckId === 'all'}
              onClick={() => handleSelect('all')}
              className={cx(
                'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer group',
                currentDeckId === 'all'
                  ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate font-medium text-xs">All Courses</div>
                  <div className="text-[10px] text-[var(--text-muted)] font-mono">
                    {totalAllCards} total cards across library
                  </div>
                </div>
              </div>
              {currentDeckId === 'all' && (
                <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
              )}
            </button>
          </div>

          {/* Course Folders Section */}
          {folders.length > 0 && (
            <div className="pt-1.5">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                Course Folders
              </div>
              <div className="space-y-0.5">
                {folders.map((folder) => {
                  const sourceId = `folder:${folder.id}`;
                  const isSelected = currentDeckId === sourceId;
                  const folderDecks = decks.filter((d) => d.folderId === folder.id);
                  const cardCount = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);
                  const color = getCourseColor(folder.color);

                  return (
                    <button
                      key={folder.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(sourceId)}
                      className={cx(
                        'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors cursor-pointer group',
                        isSelected
                          ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={cx('h-2 w-2 rounded-full shrink-0', color.bg)} />
                        <span className="truncate text-xs">{folder.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          {cardCount}
                        </span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Individual Study Sets Section */}
          {decks.length > 0 && (
            <div className="pt-1.5">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                Individual Sets
              </div>
              <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5 scrollbar-thin">
                {decks.map((d) => {
                  const isSelected = currentDeckId === d.id;
                  const parentFolder = folders.find((f) => f.id === d.folderId);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(d.id)}
                      className={cx(
                        'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors cursor-pointer group',
                        isSelected
                          ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <BookOpen className="h-3 w-3 text-[var(--text-muted)] shrink-0" />
                        <div className="min-w-0 truncate">
                          <span className="truncate text-xs block">{d.name}</span>
                          {parentFolder && (
                            <span className="text-[9px] text-[var(--text-muted)] truncate block">
                              {parentFolder.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          {d.cards.length}
                        </span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
