import { useState, useMemo } from 'react';
import { AlertTriangle, Brain, BookOpen, ExternalLink, Sparkles } from 'lucide-react';
import { Modal } from './Modal';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';
import type { Deck, SRSCard } from '../types';
import { isLeech, getWeakSpotCards, getCardTotalFailures } from '../lib/features/weak';
import { isFeatureEnabled } from '../lib/features/featureSettings';
import { getDeckScheduler, getGlobalScheduler, sm2EaseToFsrsDifficulty } from '../lib/fsrs';
import { cx } from '../lib/util';

interface WeakSpotsModalProps {
  open: boolean;
  decks: Deck[];
  onClose: () => void;
  onStudyWeakSpots: (cards: SRSCard[], deckId: string) => void;
  onOpenCardInEditor?: (deckId: string, cardId: string) => void;
}

export function WeakSpotsModal({
  open,
  decks,
  onClose,
  onStudyWeakSpots,
  onOpenCardInEditor,
}: WeakSpotsModalProps) {
  const isEnabled = isFeatureEnabled('weakSpots');
  const [tab, setTab] = useState<'hardest' | 'leeches'>('hardest');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');

  const filteredDecks = useMemo(() => {
    if (selectedDeckId === 'all') return decks;
    return decks.filter((d) => d.id === selectedDeckId);
  }, [decks, selectedDeckId]);

  const allCards = useMemo(() => {
    return filteredDecks.flatMap((d) =>
      d.cards.map((c) => ({ card: c, deckId: d.id, deckName: d.name }))
    );
  }, [filteredDecks]);

  const rawCards = useMemo(() => allCards.map((item) => item.card), [allCards]);

  const activeScheduler = useMemo(() => {
    if (selectedDeckId !== 'all') {
      const d = decks.find((x) => x.id === selectedDeckId);
      return getDeckScheduler(d?.id, d?.settings);
    }
    const globalMode = getGlobalScheduler();
    if (globalMode === 'fsrs') return 'fsrs';
    if (globalMode === 'sm2') return 'sm2';
    // If any deck in selection uses FSRS, favor FSRS display
    const hasFsrsDeck = decks.some((d) => getDeckScheduler(d.id, d.settings) === 'fsrs');
    return hasFsrsDeck ? 'fsrs' : 'sm2';
  }, [selectedDeckId, decks]);

  const hardestCards = useMemo(() => {
    return getWeakSpotCards(rawCards, undefined, activeScheduler);
  }, [rawCards, activeScheduler]);

  const leeches = useMemo(() => {
    return rawCards.filter((c) => isLeech(c, 3));
  }, [rawCards]);

  const displayedCards = tab === 'leeches' ? leeches : hardestCards;

  const cardDeckMap = useMemo(() => {
    const map = new Map<string, { deckId: string; deckName: string }>();
    for (const item of allCards) {
      map.set(item.card.id, { deckId: item.deckId, deckName: item.deckName });
    }
    return map;
  }, [allCards]);

  if (!open || !isEnabled) return null;

  const handleStudy = () => {
    if (displayedCards.length === 0) return;
    const targetDeckId =
      selectedDeckId !== 'all'
        ? selectedDeckId
        : cardDeckMap.get(displayedCards[0].id)?.deckId || decks[0]?.id || 'default';
    onStudyWeakSpots(displayedCards, targetDeckId);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Weak Spots & Leeches"
      subtitle="Identified from SRS lapses, learning difficulty, and game misses"
      icon={<AnimatedMenuIcon type="weakspot" className="h-5 w-5 text-amber-500" />}
      size="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-xs text-[var(--text-secondary)] font-mono">
            {displayedCards.length} cards identified
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs min-h-[44px] px-4"
            >
              Close
            </button>
            <button
              type="button"
              data-testid="study-weak-spots-btn"
              onClick={handleStudy}
              disabled={displayedCards.length === 0}
              className="btn-primary text-xs min-h-[44px] px-4 flex items-center gap-1.5"
            >
              <Brain className="h-4 w-4" />
              <span>Study Weak Spots ({displayedCards.length})</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 w-full max-h-[85vh] overflow-y-auto px-1 py-1">
        {/* Top summary & filters */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Tab selector */}
          <div className="inline-flex flex-wrap rounded-xl bg-[var(--surface-subtle)] p-1 border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setTab('hardest')}
              className={cx(
                'px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[44px] flex items-center justify-center',
                tab === 'hardest'
                  ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Hardest Cards ({hardestCards.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('leeches')}
              className={cx(
                'px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[44px] flex items-center justify-center gap-1.5',
                tab === 'leeches'
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
              <span>Leeches ({leeches.length})</span>
            </button>
          </div>

          {/* Deck selector filter */}
          {decks.length > 1 && (
            <select
              value={selectedDeckId}
              onChange={(e) => setSelectedDeckId(e.target.value)}
              className="input !w-auto !py-1.5 !px-3 !text-xs min-h-[44px] cursor-pointer"
              aria-label="Filter weak spots by deck"
            >
              <option value="all">All Decks ({decks.length})</option>
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cards.length} {d.cards.length === 1 ? 'card' : 'cards'})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Tab explanation note & diagnostic legend */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 p-3 space-y-1.5 text-xs">
          <div className="menu-item-interactive flex items-center gap-2 font-semibold text-[var(--text-primary)]">
            <AnimatedMenuIcon type="weakspot" className="h-3.5 w-3.5 text-amber-500" />
            <span>Diagnostic Criteria</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)] font-mono">
            <div>
              <strong className="text-[var(--text-primary)]">Hardest Cards:</strong>{' '}
              {activeScheduler === 'fsrs'
                ? 'Cards with ≥ 1 lapse or difficulty > 6.0, ranked by failure rate and FSRS difficulty.'
                : 'Cards with ≥ 1 lapse or ease < 2.30, ranked by failure rate and SM-2 difficulty.'}
            </div>
            <div>
              <strong className="text-amber-400">Leeches:</strong> Memory sinkholes with ≥ 3 lapses that repeatedly reset to 1-day intervals.
            </div>
          </div>
        </div>

        {/* Cards Leaderboard */}
        {displayedCards.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-8 text-center space-y-2">
            <Sparkles className="h-8 w-8 text-emerald-500 mx-auto" />
            <h4 className="text-sm font-bold text-[var(--text-primary)]">No Weak Spots Detected</h4>
            <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
              {tab === 'leeches'
                ? 'No cards currently have ≥ 3 lapses. Your memory retention is solid!'
                : activeScheduler === 'fsrs'
                ? 'All studied cards are progressing cleanly through FSRS intervals.'
                : 'All studied cards are progressing cleanly through SM-2 intervals.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {displayedCards.map((card, idx) => {
              const meta = cardDeckMap.get(card.id);
              const historyAgains = card.history?.filter((h) => h.r === 1).length ?? 0;
              const reviewLapses = Math.max(card.lapses ?? 0, historyAgains);
              const isLeechCard = isLeech(card, 4);

              return (
                <div
                  key={card.id}
                  className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]/90 backdrop-blur-md p-3.5 hover:border-[var(--accent)]/40 hover:bg-[var(--surface-elevated)] transition-all space-y-2 shadow-2xs"
                >
                  {/* Liquid Glass Specular Line */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] text-[var(--text-secondary)] shrink-0 mt-0.5">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-semibold text-[var(--text-primary)] leading-snug line-clamp-2">
                          {card.front}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-1 font-sans">
                          {card.back}
                        </p>
                      </div>
                    </div>

                    {/* Stats pills */}
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                      {isLeechCard ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold font-mono bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300">
                          {reviewLapses > 0 ? (
                            <>
                              {`${reviewLapses} review ${reviewLapses === 1 ? 'lapse' : 'lapses'} (Leech)`}
                              <span className="sr-only"> ({`${reviewLapses} ${reviewLapses === 1 ? 'lapse' : 'lapses'}`})</span>
                            </>
                          ) : (
                            `${getCardTotalFailures(card)} ${getCardTotalFailures(card) === 1 ? 'fail' : 'fails'} (Leech)`
                          )}
                        </span>
                      ) : reviewLapses > 0 ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                          {`${reviewLapses} review ${reviewLapses === 1 ? 'lapse' : 'lapses'}`}
                          <span className="sr-only"> ({`${reviewLapses} ${reviewLapses === 1 ? 'lapse' : 'lapses'}`})</span>
                        </span>
                      ) : null}

                      {(card.testMisses ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono bg-amber-500/15 border border-amber-500/30 text-amber-300">
                          {card.testMisses} test {card.testMisses === 1 ? 'miss' : 'misses'}
                        </span>
                      )}

                      {(card.gameMisses ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono bg-sky-500/15 border border-sky-500/30 text-sky-300">
                          {card.gameMisses} game {card.gameMisses === 1 ? 'miss' : 'misses'}
                        </span>
                      )}

                      {activeScheduler === 'fsrs' ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                          Diff {(card.fsrs?.difficulty ?? sm2EaseToFsrsDifficulty(card.easeFactor)).toFixed(1)} · Stab {(card.fsrs?.stability ?? card.interval).toFixed(1)}d
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                          EF {card.easeFactor.toFixed(2)}
                        </span>
                      )}

                      {onOpenCardInEditor && meta && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenCardInEditor(meta.deckId, card.id);
                            onClose();
                          }}
                          className="p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition"
                          title="Open in card editor"
                          aria-label="Open in card editor"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {meta && selectedDeckId === 'all' && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)]/40">
                      <BookOpen className="h-3 w-3 opacity-70" />
                      <span>{meta.deckName}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
