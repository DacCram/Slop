import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type AccountingTemplateKind = 't-keyboard' | 't-stylus' | 'spl' | 'sofp';

interface TemplateTrayProps {
  /** Place a template. With a client point it lands where it was dropped, otherwise mid-screen. */
  onPlace: (kind: AccountingTemplateKind, at?: { clientX: number; clientY: number }) => void;
}

const TEMPLATES: { kind: AccountingTemplateKind; label: string; hint: string }[] = [
  { kind: 't-keyboard', label: 'T-account', hint: 'Typed title' },
  { kind: 't-stylus', label: 'T-account', hint: 'Handwritten title' },
  { kind: 'spl', label: 'Profit or loss', hint: 'SPL' },
  { kind: 'sofp', label: 'Financial position', hint: 'SOFP' },
];

const DRAG_START_PX = 6;

function TemplatePreview({ kind }: { kind: AccountingTemplateKind }) {
  const stroke = 'currentColor';
  if (kind === 't-keyboard' || kind === 't-stylus') {
    return (
      <svg viewBox="0 0 64 40" className="h-full w-full" aria-hidden="true">
        {kind === 't-stylus' ? (
          <rect x="16" y="3" width="32" height="8" rx="3" fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="2 2" opacity="0.6" />
        ) : (
          <rect x="22" y="5" width="20" height="3" rx="1.5" fill={stroke} opacity="0.55" />
        )}
        <line x1="6" y1="15" x2="58" y2="15" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        <line x1="32" y1="15" x2="32" y2="37" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        {[21, 27, 33].map((y) => (
          <g key={y} opacity="0.35">
            <line x1="9" y1={y} x2="29" y2={y} stroke={stroke} strokeWidth="1" />
            <line x1="35" y1={y} x2="55" y2={y} stroke={stroke} strokeWidth="1" />
          </g>
        ))}
      </svg>
    );
  }
  const rows = kind === 'spl' ? [0, 0, 1, 0, 1, 0, 2] : [3, 0, 1, 3, 0, 1, 2];
  return (
    <svg viewBox="0 0 64 40" className="h-full w-full" aria-hidden="true">
      <rect x="6" y="3" width="30" height="3" rx="1.5" fill={stroke} opacity="0.6" />
      {rows.map((r, i) => {
        const y = 10 + i * 4.3;
        return (
          <g key={i}>
            <rect
              x={r === 0 ? 10 : 6}
              y={y}
              width={r === 3 ? 18 : r === 0 ? 24 : 28}
              height="1.6"
              rx="0.8"
              fill={stroke}
              opacity={r === 0 ? 0.32 : 0.62}
            />
            {r !== 3 && <rect x="46" y={y} width="12" height="1.6" rx="0.8" fill={stroke} opacity={r === 0 ? 0.32 : 0.7} />}
            {r === 1 && <line x1="44" y1={y - 1.2} x2="60" y2={y - 1.2} stroke={stroke} strokeWidth="0.6" opacity="0.6" />}
            {r === 2 && (
              <>
                <line x1="44" y1={y - 1.2} x2="60" y2={y - 1.2} stroke={stroke} strokeWidth="0.6" opacity="0.7" />
                <line x1="44" y1={y + 2.6} x2="60" y2={y + 2.6} stroke={stroke} strokeWidth="0.6" opacity="0.7" />
                <line x1="44" y1={y + 3.6} x2="60" y2={y + 3.6} stroke={stroke} strokeWidth="0.6" opacity="0.7" />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Accounting template tray: tap a tile to drop the template in the middle of the view, or drag
 * it straight onto the page with finger, mouse or Pencil to place it exactly.
 */
export function TemplateTray({ onPlace }: TemplateTrayProps) {
  const dragRef = useRef<{
    kind: AccountingTemplateKind;
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const [ghost, setGhost] = useState<{ kind: AccountingTemplateKind; x: number; y: number } | null>(null);

  const finish = (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setGhost(null);
    if (cancelled) return;
    if (!d.dragging) {
      onPlace(d.kind);
      return;
    }
    const tray = trayRef.current?.getBoundingClientRect();
    const overTray =
      tray &&
      e.clientX >= tray.left &&
      e.clientX <= tray.right &&
      e.clientY >= tray.top &&
      e.clientY <= tray.bottom;
    if (overTray) return;
    onPlace(d.kind, { clientX: e.clientX, clientY: e.clientY });
  };

  return (
    <div ref={trayRef} data-testid="template-tray">
      <div className="grid grid-cols-2 gap-2">
        {TEMPLATES.map((t) => (
          <button
            key={t.kind}
            type="button"
            data-testid={`insert-accounting-${t.kind}`}
            title={`${t.label} (${t.hint}): tap to place, or drag onto the page`}
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* ignore */
              }
              dragRef.current = {
                kind: t.kind,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                dragging: false,
              };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.pointerId !== e.pointerId) return;
              if (!d.dragging && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_START_PX) return;
              d.dragging = true;
              setGhost({ kind: d.kind, x: e.clientX, y: e.clientY });
            }}
            onPointerUp={(e) => finish(e, false)}
            onPointerCancel={(e) => finish(e, true)}
            onClick={(e) => e.preventDefault()}
            className="group flex flex-col items-stretch gap-1.5 rounded-[22px] bg-[var(--sn-surface-soft)] p-2 text-left transition hover:bg-[var(--sn-accent-soft)] active:scale-[0.98]"
          >
            <span className="flex h-12 items-center justify-center rounded-[16px] bg-[var(--sn-glass-orb)] px-2 text-[var(--sn-ink)] shadow-[inset_0_1px_0_var(--sn-glass-specular)] group-hover:text-[var(--sn-accent)]">
              <TemplatePreview kind={t.kind} />
            </span>
            <span className="px-1 leading-tight">
              <span className="block text-[11px] font-semibold text-[var(--sn-ink)]">{t.label}</span>
              <span className="block text-[10px] text-[var(--sn-subtle)]">{t.hint}</span>
            </span>
          </button>
        ))}
      </div>
      {ghost &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          aria-hidden="true"
          className="lg-surface-strong pointer-events-none fixed z-[90] flex h-16 w-28 items-center justify-center rounded-[22px] p-2 text-[var(--sn-accent)]"
          style={{ left: ghost.x - 56, top: ghost.y - 32 }}
        >
          <TemplatePreview kind={ghost.kind} />
        </div>,
          document.body,
        )}
    </div>
  );
}
