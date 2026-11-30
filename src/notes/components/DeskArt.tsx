import { useMemo } from 'react';

/**
 * A hand-drawn ink underline that writes itself once when it mounts (the dashboard's single
 * page-load moment). Stretches to the width of its positioned parent.
 */
export function InkUnderline({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 14"
      preserveAspectRatio="none"
      className={`sn-ink-underline pointer-events-none ${className}`}
    >
      <path
        d="M3 9.5C28 5 52 4.2 78 6.1s49 4.6 76 2.4c22-1.8 40-3.4 63-1.2"
        fill="none"
        stroke="var(--sn-accent)"
        strokeWidth="3.2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d="M120 11.2c20-1.4 44-1.9 74-.4"
        fill="none"
        stroke="var(--sn-accent)"
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        className="sn-ink-underline-flick"
      />
    </svg>
  );
}

export interface InkTrailDay {
  date: string;
  label: string;
  count: number;
  ratio: number;
  isToday: boolean;
}

/** Catmull-Rom spline through the points, as cubic Beziers (keeps the trail hand-drawn smooth). */
function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]}`;
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d;
}

const TRAIL_TOP = 6;
const TRAIL_BOTTOM = 40;

/**
 * Fourteen days of writing drawn as a single ink trail. Days with edits get a dot, today gets
 * an ink drop. Each dot carries its day and edit count for hover / screen readers.
 */
export function InkTrail({ days }: { days: InkTrailDay[] }) {
  const { line, area, dots } = useMemo(() => {
    const n = Math.max(1, days.length - 1);
    const pts: Array<[number, number]> = days.map((d, i) => [
      (i / n) * 100,
      TRAIL_BOTTOM - (d.count > 0 ? d.ratio : 0.04) * (TRAIL_BOTTOM - TRAIL_TOP),
    ]);
    const l = smoothPath(pts);
    return {
      line: l,
      area: `${l} L100 46 L0 46 Z`,
      dots: days.map((d, i) => ({ ...d, x: pts[i][0], y: pts[i][1] })),
    };
  }, [days]);

  return (
    <div className="relative h-14 w-full" role="img" aria-label="Writing activity over the last 14 days">
      <svg viewBox="0 0 100 46" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="sn-trail-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--sn-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--sn-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#sn-trail-fill)" className="sn-trail-area" />
        <path
          d={line}
          fill="none"
          stroke="var(--sn-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className="sn-trail-line"
        />
      </svg>
      {dots.map((d) =>
        d.count > 0 || d.isToday ? (
          <span
            key={d.date}
            title={`${d.label}: ${d.count} ${d.count === 1 ? 'edit' : 'edits'}`}
            className={d.isToday ? 'sn-trail-drop' : 'sn-trail-dot'}
            style={{ left: `${d.x}%`, top: `${(d.y / 46) * 100}%` }}
          />
        ) : null,
      )}
    </div>
  );
}
