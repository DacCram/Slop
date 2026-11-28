import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { reorderDeckIds } from '../lib/deckOrder';

export interface DragOverlayInfo {
  id: string;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

interface PendingPointerDrag {
  deckId: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  pointerType: string;
  fromHandle: boolean;
}

interface UseWidgetDragReorderOptions {
  orderedIds: string[];
  onCommitOrder: (nextIds: string[]) => void;
  onHoverOutside?: (draggedId: string | null, clientX: number, clientY: number) => void;
  onDropOutside?: (draggedId: string, clientX: number, clientY: number) => boolean;
  enabled?: boolean;
}

const MOUSE_DRAG_THRESHOLD_PX = 6;
const IMMEDIATE_DRAG_THRESHOLD_PX = 4;
const TOUCH_LONG_PRESS_MS = 320;
const TOUCH_SCROLL_CANCEL_PX = 10;
const SWAP_COOLDOWN_MS = 140;
const AUTO_SCROLL_TOP_EDGE_PX = 72;
const AUTO_SCROLL_BOTTOM_EDGE_PX = 88;

function triggerHaptic(durationMs = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore vibration errors in restricted contexts
  }
}

export function useWidgetDragReorder({
  orderedIds,
  onCommitOrder,
  onHoverOutside,
  onDropOutside,
  enabled = true,
}: UseWidgetDragReorderOptions) {
  const [arrangeMode, setArrangeMode] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverlay, setDragOverlay] = useState<DragOverlayInfo | null>(null);
  const [liveOrderIds, setLiveOrderIds] = useState<string[] | null>(null);

  const cardElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const orderedIdsRef = useRef(orderedIds);
  orderedIdsRef.current = orderedIds;

  const liveOrderRef = useRef<string[] | null>(null);
  liveOrderRef.current = liveOrderIds;

  const effectiveIdsRef = useRef<string[]>(orderedIds);
  effectiveIdsRef.current = liveOrderIds ?? orderedIds;

  const draggingIdRef = useRef<string | null>(null);
  draggingIdRef.current = draggingId;

  const activeRef = useRef(false);
  activeRef.current = draggingId !== null;

  const arrangeModeRef = useRef(arrangeMode);
  arrangeModeRef.current = arrangeMode;

  const pendingRef = useRef<PendingPointerDrag | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastSwapRef = useRef<{ targetId: string; at: number } | null>(null);
  const didSwapRef = useRef(false);
  const wasDraggingRef = useRef(false);

  const onCommitOrderRef = useRef(onCommitOrder);
  onCommitOrderRef.current = onCommitOrder;
  const onReorderRef = onCommitOrderRef;
  const onHoverOutsideRef = useRef(onHoverOutside);
  onHoverOutsideRef.current = onHoverOutside;
  const onDropOutsideRef = useRef(onDropOutside);
  onDropOutsideRef.current = onDropOutside;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const enterArrangeMode = useCallback(() => {
    if (!enabled) return;
    arrangeModeRef.current = true;
    setArrangeMode(true);
    triggerHaptic(12);
  }, [enabled]);

  const exitArrangeMode = useCallback(() => {
    clearLongPress();
    pendingRef.current = null;
    draggingIdRef.current = null;
    activeRef.current = false;
    liveOrderRef.current = null;
    lastSwapRef.current = null;
    didSwapRef.current = false;
    arrangeModeRef.current = false;
    setArrangeMode(false);
    setDraggingId(null);
    setDragOverlay(null);
    setLiveOrderIds(null);
  }, [clearLongPress]);

  useEffect(() => {
    if (!enabled && (arrangeModeRef.current || draggingIdRef.current)) {
      exitArrangeMode();
    }
  }, [enabled, exitArrangeMode]);

  useEffect(() => {
    if (!arrangeMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitArrangeMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [arrangeMode, exitArrangeMode]);

  const registerCardRef = useCallback(
    (deckId: string) => (el: HTMLElement | null) => {
      if (el) cardElementsRef.current.set(deckId, el);
      else cardElementsRef.current.delete(deckId);
    },
    [],
  );

  const activateDrag = useCallback((pending: PendingPointerDrag, clientX: number, clientY: number) => {
    wasDraggingRef.current = true;
    activeRef.current = true;
    draggingIdRef.current = pending.deckId;
    didSwapRef.current = false;
    const initialOrder = [...orderedIdsRef.current];
    liveOrderRef.current = initialOrder;
    effectiveIdsRef.current = initialOrder;
    setDraggingId(pending.deckId);
    setLiveOrderIds(initialOrder);
    setDragOverlay({
      id: pending.deckId,
      x: clientX,
      y: clientY,
      offsetX: pending.offsetX,
      offsetY: pending.offsetY,
      width: pending.width,
      height: pending.height,
    });
  }, []);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      const activeId = draggingIdRef.current;

      if (!activeId && pending) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        const dist = Math.hypot(dx, dy);

        if (pending.fromHandle || arrangeModeRef.current) {
          if (e.cancelable) e.preventDefault();
          if (dist >= IMMEDIATE_DRAG_THRESHOLD_PX) {
            clearLongPress();
            if (pending.pointerType !== 'mouse' && !arrangeModeRef.current) {
              arrangeModeRef.current = true;
              setArrangeMode(true);
              triggerHaptic(10);
            }
            activateDrag(pending, e.clientX, e.clientY);
          }
        } else if (pending.pointerType === 'mouse') {
          if (dist >= MOUSE_DRAG_THRESHOLD_PX) {
            clearLongPress();
            activateDrag(pending, e.clientX, e.clientY);
          }
        } else if (dist > TOUCH_SCROLL_CANCEL_PX) {
          // User is scrolling on touch before long-press triggered
          clearLongPress();
          pendingRef.current = null;
        }
        return;
      }

      if (!activeId) return;

      if (e.cancelable) {
        e.preventDefault();
      }
      setDragOverlay((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));

      // Smooth viewport edge auto-scrolling when dragging near top or bottom of screen
      if (typeof window !== 'undefined') {
        let scrollDeltaY = 0;
        if (e.clientY < AUTO_SCROLL_TOP_EDGE_PX) {
          const intensity = Math.min(
            1,
            Math.max(0.15, (AUTO_SCROLL_TOP_EDGE_PX - e.clientY) / AUTO_SCROLL_TOP_EDGE_PX),
          );
          scrollDeltaY = -Math.round(6 + intensity * 12);
        } else if (e.clientY > window.innerHeight - AUTO_SCROLL_BOTTOM_EDGE_PX) {
          const bottomThreshold = window.innerHeight - AUTO_SCROLL_BOTTOM_EDGE_PX;
          const intensity = Math.min(
            1,
            Math.max(0.15, (e.clientY - bottomThreshold) / AUTO_SCROLL_BOTTOM_EDGE_PX),
          );
          scrollDeltaY = Math.round(6 + intensity * 12);
        }

        if (scrollDeltaY !== 0) {
          try {
            const mainEl = typeof document !== 'undefined' ? document.querySelector('main') : null;
            if (
              mainEl &&
              typeof mainEl.scrollBy === 'function' &&
              mainEl.scrollHeight > mainEl.clientHeight + 2
            ) {
              mainEl.scrollBy({ top: scrollDeltaY, behavior: 'auto' });
            }
            if (typeof window.scrollBy === 'function') {
              window.scrollBy({ top: scrollDeltaY, behavior: 'auto' });
            }
          } catch {
            // Ignore scrollBy errors in headless test environments
          }
        }
      }

      onHoverOutsideRef.current?.(activeId, e.clientX, e.clientY);

      // Hit-test non-dragged cards in the grid for live iPhone-widget slot gliding
      const now = Date.now();
      for (const [candidateId, el] of cardElementsRef.current.entries()) {
        if (candidateId === activeId) continue;
        const rect = el.getBoundingClientRect();
        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          const last = lastSwapRef.current;
          if (last && last.targetId === candidateId && now - last.at < SWAP_COOLDOWN_MS) {
            break;
          }
          const current = liveOrderRef.current ?? orderedIdsRef.current;
          const next = reorderDeckIds(current, activeId, candidateId);
          if (next !== current) {
            lastSwapRef.current = { targetId: candidateId, at: now };
            didSwapRef.current = true;
            liveOrderRef.current = next;
            effectiveIdsRef.current = next;
            setLiveOrderIds(next);
            triggerHaptic(8);
          }
          break;
        }
      }
    };

    const handlePointerEnd = (e: PointerEvent) => {
      clearLongPress();
      const activeId = draggingIdRef.current;
      const finalOrder = liveOrderRef.current;
      pendingRef.current = null;

      if (!activeId) return;

      const handledOutside = onDropOutsideRef.current?.(activeId, e.clientX, e.clientY) ?? false;
      onHoverOutsideRef.current?.(null, e.clientX, e.clientY);

      if (!handledOutside && finalOrder && didSwapRef.current) {
        orderedIdsRef.current = finalOrder;
        effectiveIdsRef.current = finalOrder;
        onReorderRef.current(finalOrder);
      }

      draggingIdRef.current = null;
      activeRef.current = false;
      liveOrderRef.current = null;
      lastSwapRef.current = null;
      didSwapRef.current = false;
      setDraggingId(null);
      setDragOverlay(null);
      setLiveOrderIds(null);
      // IMPORTANT: Do NOT set arrangeMode to false on pointerup!
      // Once in arrangeMode (via long-press or Reorder button), keep cards jiggling
      // like iOS widgets until the user explicitly taps Done (exitArrangeMode) or presses Escape.

      // Suppress the synthetic click event immediately following pointerup
      window.setTimeout(() => {
        wasDraggingRef.current = false;
      }, 90);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      clearLongPress();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [activateDrag, clearLongPress]);

  const handleCardPointerDown = useCallback(
    (deckId: string, e: React.PointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const target = e.target as HTMLElement | null;
      const fromHandle = Boolean(target?.closest('.widget-drag-handle'));

      // Never hijack clicks/presses on nested buttons, inputs, links, or stop-card-open controls unless it's the drag handle
      if (!fromHandle) {
        const interactiveAncestor = target?.closest(
          'button, a, input, select, textarea, [data-stop-card-open="true"]',
        );
        if (interactiveAncestor && interactiveAncestor !== e.currentTarget) {
          return;
        }
      }

      const rect = e.currentTarget.getBoundingClientRect();
      const pending: PendingPointerDrag = {
        deckId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        pointerType: e.pointerType,
        fromHandle,
      };
      pendingRef.current = pending;

      if (e.pointerType !== 'mouse' && !arrangeModeRef.current && !fromHandle) {
        clearLongPress();
        longPressTimerRef.current = window.setTimeout(() => {
          if (pendingRef.current?.deckId !== deckId) return;
          setArrangeMode(true);
          arrangeModeRef.current = true;
          triggerHaptic(12);
          activateDrag(pending, pending.startX, pending.startY);
        }, TOUCH_LONG_PRESS_MS);
      }
    },
    [enabled, activateDrag, clearLongPress],
  );

  const moveItemByOffset = useCallback(
    (id: string, offset: -1 | 1) => {
      if (!enabled) return;
      const current = effectiveIdsRef.current;
      const index = current.indexOf(id);
      if (index === -1) return;
      const targetIndex = index + offset;
      if (targetIndex < 0 || targetIndex >= current.length) return;
      const targetId = current[targetIndex];
      const next = reorderDeckIds(current, id, targetId);
      if (next !== current) {
        orderedIdsRef.current = next;
        effectiveIdsRef.current = next;
        if (liveOrderRef.current) {
          liveOrderRef.current = next;
          setLiveOrderIds(next);
        }
        triggerHaptic(10);
        onReorderRef.current(next);
      }
    },
    [enabled],
  );

  const getItemProps = useCallback(
    (id: string) => {
      const isActiveOrArrange = arrangeMode || draggingId === id;
      const style: React.CSSProperties | undefined = isActiveOrArrange
        ? ({
            touchAction: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
            WebkitTouchCallout: 'none',
          } as React.CSSProperties)
        : undefined;

      return {
        ref: registerCardRef(id),
        'data-deck-card-id': id,
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => handleCardPointerDown(id, e),
        style,
      };
    },
    [arrangeMode, draggingId, registerCardRef, handleCardPointerDown],
  );

  const shouldSuppressClick = useCallback(() => wasDraggingRef.current, []);

  return {
    arrangeMode,
    setArrangeMode,
    enterArrangeMode,
    exitArrangeMode,
    moveItemByOffset,
    getItemProps,
    draggingId,
    dragOverlay,
    liveOrderIds,
    registerCardRef,
    handleCardPointerDown,
    shouldSuppressClick,
  };
}
