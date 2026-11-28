import { useMemo } from 'react';
import { cx } from '../lib/util';

export type SkyPhase = 'dawn' | 'morning' | 'noon' | 'dusk' | 'evening' | 'night';

export interface SkyPhaseMeta {
  id: SkyPhase;
  label: string;
  description: string;
}

export const SKY_PHASE_META: Record<SkyPhase, SkyPhaseMeta> = {
  dawn: {
    id: 'dawn',
    label: 'Dawn',
    description: 'Early morning sunrise',
  },
  morning: {
    id: 'morning',
    label: 'Morning',
    description: 'Ascending morning sun',
  },
  noon: {
    id: 'noon',
    label: 'Midday',
    description: 'Bright high sun',
  },
  dusk: {
    id: 'dusk',
    label: 'Dusk',
    description: 'Sunset & first evening star',
  },
  evening: {
    id: 'evening',
    label: 'Evening',
    description: 'Crescent moon & twilight stars',
  },
  night: {
    id: 'night',
    label: 'Night',
    description: 'Deep night sky & starfield',
  },
};

export function getSkyPhaseForHour(hour: number): SkyPhase {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 8) return 'dawn';
  if (h >= 8 && h < 12) return 'morning';
  if (h >= 12 && h < 16) return 'noon';
  if (h >= 16 && h < 19) return 'dusk';
  if (h >= 19 && h < 22) return 'evening';
  return 'night';
}

export interface DaytimeSkyIconProps {
  /** Optional hour (0-23) override for deterministic testing */
  hour?: number;
  className?: string;
}

/**
 * Time-of-day celestial emblem locked to the real local hour with
 * custom hover animations tailored to each sky phase (rising sun,
 * radiant midday rays, dusk sunset star, or moon + shooting star & twinkling starfield).
 */
export function DaytimeSkyIcon({ hour, className }: DaytimeSkyIconProps) {
  const activePhase = useMemo(() => {
    const resolvedHour = typeof hour === 'number' ? hour : new Date().getHours();
    return getSkyPhaseForHour(resolvedHour);
  }, [hour]);

  const meta = SKY_PHASE_META[activePhase];
  const isNightLike = activePhase === 'evening' || activePhase === 'night';
  const isHorizonSun = activePhase === 'dawn' || activePhase === 'dusk';

  return (
    <span
      role="img"
      tabIndex={0}
      data-testid="daytime-sky-icon"
      data-sky-phase={activePhase}
      title={`${meta.label} · ${meta.description}`}
      aria-label={`${meta.label}: ${meta.description}`}
      className={cx(
        'sky-emblem group relative inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full border transition-all duration-300 shrink-0 select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
        activePhase === 'dawn' &&
          'border-orange-400/25 bg-gradient-to-b from-orange-500/15 to-amber-500/5 text-orange-300 hover:border-orange-400/45 hover:shadow-[0_0_20px_rgba(251,146,60,0.22)]',
        activePhase === 'morning' &&
          'border-amber-400/25 bg-gradient-to-b from-amber-400/15 to-yellow-500/5 text-amber-300 hover:border-amber-400/45 hover:shadow-[0_0_20px_rgba(251,191,36,0.22)]',
        activePhase === 'noon' &&
          'border-yellow-300/30 bg-gradient-to-b from-yellow-300/15 to-amber-400/5 text-yellow-300 hover:border-yellow-300/55 hover:shadow-[0_0_22px_rgba(253,224,71,0.24)]',
        activePhase === 'dusk' &&
          'border-rose-400/25 bg-gradient-to-b from-rose-500/15 to-orange-500/5 text-rose-300 hover:border-rose-400/45 hover:shadow-[0_0_20px_rgba(251,113,133,0.22)]',
        activePhase === 'evening' &&
          'border-indigo-400/25 bg-gradient-to-b from-indigo-500/15 to-slate-900/20 text-indigo-200 hover:border-indigo-300/50 hover:shadow-[0_0_22px_rgba(129,140,248,0.24)]',
        activePhase === 'night' &&
          'border-sky-400/25 bg-gradient-to-b from-sky-500/12 to-slate-950/30 text-sky-200 hover:border-sky-300/50 hover:shadow-[0_0_22px_rgba(56,189,248,0.24)]',
        className,
      )}
    >
      {/* Subtle radial atmosphere bloom on hover */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-300"
        style={{
          background: isNightLike
            ? 'radial-gradient(circle at 65% 30%, rgba(186,230,253,0.22), transparent 65%)'
            : 'radial-gradient(circle at 50% 45%, rgba(253,224,71,0.22), transparent 65%)',
        }}
      />

      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="relative z-10 h-5 w-5 sm:h-[22px] sm:w-[22px] overflow-visible"
        aria-hidden="true"
      >
        {isNightLike ? (
          <>
            {/* Shooting star that glides across on hover */}
            <path
              d="M14.2 3.8l4 2.2"
              strokeWidth="1.25"
              className="sky-shooting-star"
            />
            {/* Optically centered Crescent Moon */}
            <path
              d="M12.8 5.2a6.4 6.4 0 1 0 5.8 8.7 5.15 5.15 0 0 1-5.8-8.7Z"
              className="sky-moon"
            />
            {/* Twinkling Stars balanced around the crescent */}
            <path
              d="M17.8 5.2v2.4M16.6 6.4h2.4"
              strokeWidth="1.35"
              className="sky-star sky-star-1"
            />
            <circle
              cx="19.1"
              cy="10.8"
              r="0.9"
              fill="currentColor"
              stroke="none"
              className="sky-star sky-star-2"
            />
            {activePhase === 'night' && (
              <>
                <circle
                  cx="5.3"
                  cy="6.6"
                  r="0.85"
                  fill="currentColor"
                  stroke="none"
                  className="sky-star sky-star-3"
                />
                <path
                  d="M6.4 17.4v1.8M5.5 18.3h1.8"
                  strokeWidth="1.3"
                  className="sky-star sky-star-4"
                />
              </>
            )}
          </>
        ) : isHorizonSun ? (
          <>
            {/* Optically centered Horizon Line */}
            <path d="M3.5 16.5h17" className="sky-horizon" />
            {/* Rising (Dawn) or Setting (Dusk) Sun Dome */}
            <g className={activePhase === 'dawn' ? 'sky-dawn-sun' : 'sky-dusk-sun'}>
              <path d={activePhase === 'dawn' ? 'M7 16.5a5 5 0 0 1 10 0' : 'M7.6 16.5a4.4 4.4 0 0 1 8.8 0'} />
              <path
                d={
                  activePhase === 'dawn'
                    ? 'M12 5.6v2.1M6.2 8.4l1.4 1.4M17.8 8.4l-1.4 1.4M4 13.1h2M18 13.1h2'
                    : 'M12 7.5v1.8M7.3 9.7l1.2 1.2M16.7 9.7l-1.2 1.2'
                }
                className="sky-horizon-rays"
              />
            </g>
            {/* First Evening Star blooms on Dusk hover */}
            {activePhase === 'dusk' && (
              <path
                d="M18.2 4.6v2.2M17.1 5.7h2.2"
                strokeWidth="1.4"
                className="sky-dusk-star"
              />
            )}
          </>
        ) : (
          <>
            {/* Morning or Midday Full Sun (dead-center at 12,12) */}
            <g className={activePhase === 'morning' ? 'sky-morning-arc' : 'sky-noon-core'}>
              <circle
                cx="12"
                cy="12"
                r={activePhase === 'noon' ? '4.1' : '3.6'}
              />
            </g>
            <g
              className={activePhase === 'noon' ? 'sky-noon-rays-primary' : 'sky-morning-rays'}
              style={{ transformOrigin: '12px 12px' }}
            >
              {activePhase === 'noon' ? (
                <path d="M12 2.8v2.3M12 18.9v2.3M2.8 12h2.3M18.9 12h2.3" />
              ) : (
                <path d="M12 4.3v1.9M12 17.8v1.9M4.3 12h1.9M17.8 12h1.9M6.9 6.9l1.3 1.3M17.1 6.9l-1.3 1.3" />
              )}
            </g>
            {activePhase === 'noon' && (
              <g className="sky-noon-rays-diag" style={{ transformOrigin: '12px 12px' }}>
                <path d="M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6" />
              </g>
            )}
          </>
        )}
      </svg>
    </span>
  );
}
