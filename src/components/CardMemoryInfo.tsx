import { useState } from 'react';
import { Info } from 'lucide-react';
import type { SRSCard } from '../types';
import { formatDays } from '../lib/date';
import { sm2EaseToFsrsDifficulty } from '../lib/fsrs';
import { cx } from '../lib/util';

interface MemorySummary {
  tone: string;
  headline: string;
  difficultyWord: string;
  difficulty: number;
  strengthDays: number | null;
}

/** Plain-language reading of a card's memory state (FSRS stability/difficulty or SM-2 ease). */
export function summariseMemory(card: SRSCard, scheduler: 'fsrs' | 'sm2'): MemorySummary {
  const difficulty =
    scheduler === 'fsrs' && card.fsrs?.difficulty
      ? card.fsrs.difficulty
      : sm2EaseToFsrsDifficulty(card.easeFactor);
  const difficultyWord = difficulty < 4 ? 'Easy card' : difficulty < 7 ? 'Medium card' : 'Tough card';
  const strengthDays =
    scheduler === 'fsrs' && card.fsrs?.stability ? card.fsrs.stability : card.state === 'review' ? card.interval : null;

  if (card.state === 'new' || card.reps === 0) {
    return { tone: 'bg-sky-400', headline: 'New card', difficultyWord, difficulty, strengthDays: null };
  }
  if (card.state === 'learning' || !strengthDays || strengthDays < 1) {
    return { tone: 'bg-amber-400', headline: 'Still forming', difficultyWord, difficulty, strengthDays };
  }
  const tone = strengthDays >= 21 ? 'bg-emerald-400' : strengthDays >= 7 ? 'bg-sky-400' : 'bg-amber-400';
  return { tone, headline: `Holds ~${formatDays(strengthDays)}`, difficultyWord, difficulty, strengthDays };
}

/**
 * Quiet one-line memory readout for the answer side ("Holds ~8d · Easy card"), with the raw
 * numbers (stability, difficulty, interval, reviews, lapses) one tap away.
 */
export function CardMemoryInfo({ card, scheduler }: { card: SRSCard; scheduler: 'fsrs' | 'sm2' }) {
  const [open, setOpen] = useState(false);
  const m = summariseMemory(card, scheduler);

  return (
    <div className="relative flex justify-center transition-opacity duration-150" data-testid="card-memory-info" data-memory-info>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        title="How well this card is remembered"
        className="menu-item-interactive inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] text-[var(--text-tertiary)] opacity-75 hover:opacity-100 hover:bg-[var(--surface-subtle)] transition cursor-pointer"
      >
        <span className={cx('h-1.5 w-1.5 rounded-full', m.tone)} />
        <span>{m.headline}</span>
        <span className="opacity-50">·</span>
        <span>{m.difficultyWord}</span>
        <Info className="h-3 w-3 opacity-60" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-full z-30 mb-2 w-[min(18rem,90vw)] rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/95 p-3.5 text-left shadow-[0_16px_40px_rgba(0,0,0,0.35)] backdrop-blur-2xl"
        >
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <Stat
              label="Memory strength"
              value={m.strengthDays ? `${formatDays(m.strengthDays)}` : 'Not yet'}
              hint="How long until recall drops to your target"
            />
            <Stat label="Difficulty" value={`${m.difficulty.toFixed(1)} / 10`} hint={m.difficultyWord} />
            <Stat label="Next gap" value={card.state === 'review' ? formatDays(card.interval || 0) : 'Minutes'} />
            <Stat label="Reviews" value={`${card.reps}${card.lapses ? ` · ${card.lapses} lapses` : ''}`} />
          </div>
          {scheduler === 'sm2' && (
            <p className="mt-2 text-[10px] text-[var(--text-tertiary)]">SM-2 ease {Math.round(card.easeFactor * 100)}%</p>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-[var(--surface-subtle)]/60 px-3 py-2">
      <div className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">{label}</div>
      <div className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">{value}</div>
      {hint && <div className="text-[10px] text-[var(--text-tertiary)] leading-snug">{hint}</div>}
    </div>
  );
}
