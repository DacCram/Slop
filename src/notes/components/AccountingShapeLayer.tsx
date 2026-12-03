import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  EyeOff,
  GripHorizontal,
  Move,
  PenLine,
  Plus,
  Scale,
  Sigma,
  Trash2,
  Type,
} from 'lucide-react';
import {
  computeStatementRows,
  computeTAccountTotals,
  formatAccountingAmount,
  makeEmptyTAccountRow,
} from '../accounting/accountingShapes';
import { normalizeAmountInput } from '../accounting/amountInput';
import type {
  AccountingShapeItem,
  FinancialLineRow,
  TAccountRow,
} from '../data/types';

export interface AccountingShapeLayerProps {
  shapes: readonly AccountingShapeItem[];
  darkPaper: boolean;
  scale: number;
  selectedShapeId: string | null;
  onSelectShape: (id: string | null) => void;
  onChangeShape: (updated: AccountingShapeItem, opts?: { undoable?: boolean }) => void;
  onDuplicateShape: (id: string) => void;
  onDeleteShape: (id: string) => void;
}

// Row remove buttons: always visible (faint) on touch screens, on hover or while editing the
// row with a mouse.
const ROW_REMOVE_CLASS =
  'ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[13px] leading-none text-rose-500 opacity-50 transition-opacity hover:bg-rose-500/15 hover:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/trow:opacity-100 [@media(hover:hover)]:group-hover/srow:opacity-100 group-focus-within/trow:opacity-100 group-focus-within/srow:opacity-100';

const ADD_ROW_CLASS =
  'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[var(--sn-accent)] transition hover:bg-[var(--sn-accent-soft)] active:scale-95';

const TB_BTN =
  'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 font-medium transition hover:bg-[var(--sn-surface-soft)]';
const TB_ON = 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]';
const TB_SEP = 'mx-0.5 h-4 w-px bg-[var(--sn-glass-border-strong)]';

const GRID_X = 24;
const GRID_Y = 28;
const DRAG_SLOP_PX = 5;
const MIN_WIDTH = 320;
const MAX_WIDTH = 1080;

function snapCoord(value: number, step: number, skipSnap: boolean): number {
  return skipSnap ? Math.round(value) : Math.round(value / step) * step;
}

function makeRowId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * While the pen is writing, the canvas stage marks itself data-pen-active (set on pen down,
 * cleared shortly after lift). A finger on a template then is a resting palm, not a drag.
 */
function isPenActiveOn(el: Element): boolean {
  return !!el.closest('[data-pen-active]');
}

interface TAccountCardProps {
  item: AccountingShapeItem;
  darkPaper: boolean;
  scale: number;
  isSelected: boolean;
  onSelect: () => void;
  onChange: (updated: AccountingShapeItem, opts?: { undoable?: boolean }) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

function AccountingShapeCard({
  item,
  darkPaper,
  scale,
  isSelected,
  onSelect,
  onChange,
  onDuplicate,
  onDelete,
}: TAccountCardProps) {
  // Free drag: the card follows the finger/mouse via a local offset (cheap re-render of this card
  // only) and commits one undoable change on release. Hold Shift to snap to the paper grid.
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    lastDx: number;
    lastDy: number;
    moved: boolean;
    armed: boolean;
    touch: boolean;
  } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number } | null>(null);

  const resizeRef = useRef<{
    startClientX: number;
    origW: number;
    lastW: number;
    side: 'left' | 'right';
    origX: number;
    lastX: number;
    touch: boolean;
  } | null>(null);
  const [resizePreview, setResizePreview] = useState<{ x: number; width: number } | null>(null);

  const inkColor = darkPaper ? '#F5F3EE' : '#141413';
  const mutedInk = darkPaper ? 'rgba(245, 243, 238, 0.62)' : 'rgba(20, 20, 19, 0.58)';
  const ruleStrong = darkPaper ? 'rgba(245, 243, 238, 0.86)' : 'rgba(20, 20, 19, 0.88)';
  const ruleHairline = darkPaper ? 'rgba(245, 243, 238, 0.16)' : 'rgba(20, 20, 19, 0.14)';
  const surfaceBg = darkPaper ? 'rgba(26, 26, 25, 0.72)' : 'rgba(253, 252, 249, 0.82)';

  const widthScale = Math.max(0.86, Math.min(1.22, item.width / 520));
  const cellPadX = Math.round(8 * widthScale);
  const cellPadY = Math.round(5 * widthScale);
  const currency = item.currencySymbol ?? '£';
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Typing: the first change after focusing a field is one undo step; the rest of that edit
  // rides along with it (so undo removes a whole entry, not one letter).
  const editSessionRef = useRef(false);
  const editChange = (updated: AccountingShapeItem) => {
    onChange(updated, { undoable: !editSessionRef.current });
    editSessionRef.current = true;
  };

  // Keyboard flow between cells, spreadsheet style. Cells carry data-acc-side/row/col.
  const pendingFocusRef = useRef<{ side: string; row: number; col: string } | null>(null);
  const focusCell = (side: string, row: number, col: string): boolean => {
    const el = cardRef.current?.querySelector<HTMLInputElement>(
      `[data-acc-side="${side}"][data-acc-row="${row}"][data-acc-col="${col}"]`,
    );
    if (!el) return false;
    el.focus();
    const n = el.value.length;
    try {
      el.setSelectionRange(n, n);
    } catch {
      /* not a text field */
    }
    return true;
  };
  useEffect(() => {
    const p = pendingFocusRef.current;
    if (!p) return;
    pendingFocusRef.current = null;
    focusCell(p.side, p.row, p.col);
  });

  const fieldPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'pen') {
      e.preventDefault();
      return;
    }
    if (e.pointerType !== 'touch') e.stopPropagation();
  };

  /** Rows of a side, the row-insert and row-remove operations, and when a row is blank. */
  const sideOps = (side: string) => {
    if (side === 'debitRows' || side === 'creditRows') {
      const list = (item[side] ?? []) as TAccountRow[];
      return {
        count: list.length,
        isBlank: (i: number) => !!list[i] && !list[i].date.trim() && !list[i].details.trim() && !list[i].amount.trim(),
        insertAfter: (i: number) => {
          const next = [...list.slice(0, i + 1), makeEmptyTAccountRow(), ...list.slice(i + 1)];
          onChange({ ...item, [side]: next }, { undoable: true });
        },
        remove: (i: number) => {
          if (list.length <= 1) return false;
          onChange({ ...item, [side]: list.filter((_, k) => k !== i) }, { undoable: true });
          return true;
        },
      };
    }
    const list = item.statementRows ?? [];
    return {
      count: list.length,
      isBlank: (i: number) => !!list[i] && !list[i].isSubtotal && !list[i].isTotal && !list[i].label.trim() && !list[i].amount.trim(),
      insertAfter: (i: number) => {
        const row: FinancialLineRow = { id: makeRowId(item.kind), label: '', amount: '', indent: item.kind === 'sofp' };
        onChange({ ...item, statementRows: [...list.slice(0, i + 1), row, ...list.slice(i + 1)] }, { undoable: true });
      },
      remove: (i: number) => {
        if (list.length <= 1) return false;
        onChange({ ...item, statementRows: list.filter((_, k) => k !== i) }, { undoable: true });
        return true;
      },
    };
  };

  const onCellKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, side: string, row: number, col: string) => {
    const ops = sideOps(side);
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!focusCell(side, row + 1, col) && !focusCell(side, row + 2, col)) {
        ops.insertAfter(row);
        pendingFocusRef.current = { side, row: row + 1, col };
      }
      return;
    }
    if ((e.key === 'Enter' && e.shiftKey) || e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(side, row - 1, col);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(side, row + 1, col);
      return;
    }
    if (e.key === 'Backspace' && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0 && ops.isBlank(row)) {
      e.preventDefault();
      if (ops.remove(row)) pendingFocusRef.current = { side, row: Math.max(0, row - 1), col };
    }
  };

  /** Props for a typed cell: keyboard flow, undo grouping, and (amounts) sums + formatting. */
  const cellProps = (side: string, row: number, col: string, commitAmount?: (value: string) => void) => ({
    'data-acc-side': side,
    'data-acc-row': row,
    'data-acc-col': col,
    onPointerDown: fieldPointerDown,
    onFocus: () => {
      editSessionRef.current = false;
    },
    onBlur: commitAmount
      ? (e: React.FocusEvent<HTMLInputElement>) => {
          const tidy = normalizeAmountInput(e.target.value);
          if (tidy !== e.target.value) commitAmount(tidy);
        }
      : undefined,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => onCellKeyDown(e, side, row, col),
  });

  const beginDrag = (e: React.PointerEvent<HTMLElement>, armed: boolean, capture = true) => {
    // A palm resting on the card (or its grip) while the pen writes neither selects nor drags it.
    if (e.pointerType === 'touch' && isPenActiveOn(e.currentTarget)) return;
    e.stopPropagation();
    onSelect();
    if (capture) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.x,
      origY: item.y,
      lastDx: 0,
      lastDy: 0,
      moved: false,
      armed,
      touch: e.pointerType === 'touch',
    };
  };

  // Grip handle: drag immediately, with any pointer (including Apple Pencil).
  const startMove = (e: React.PointerEvent<HTMLElement>) => beginDrag(e, true);

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (d.touch && isPenActiveOn(e.currentTarget)) {
      // The finger was a palm: the pen landed after it touched the card. Drop the drag.
      dragRef.current = null;
      setDragOffset(null);
      return;
    }
    const s = Math.max(0.25, scale);
    const rawDx = (e.clientX - d.startClientX) / s;
    const rawDy = (e.clientY - d.startClientY) / s;
    if (!d.armed) {
      // Card body: wait for a small movement so taps still select / focus fields.
      if (Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) < DRAG_SLOP_PX) return;
      d.armed = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }
    const dx = snapCoord(d.origX + rawDx, GRID_X, !e.shiftKey) - d.origX;
    const dy = snapCoord(d.origY + rawDy, GRID_Y, !e.shiftKey) - d.origY;
    if (dx !== d.lastDx || dy !== d.lastDy) {
      d.moved = true;
      d.lastDx = dx;
      d.lastDy = dy;
      setDragOffset({ dx, dy });
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    setDragOffset(null);
    if (d.moved && e.type !== 'pointercancel') {
      onChange(
        { ...item, x: Math.round(d.origX + d.lastDx), y: Math.max(0, Math.round(d.origY + d.lastDy)) },
        { undoable: true },
      );
    }
  };

  const startResize = (side: 'left' | 'right') => (e: React.PointerEvent<HTMLElement>) => {
    // A palm on a resize grip while the pen writes is ignored (the card's own handler skips it too).
    if (e.pointerType === 'touch' && isPenActiveOn(e.currentTarget)) return;
    e.stopPropagation();
    onSelect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    resizeRef.current = {
      startClientX: e.clientX,
      origW: item.width,
      lastW: item.width,
      side,
      origX: item.x,
      lastX: item.x,
      touch: e.pointerType === 'touch',
    };
  };

  const moveResize = (e: React.PointerEvent<HTMLElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    e.stopPropagation();
    if (r.touch && isPenActiveOn(e.currentTarget)) {
      // The finger was a palm: the pen landed after it touched the grip. Drop the resize.
      resizeRef.current = null;
      setResizePreview(null);
      return;
    }
    const dx = (e.clientX - r.startClientX) / Math.max(0.25, scale);
    if (r.side === 'right') {
      const w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(r.origW + dx)));
      if (w !== r.lastW) {
        r.lastW = w;
        setResizePreview({ x: r.origX, width: w });
      }
    } else {
      const w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(r.origW - dx)));
      const nextX = Math.round(r.origX + (r.origW - w));
      if (w !== r.lastW) {
        r.lastW = w;
        r.lastX = nextX;
        setResizePreview({ x: nextX, width: w });
      }
    }
  };

  const endResize = (e: React.PointerEvent<HTMLElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    e.stopPropagation();
    resizeRef.current = null;
    setResizePreview(null);
    if (r.lastW !== r.origW) {
      onChange({ ...item, x: r.lastX, width: r.lastW }, { undoable: true });
    }
  };

  const renderTAccount = () => {
    const showDate = item.showDateCol ?? true;
    const showDetails = item.showDetailsCol ?? true;
    const showAmount = item.showAmountCol ?? true;
    const showTotals = item.showTotals ?? true;
    const showBalance = item.showBalanceLines ?? true;
    const titleMode = item.showTitle ? (item.titleInputMode ?? 'keyboard') : 'hidden';

    const debitRows = item.debitRows ?? [];
    const creditRows = item.creditRows ?? [];
    const totals = computeTAccountTotals(item);

    const hasBalanceCd = showBalance && totals.balanceSide !== 'balanced' && totals.balanceAmount > 0;
    const balanceCdOnDebit = totals.balanceSide === 'credit';
    const balanceCdOnCredit = totals.balanceSide === 'debit';

    const rowCount = Math.max(debitRows.length, creditRows.length, 1);

    const updateSideRow = (
      side: 'debitRows' | 'creditRows',
      rowId: string,
      patch: Partial<TAccountRow>,
    ) => {
      const current = item[side] ?? [];
      editChange({
        ...item,
        [side]: current.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
      });
    };

    const deleteSideRow = (side: 'debitRows' | 'creditRows', rowId: string) => {
      const current = item[side] ?? [];
      if (current.length <= 1) return;
      onChange(
        {
          ...item,
          [side]: current.filter((r) => r.id !== rowId),
        },
        { undoable: true },
      );
    };

    const renderSideCells = (
      row: TAccountRow | undefined,
      side: 'debitRows' | 'creditRows',
      sideList: TAccountRow[],
      idx: number,
    ) => {
      if (!row) {
        return (
          <div className="flex flex-1 items-center" style={{ padding: `${cellPadY}px ${cellPadX}px` }}>
            <span className="text-xs opacity-0">-</span>
          </div>
        );
      }
      return (
        <div
          className="group/trow flex min-w-0 flex-1 items-center gap-1.5"
          style={{ padding: `${cellPadY}px ${cellPadX}px` }}
        >
          {showDate && (
            <input
              type="text"
              value={row.date}
              placeholder={isSelected ? 'Date' : ''}
              aria-label={`${side === 'debitRows' ? 'Debit' : 'Credit'} row ${idx + 1} date`}
              {...cellProps(side, idx, 'date')}
              onChange={(e) => updateSideRow(side, row.id, { date: e.target.value })}
              style={{ color: mutedInk }}
              className="w-[46px] min-w-0 shrink bg-transparent text-[11px] outline-none"
            />
          )}
          {showDetails && (
            <input
              type="text"
              value={row.details}
              placeholder={isSelected ? 'Details' : ''}
              aria-label={`${side === 'debitRows' ? 'Debit' : 'Credit'} row ${idx + 1} details`}
              {...cellProps(side, idx, 'details')}
              onChange={(e) => updateSideRow(side, row.id, { details: e.target.value })}
              style={{ color: inkColor }}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
            />
          )}
          {showAmount && (
            <input
              type="text"
              inputMode="decimal"
              value={row.amount}
              placeholder={isSelected ? '0' : ''}
              aria-label={`${side === 'debitRows' ? 'Debit' : 'Credit'} row ${idx + 1} amount`}
              {...cellProps(side, idx, 'amount', (v) => updateSideRow(side, row.id, { amount: v }))}
              onChange={(e) => updateSideRow(side, row.id, { amount: e.target.value })}
              style={{ color: inkColor, fontVariantNumeric: 'tabular-nums' }}
              className="w-[74px] min-w-[44px] shrink bg-transparent text-right font-mono text-[12.5px] tabular-nums outline-none"
            />
          )}
          {isSelected && sideList.length > 1 && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                deleteSideRow(side, row.id);
              }}
              title="Remove row"
              aria-label="Remove row"
              className={ROW_REMOVE_CLASS}
            >
              ×
            </button>
          )}
        </div>
      );
    };

    const renderBalanceRow = (_side: 'debit' | 'credit', kind: 'cd' | 'bd') => {
      const label = kind === 'cd' ? (item.balanceLabel ?? 'Balance c/d') : 'Balance b/d';
      return (
        <div
          className="flex flex-1 items-center gap-1.5"
          style={{ padding: `${cellPadY}px ${cellPadX}px` }}
        >
          {showDate && (
            <span className="w-[54px] shrink-0 text-[11px] italic" style={{ color: mutedInk }}>
              {kind === 'cd' ? 'c/d' : 'b/d'}
            </span>
          )}
          {showDetails && (
            <span
              className="min-w-0 flex-1 truncate text-[12px] italic"
              style={{ color: 'var(--sn-accent)' }}
            >
              {label}
            </span>
          )}
          {showAmount && (
            <span
              className="w-[74px] shrink-0 text-right font-mono text-[12.5px] font-medium tabular-nums"
              style={{ color: 'var(--sn-accent)', fontVariantNumeric: 'tabular-nums' }}
            >
              {formatAccountingAmount(totals.balanceAmount)}
            </span>
          )}
        </div>
      );
    };

    return (
      <div className="relative w-full">
        {/* Title Row (Keyboard, Stylus Blank writing band, or Hidden) */}
        {titleMode === 'keyboard' && (
          <div className="mb-1.5 flex items-center justify-center px-8">
            <input
              type="text"
              value={item.title}
              placeholder="Account name"
              aria-label="Account name"
              onPointerDown={fieldPointerDown}
              onFocus={() => {
                editSessionRef.current = false;
              }}
              onChange={(e) => editChange({ ...item, title: e.target.value })}
              style={{ color: inkColor }}
              className="sn-serif w-full placeholder:font-normal placeholder:opacity-40 bg-transparent text-center text-[17px] font-semibold tracking-tight outline-none"
            />
          </div>
        )}

        {titleMode === 'stylus-blank' && (
          <div
            data-testid={`tacc-stylus-band-${item.id}`}
            data-stylus-passthrough="true"
            className="mb-1 flex h-[44px] w-full touch-none items-center justify-center rounded-t-md border border-dashed"
            style={{
              borderColor: isSelected ? 'var(--sn-accent)' : ruleHairline,
              backgroundColor: 'transparent',
            }}
          />
        )}

        {/* Dr / Cr Header Strip + T-Bar */}
        <div
          className="relative flex w-full items-center justify-between px-2 pb-1"
          onPointerDown={(e) => {
            if (e.pointerType === 'pen') return;
            e.stopPropagation();
            onSelect();
          }}
        >
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: mutedInk }}
          >
            Dr
          </span>
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: mutedInk }}
          >
            Cr
          </span>
        </div>

        {/* Classic Crisp Vector T-Bar */}
        <div
          className="w-full"
          style={{ borderTop: `2px solid ${ruleStrong}` }}
        >
          {/* Column Subheaders */}
          {(showDate || showDetails || showAmount) && (
            <div
              className="grid grid-cols-2"
              style={{ borderBottom: `1px solid ${ruleHairline}` }}
            >
              {[0, 1].map((sideIdx) => (
                <div
                  key={sideIdx}
                  className="flex items-center gap-1.5"
                  style={{
                    padding: `4px ${cellPadX}px`,
                    borderRight: sideIdx === 0 ? `2px solid ${ruleStrong}` : undefined,
                  }}
                >
                  {showDate && (
                    <span
                      className="w-[54px] shrink-0 text-[10px] font-medium uppercase tracking-wider"
                      style={{ color: mutedInk }}
                    >
                      Date
                    </span>
                  )}
                  {showDetails && (
                    <span
                      className="min-w-0 flex-1 text-[10px] font-medium uppercase tracking-wider"
                      style={{ color: mutedInk }}
                    >
                      Details
                    </span>
                  )}
                  {showAmount && (
                    <span
                      className="w-[74px] shrink-0 text-right font-mono text-[10.5px] font-semibold uppercase tracking-wider"
                      style={{ color: mutedInk }}
                    >
                      {currency}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Body Rows */}
          {Array.from({ length: rowCount }).map((_, idx) => (
            <div
              key={idx}
              className="grid grid-cols-2"
              style={{ borderBottom: `1px solid ${ruleHairline}` }}
            >
              <div style={{ borderRight: `2px solid ${ruleStrong}` }} className="flex min-w-0">
                {renderSideCells(debitRows[idx], 'debitRows', debitRows, idx)}
              </div>
              <div className="flex min-w-0">
                {renderSideCells(creditRows[idx], 'creditRows', creditRows, idx)}
              </div>
            </div>
          ))}

          {/* Add a line on either side (visible while the card is selected) */}
          {isSelected && (
            <div className="grid grid-cols-2" data-accounting-toolbar="true">
              {(['debitRows', 'creditRows'] as const).map((side, i) => (
                <div
                  key={side}
                  className="flex"
                  style={{ borderRight: i === 0 ? `2px solid ${ruleStrong}` : undefined }}
                >
                  <button
                    type="button"
                    data-testid={`acc-add-${side}-${item.id}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const count = (item[side] ?? []).length;
                      sideOps(side).insertAfter(count - 1);
                      pendingFocusRef.current = {
                        side,
                        row: count,
                        col: showDetails ? 'details' : showAmount ? 'amount' : 'date',
                      };
                    }}
                    className={ADD_ROW_CLASS}
                  >
                    <Plus className="h-3 w-3" />
                    {i === 0 ? 'Debit line' : 'Credit line'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Balance c/d row (above totals, on the lighter side) */}
          {hasBalanceCd && (
            <div
              className="grid grid-cols-2"
              style={{ borderBottom: `1px solid ${ruleHairline}` }}
            >
              <div style={{ borderRight: `2px solid ${ruleStrong}` }} className="flex min-w-0">
                {balanceCdOnDebit ? renderBalanceRow('debit', 'cd') : <div className="flex-1" />}
              </div>
              <div className="flex min-w-0">
                {balanceCdOnCredit ? renderBalanceRow('credit', 'cd') : <div className="flex-1" />}
              </div>
            </div>
          )}

          {/* Totals row with crisp top rule & double bottom underline (hidden when blank) */}
          {showTotals && (totals.debitTotal > 0 || totals.creditTotal > 0) && (
            <div className="grid grid-cols-2">
              {[0, 1].map((sideIdx) => (
                <div
                  key={sideIdx}
                  className="flex items-center justify-end"
                  style={{
                    padding: `${cellPadY}px ${cellPadX}px`,
                    borderRight: sideIdx === 0 ? `2px solid ${ruleStrong}` : undefined,
                    borderTop: `1px solid ${ruleStrong}`,
                    borderBottom: `3.5px double ${ruleStrong}`,
                  }}
                >
                  {showAmount && (
                    <span
                      className="w-[74px] text-right font-mono text-[12.5px] font-bold tabular-nums"
                      style={{ color: inkColor, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatAccountingAmount(totals.balancedTotal)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Balance b/d row (below double underline, on the heavier side) */}
          {hasBalanceCd && (
            <div className="grid grid-cols-2">
              <div style={{ borderRight: `2px solid ${ruleStrong}` }} className="flex min-w-0">
                {totals.balanceSide === 'debit' ? renderBalanceRow('debit', 'bd') : <div className="flex-1" />}
              </div>
              <div className="flex min-w-0">
                {totals.balanceSide === 'credit' ? renderBalanceRow('credit', 'bd') : <div className="flex-1" />}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderFinancialStatement = () => {
    const auto = item.autoComputeTotals ?? true;
    const rawRows = item.statementRows ?? [];
    const displayRows = computeStatementRows(item);

    const updateRow = (rowId: string, patch: Partial<FinancialLineRow>) => {
      editChange({
        ...item,
        statementRows: rawRows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
      });
    };

    const deleteRow = (rowId: string) => {
      if (rawRows.length <= 1) return;
      onChange(
        {
          ...item,
          statementRows: rawRows.filter((r) => r.id !== rowId),
        },
        { undoable: true },
      );
    };

    // For SOFP balance status indicator
    let sofpBalanceState: 'none' | 'balanced' | 'unbalanced' = 'none';
    let sofpDiff = 0;
    if (item.kind === 'sofp') {
      const totalAssetsRow = displayRows.find(
        (r) => r.isTotal && r.label.toLowerCase().includes('asset'),
      );
      const totalEqLiabRow = displayRows.find(
        (r) => r.isTotal && !r.label.toLowerCase().includes('asset'),
      );
      if (totalAssetsRow && totalEqLiabRow) {
        const aVal = Number(totalAssetsRow.amount.replace(/[£$€,\s]/g, '').replace(/\((.+)\)/, '-$1')) || 0;
        const eVal = Number(totalEqLiabRow.amount.replace(/[£$€,\s]/g, '').replace(/\((.+)\)/, '-$1')) || 0;
        if (Math.abs(aVal) > 0 || Math.abs(eVal) > 0) {
          sofpDiff = Math.round((aVal - eVal) * 100) / 100;
          sofpBalanceState = Math.abs(sofpDiff) <= 0.01 ? 'balanced' : 'unbalanced';
        }
      }
    }

    return (
      <div className="w-full">
        {item.showTitle && (
          <div
            className="mb-1.5 flex items-baseline justify-between gap-2 pb-1.5"
            style={{ borderBottom: `1.5px solid ${ruleStrong}` }}
          >
            <input
              type="text"
              value={item.title}
              placeholder={item.kind === 'sofp' ? 'Statement of financial position' : 'Statement of profit or loss'}
              aria-label="Statement title"
              onPointerDown={fieldPointerDown}
              onFocus={() => {
                editSessionRef.current = false;
              }}
              onChange={(e) => editChange({ ...item, title: e.target.value })}
              style={{ color: inkColor }}
              className="sn-serif placeholder:font-normal placeholder:opacity-40 min-w-0 flex-1 bg-transparent text-[16px] font-semibold tracking-tight outline-none"
            />
            <span
              className="shrink-0 font-mono text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: mutedInk }}
            >
              {currency}
            </span>
          </div>
        )}

        <div className="w-full">
          {displayRows.map((row, idx) => {
            const rawRow = rawRows[idx] ?? row;
            const isComputedReadOnly = auto && (row.isSubtotal || row.isTotal);

            if (row.isHeader) {
              return (
                <div
                  key={row.id}
                  className="group/srow flex items-center gap-2 pt-2"
                  style={{
                    paddingLeft: `${cellPadX}px`,
                    paddingRight: `${cellPadX}px`,
                    paddingBottom: '2px',
                  }}
                >
                  <input
                    type="text"
                    value={rawRow.label}
                    placeholder={isSelected ? 'Heading' : ''}
                    aria-label={`Heading ${idx + 1}`}
                    {...cellProps('statementRows', idx, 'label')}
                    onChange={(e) => updateRow(row.id, { label: e.target.value })}
                    style={{ color: inkColor }}
                    className="min-w-0 flex-1 bg-transparent text-[11.5px] font-bold uppercase tracking-[0.08em] outline-none"
                  />
                  {isSelected && rawRows.length > 1 && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteRow(row.id);
                      }}
                      title="Delete row"
                      aria-label="Delete row"
                      className={ROW_REMOVE_CLASS}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div
                key={row.id}
                className="group/srow flex items-center gap-2"
                style={{
                  padding: `${cellPadY}px ${cellPadX}px`,
                  borderBottom: row.isTotal ? undefined : `1px solid ${ruleHairline}`,
                }}
              >
                <input
                  type="text"
                  value={rawRow.label}
                  placeholder={isSelected ? (row.isTotal ? 'Total' : row.isSubtotal ? 'Subtotal' : 'Line item') : ''}
                  aria-label={`Line ${idx + 1}`}
                  {...cellProps('statementRows', idx, 'label')}
                  onChange={(e) => updateRow(row.id, { label: e.target.value })}
                  style={{
                    color: inkColor,
                    paddingLeft: row.indent ? '14px' : '0px',
                  }}
                  className={`min-w-0 flex-1 bg-transparent text-[12.5px] outline-none ${
                    row.isTotal
                      ? 'font-bold'
                      : row.isSubtotal
                        ? 'font-semibold'
                        : 'font-normal'
                  }`}
                />

                <div
                  className="w-[104px] shrink-0"
                  style={{
                    borderTop: row.isSubtotal || row.isTotal ? `1px solid ${ruleStrong}` : undefined,
                    borderBottom: row.isTotal ? `3.5px double ${ruleStrong}` : undefined,
                    paddingTop: row.isSubtotal || row.isTotal ? '2px' : undefined,
                    paddingBottom: row.isTotal ? '2px' : undefined,
                  }}
                >
                  {isComputedReadOnly ? (
                    <div
                      className={`text-right font-mono text-[12.5px] tabular-nums ${
                        row.isTotal ? 'font-bold' : 'font-semibold'
                      }`}
                      style={{ color: inkColor, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {rawRows.some((r) => !r.isHeader && !r.isSubtotal && !r.isTotal && r.amount.trim().length > 0)
                        ? row.amount
                        : ''}
                    </div>
                  ) : (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={rawRow.amount}
                      placeholder={isSelected ? '0' : ''}
                      aria-label={`Line ${idx + 1} amount`}
                      {...cellProps('statementRows', idx, 'amount', (v) => updateRow(row.id, { amount: v }))}
                      onChange={(e) => updateRow(row.id, { amount: e.target.value })}
                      style={{ color: inkColor, fontVariantNumeric: 'tabular-nums' }}
                      className={`w-full bg-transparent text-right font-mono text-[12.5px] tabular-nums outline-none ${
                        row.isTotal ? 'font-bold' : row.isSubtotal ? 'font-semibold' : ''
                      }`}
                    />
                  )}
                </div>

                {isSelected && rawRows.length > 1 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteRow(row.id);
                    }}
                    title="Delete row"
                    aria-label="Delete row"
                    className={ROW_REMOVE_CLASS}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {isSelected && (
          <div className="mt-1 flex flex-wrap items-center gap-1" data-accounting-toolbar="true">
            {(
              [
                ['line', 'Line'],
                ['heading', 'Heading'],
                ['subtotal', 'Subtotal'],
              ] as const
            ).map(([variant, label]) => (
              <button
                key={variant}
                type="button"
                data-testid={`acc-add-${variant}-${item.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  addStatementRow(variant);
                }}
                className={ADD_ROW_CLASS}
              >
                <Plus className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        )}

        {sofpBalanceState !== 'none' && (
          <div className="mt-1.5 flex justify-end px-1">
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                sofpBalanceState === 'balanced'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              {sofpBalanceState === 'balanced'
                ? 'Balanced'
                : `Out of balance by ${currency}${formatAccountingAmount(Math.abs(sofpDiff))}`}
            </span>
          </div>
        )}
      </div>
    );
  };

  const addStatementRow = (variant: 'line' | 'heading' | 'subtotal' = 'line') => {
    const rows = item.statementRows ?? [];
    const newRow: FinancialLineRow =
      variant === 'heading'
        ? { id: makeRowId(item.kind), label: '', amount: '', isHeader: true }
        : variant === 'subtotal'
          ? { id: makeRowId(item.kind), label: '', amount: '', isSubtotal: true }
          : { id: makeRowId(item.kind), label: '', amount: '', indent: item.kind === 'sofp' };
    const lastTotal = rows.length - 1;
    const at = lastTotal >= 0 && rows[lastTotal].isTotal ? lastTotal : rows.length;
    pendingFocusRef.current = { side: 'statementRows', row: at, col: 'label' };
    // Insert before the final total row if one exists so totals stay at the bottom
    const lastTotalIdx = rows.length - 1;
    if (lastTotalIdx >= 0 && rows[lastTotalIdx].isTotal) {
      const nextRows = [
        ...rows.slice(0, lastTotalIdx),
        newRow,
        rows[lastTotalIdx],
      ];
      onChange({ ...item, statementRows: nextRows }, { undoable: true });
    } else {
      onChange({ ...item, statementRows: [...rows, newRow] }, { undoable: true });
    }
  };

  const titleMode = !item.showTitle
    ? 'hidden'
    : item.titleInputMode === 'stylus-blank'
      ? 'stylus-blank'
      : 'keyboard';

  const setTitleMode = (mode: 'keyboard' | 'stylus-blank' | 'hidden') => {
    if (mode === 'hidden') onChange({ ...item, showTitle: false }, { undoable: true });
    else onChange({ ...item, showTitle: true, titleInputMode: mode }, { undoable: true });
  };

  const isTAccount = item.kind === 't-account';
  const showDateCol = item.showDateCol ?? true;
  const showDetailsCol = item.showDetailsCol ?? true;
  const showAmountCol = item.showAmountCol ?? true;
  const showBalanceAndTotals = (item.showTotals ?? true) && (item.showBalanceLines ?? true);
  const autoCalc = item.autoComputeTotals ?? true;

  const isDragging = dragOffset !== null;
  const liveX = resizePreview?.x ?? item.x;
  const liveWidth = resizePreview?.width ?? item.width;

  return (
    <div
      ref={cardRef}
      data-testid={`accounting-shape-${item.id}`}
      data-accounting-shape="true"
      style={{
        left: `${liveX}px`,
        top: `${item.y}px`,
        width: `${liveWidth}px`,
        transform: dragOffset ? `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)` : undefined,
        backgroundColor: surfaceBg,
        borderColor: isSelected ? 'var(--sn-accent)' : ruleHairline,
        padding: `${Math.round(10 * widthScale)}px ${Math.round(12 * widthScale)}px`,
        touchAction: 'none',
      }}
      onPointerDown={(e) => {
        const target = e.target as HTMLElement;
        // Never select or open the accounting menu when writing on top of it with Apple Pencil / pen
        if (e.pointerType === 'pen' && !target.closest('[data-accounting-toolbar="true"]')) return;
        // ...and a palm resting on it while the pen writes is ignored altogether.
        if (e.pointerType === 'touch' && isPenActiveOn(e.currentTarget)) return;
        // Allow Apple Pencil / pen events inside stylus-blank band to pass through to canvas
        if (target.closest('[data-stylus-passthrough="true"]')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Fields, buttons and the toolbar keep their own behaviour; anywhere else on the card is
        // a drag surface for finger and mouse.
        if (target.closest('button, [data-accounting-toolbar="true"]')) {
          e.stopPropagation();
          onSelect();
          return;
        }
        if (target.closest('input, textarea')) {
          // Mouse: normal text editing. Finger: a tap still focuses the field, but sliding
          // past the slop distance drags the whole template.
          if (e.pointerType === 'touch') beginDrag(e, false, false);
          else {
            e.stopPropagation();
            onSelect();
          }
          return;
        }
        beginDrag(e, false);
      }}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`group/acc absolute rounded-[18px] border ${
        isDragging
          ? 'z-40 cursor-grabbing shadow-[0_18px_40px_-18px_rgba(0,0,0,0.45)]'
          : 'z-20 cursor-grab transition-shadow'
      } ${isSelected ? 'ring-1 ring-[var(--sn-accent)]' : 'hover:border-[var(--sn-accent)]/50'}`}
    >
      {/* Toolbar: one row above the card, sized in screen pixels at any zoom. */}
      {isSelected && (
        <div
          data-testid={`accounting-toolbar-${item.id}`}
          data-accounting-toolbar="true"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            bottom: `calc(100% + ${12 / Math.max(0.25, scale)}px)`,
            left: 0,
            transform: `scale(${1 / Math.max(0.25, scale)})`,
            transformOrigin: '0 100%',
          }}
          className="lg-surface-strong absolute z-30 flex flex-nowrap items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-1 text-[11.5px] text-[var(--sn-ink)]"
        >
          <button
            type="button"
            onPointerDown={startMove}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move (Shift snaps to the grid)"
            aria-label="Move"
            className={`${TB_BTN} cursor-grab active:cursor-grabbing`}
          >
            <GripHorizontal className="h-3.5 w-3.5 text-[var(--sn-accent)]" />
          </button>
          <span className={TB_SEP} />

          {/* Title: typed, handwritten (a blank band to write in), or none */}
          <div role="radiogroup" aria-label="Title" className="flex items-center rounded-full bg-[var(--sn-surface-soft)] p-0.5">
            {(isTAccount
              ? ([
                  ['keyboard', 'Typed title', <Type key="i" className="h-3 w-3" />],
                  ['stylus-blank', 'Handwritten title', <PenLine key="i" className="h-3 w-3" />],
                  ['hidden', 'No title', <EyeOff key="i" className="h-3 w-3" />],
                ] as const)
              : ([
                  ['keyboard', 'Show title', <Type key="i" className="h-3 w-3" />],
                  ['hidden', 'No title', <EyeOff key="i" className="h-3 w-3" />],
                ] as const)
            ).map(([mode, label, icon]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={titleMode === mode}
                aria-label={label}
                title={label}
                onClick={() => setTitleMode(mode)}
                className={`inline-flex h-6 w-7 items-center justify-center rounded-full transition ${
                  titleMode === mode ? 'bg-[var(--sn-glass-strong)] text-[var(--sn-accent)] shadow-sm' : 'text-[var(--sn-muted)]'
                }`}
              >
                {icon}
              </button>
            ))}
          </div>

          {isTAccount ? (
            <>
              <span className={TB_SEP} />
              {(
                [
                  ['showDateCol', 'Date', showDateCol],
                  ['showDetailsCol', 'Details', showDetailsCol],
                  ['showAmountCol', 'Amounts', showAmountCol],
                ] as const
              ).map(([key, label, on]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  title={`${on ? 'Hide' : 'Show'} the ${label.toLowerCase()} column`}
                  onClick={() => onChange({ ...item, [key]: !on }, { undoable: true })}
                  className={`${TB_BTN} ${on ? 'text-[var(--sn-ink)]' : 'text-[var(--sn-subtle)] line-through'}`}
                >
                  {label}
                </button>
              ))}
              <span className={TB_SEP} />
              <button
                type="button"
                aria-pressed={showBalanceAndTotals}
                onClick={() =>
                  onChange(
                    { ...item, showTotals: !showBalanceAndTotals, showBalanceLines: !showBalanceAndTotals },
                    { undoable: true },
                  )
                }
                title="Balance the account: balance c/d, totals and balance b/d"
                className={`${TB_BTN} ${showBalanceAndTotals ? TB_ON : ''}`}
              >
                <Scale className="h-3.5 w-3.5" />
                Balance
              </button>
            </>
          ) : (
            <>
              <span className={TB_SEP} />
              <button
                type="button"
                aria-pressed={autoCalc}
                onClick={() => onChange({ ...item, autoComputeTotals: !autoCalc }, { undoable: true })}
                title="Work out subtotals and totals automatically"
                className={`${TB_BTN} ${autoCalc ? TB_ON : ''}`}
              >
                <Sigma className="h-3.5 w-3.5" />
                Auto totals
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const order = ['£', '$', '€'];
              const next = order[(order.indexOf(currency) + 1) % order.length];
              onChange({ ...item, currencySymbol: next }, { undoable: true });
            }}
            title="Currency"
            aria-label={`Currency: ${currency}`}
            className={`${TB_BTN} w-7 font-semibold`}
          >
            {currency}
          </button>

          <span className={TB_SEP} />
          <button type="button" onClick={onDuplicate} title="Duplicate" aria-label="Duplicate" className={TB_BTN}>
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete"
            aria-label="Delete"
            className={`${TB_BTN} text-rose-500 hover:bg-rose-500/15`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Round move orb: works with Apple Pencil too (the card body is drag-to-move for finger/mouse) */}
      <div
        data-accounting-toolbar="true"
        data-testid={`accounting-move-${item.id}`}
        onPointerDown={startMove}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title="Drag to move (hold Shift to snap to the grid)"
        style={{ touchAction: 'none' }}
        className={`lg-orb absolute -left-4 -top-4 z-30 h-9 w-9 cursor-grab text-[var(--sn-accent)] transition-opacity active:cursor-grabbing ${
          isSelected || isDragging ? 'opacity-100' : 'opacity-0 group-hover/acc:opacity-100 sn-touch-visible'
        }`}
      >
        <Move className="h-4 w-4" />
      </div>

      {/* Main Content */}
      {isTAccount ? renderTAccount() : renderFinancialStatement()}

      {/* Left & Right Width Resize Handles */}
      {(['left', 'right'] as const).map((side) => (
        <div
          key={side}
          data-accounting-toolbar="true"
          data-testid={side === 'right' ? `accounting-resize-right-${item.id}` : undefined}
          onPointerDown={startResize(side)}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          title="Drag to resize width"
          style={{ touchAction: 'none' }}
          className={`absolute top-1/2 z-30 flex h-12 w-5 -translate-y-1/2 cursor-ew-resize items-center justify-center transition-opacity ${
            side === 'left' ? '-left-2.5' : '-right-2.5'
          } ${isSelected ? 'opacity-100' : 'opacity-0 group-hover/acc:opacity-100'}`}
        >
          <div className="lg-pill h-10 w-2.5 rounded-full bg-[var(--sn-accent)]/70" />
        </div>
      ))}
    </div>
  );
}

export function AccountingShapeLayer({
  shapes,
  darkPaper,
  scale,
  selectedShapeId,
  onSelectShape,
  onChangeShape,
  onDuplicateShape,
  onDeleteShape,
}: AccountingShapeLayerProps) {
  if (shapes.length === 0) return null;

  return (
    <>
      {shapes.map((shape) => (
        <AccountingShapeCard
          key={shape.id}
          item={shape}
          darkPaper={darkPaper}
          scale={scale}
          isSelected={selectedShapeId === shape.id}
          onSelect={() => onSelectShape(shape.id)}
          onChange={(updated, opts) => onChangeShape(updated, opts)}
          onDuplicate={() => onDuplicateShape(shape.id)}
          onDelete={() => onDeleteShape(shape.id)}
        />
      ))}
    </>
  );
}
