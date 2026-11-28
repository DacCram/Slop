import { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Folder as FolderIcon, BookOpen, Sparkles, Check, Search, X } from 'lucide-react';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<string>('all');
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
    setSearchQuery('');
    if (sourceId !== currentDeckId) {
      onSelectSource(sourceId);
    }
  };

  const totalAllCards = useMemo(
    () => decks.reduce((sum, d) => sum + d.cards.length, 0),
    [decks],
  );

  // Filtered folders and sets based on searchQuery and selectedFolderFilter
  const filteredFolders = useMemo(() => {
    if (!searchQuery.trim()) return folders;
    const q = searchQuery.toLowerCase().trim();
    return folders.filter((f) => f.name.toLowerCase().includes(q));
  }, [folders, searchQuery]);

  const activeFolderObj = useMemo(() => {
    if (selectedFolderFilter === 'all') return null;
    return folders.find((f) => f.id === selectedFolderFilter) ?? null;
  }, [folders, selectedFolderFilter]);

  const displayedDecks = useMemo(() => {
    let list = decks;
    if (selectedFolderFilter !== 'all') {
      list = list.filter((d) => d.folderId === selectedFolderFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((d) => {
        const matchName = d.name.toLowerCase().includes(q);
        const folder = folders.find((f) => f.id === d.folderId);
        const matchFolder = folder?.name.toLowerCase().includes(q);
        return matchName || matchFolder;
      });
    }
    // Sort oldest to newest by default
    return [...list].sort((a, b) => {
      const tA = a.createdAt ?? 0;
      const tB = b.createdAt ?? 0;
      if (tA !== tB) return tA - tB;
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    });
  }, [decks, selectedFolderFilter, searchQuery, folders]);

  return (
    <div ref={containerRef} className={cx('relative inline-block min-w-0 max-w-full text-left', isOpen && 'z-50', className)}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Change study source set or folder"
        className={cx(
          'inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] font-semibold text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer min-w-0 max-w-full',
          compact
            ? 'min-h-[36px] h-9 sm:min-h-[36px] sm:h-9 px-2.5 sm:px-3.5 text-xs max-w-[138px] sm:max-w-[260px]'
            : 'min-h-[44px] h-11 sm:min-h-[36px] sm:h-9 px-3 sm:px-3.5 text-xs max-w-[220px] sm:max-w-[280px]',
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
            'absolute top-full mt-1.5 z-[100] w-72 sm:w-84 max-w-[calc(100vw-1.5rem)] rounded-3xl sm:rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] backdrop-blur-xl p-1.5 shadow-2xl space-y-1 text-xs divide-y divide-[var(--border-subtle)]/50 max-h-[min(75vh,32rem)] overflow-y-auto scrollbar-thin',
            align === 'right' ? 'right-0' : 'left-0',
          )}
          style={{
            backgroundColor: 'var(--surface-card)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          {/* Header & Search */}
          <div className="p-1 space-y-1.5">
            <div className="px-1.5 pt-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                Choose Source
              </span>
            </div>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search folders & sets..."
                className="w-full rounded-full sm:rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] min-h-[44px] sm:min-h-[32px]"
                aria-label="Search study sources"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* All Courses Option */}
          <div className="pt-1 px-1">
            <button
              type="button"
              role="option"
              aria-selected={currentDeckId === 'all'}
              onClick={() => handleSelect('all')}
              className={cx(
                'flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-2 text-left transition-colors cursor-pointer group',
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

          {/* Course Folders Section (Choose Folder to filter individual sets) */}
          {folders.length > 0 && (
            <div className="pt-1.5 px-1 pb-1">
              <div className="px-1.5 py-1 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
                  Choose Folder
                </span>
                {selectedFolderFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedFolderFilter('all')}
                    className="text-[10px] text-[var(--accent)] hover:underline font-mono cursor-pointer"
                  >
                    Show all
                  </button>
                )}
              </div>

              {/* Folder Pills: Horizontal Scroll */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1 px-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedFolderFilter('all')}
                  className={cx(
                    'px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer border',
                    selectedFolderFilter === 'all'
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-bold shadow-xs'
                      : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
                  )}
                >
                  All ({totalAllCards})
                </button>
                {filteredFolders.map((folder) => {
                  const isFiltered = selectedFolderFilter === folder.id;
                  const folderDecks = decks.filter((d) => d.folderId === folder.id);
                  const cardCount = folderDecks.reduce((sum, d) => sum + d.cards.length, 0);
                  const color = getCourseColor(folder.color);

                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setSelectedFolderFilter(folder.id)}
                      className={cx(
                        'px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer border inline-flex items-center gap-1.5',
                        isFiltered
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-bold shadow-xs'
                          : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <span className={cx('h-1.5 w-1.5 rounded-full shrink-0', color.bg)} />
                      <span>{folder.name}</span>
                      <span className="opacity-70 font-mono text-[10px]">({cardCount})</span>
                    </button>
                  );
                })}
              </div>

              {/* Option to study the entire chosen folder */}
              {activeFolderObj && (
                <div className="mt-1 pt-1 border-t border-[var(--border-subtle)]/40">
                  <button
                    type="button"
                    role="option"
                    aria-selected={currentDeckId === `folder:${activeFolderObj.id}`}
                    onClick={() => handleSelect(`folder:${activeFolderObj.id}`)}
                    className={cx(
                      'flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-1.5 text-left transition-colors cursor-pointer group',
                      currentDeckId === `folder:${activeFolderObj.id}`
                        ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                        : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderIcon className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                      <div className="min-w-0">
                        <span className="text-xs font-semibold block truncate">
                          Study entire folder: {activeFolderObj.name}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] font-mono block">
                          {decks.filter((d) => d.folderId === activeFolderObj.id).reduce((s, d) => s + d.cards.length, 0)} total cards
                        </span>
                      </div>
                    </div>
                    {currentDeckId === `folder:${activeFolderObj.id}` && (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Individual Study Sets Section (Filtered to chosen folder) */}
          <div className="pt-1.5 px-1">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] font-mono">
              {activeFolderObj ? `Sets in ${activeFolderObj.name}` : 'Individual Sets'} ({displayedDecks.length})
            </div>
            <div className="max-h-52 overflow-y-auto space-y-0.5 pr-0.5 scrollbar-thin">
              {displayedDecks.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                  No sets found
                </div>
              ) : (
                displayedDecks.map((d) => {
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
                        'flex w-full items-center justify-between gap-2 rounded-full sm:rounded-xl px-3 sm:px-2.5 py-1.5 text-left transition-colors cursor-pointer group',
                        isSelected
                          ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'hover:bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <BookOpen className="h-3 w-3 text-[var(--text-muted)] shrink-0" />
                        <div className="min-w-0 truncate">
                          <span className="truncate text-xs block">{d.name}</span>
                          {parentFolder && selectedFolderFilter === 'all' && (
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
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
