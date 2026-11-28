/**
 * src/lib/deckOrder.ts
 * Persistent custom deck ordering (for iPhone-widget-style drag reordering).
 * Uses Repository settings (`recall.deck_order.v1`) and integrates with synced Folder.settings.deckOrder.
 */
import type { Deck, Folder } from '../types';
import { getRepository } from './repo';

export const DECK_ORDER_STORAGE_KEY = 'recall.deck_order.v1';
export const DECK_ORDER_CHANGED_EVENT = 'recall:deck-order-changed';

export function getDeckOrderScopeKey(folderId?: string | null): string {
  return folderId ? `folder:${folderId}` : 'all';
}

function loadOrderMap(): Record<string, string[]> {
  const raw = getRepository().getSetting(DECK_ORDER_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function loadDeckOrder(scopeKey: string): string[] {
  const map = loadOrderMap();
  const list = map[scopeKey];
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
}

export function saveDeckOrder(scopeKey: string, deckIds: string[]): void {
  const map = loadOrderMap();
  const next = { ...map, [scopeKey]: deckIds };
  getRepository().setSetting(DECK_ORDER_STORAGE_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DECK_ORDER_CHANGED_EVENT, { detail: { scopeKey } }));
  }
}

/**
 * Resolves the effective custom order for a folder or 'all' view.
 * Prefers synced `folder.settings.deckOrder` if present, falling back to local repository order.
 */
export function resolveEffectiveDeckOrder(folder?: Folder | null): string[] {
  const folderOrder = folder?.settings?.deckOrder;
  const localOrder = loadDeckOrder(getDeckOrderScopeKey(folder?.id));
  if (Array.isArray(folderOrder) && folderOrder.length > 0) {
    return folderOrder;
  }
  return localOrder;
}

/**
 * Moves `draggedId` into `targetId`'s position in `currentIds`, shifting intermediate items cleanly.
 */
export function reorderDeckIds(currentIds: string[], draggedId: string, targetId: string): string[] {
  if (draggedId === targetId) return currentIds;
  const fromIdx = currentIds.indexOf(draggedId);
  const toIdx = currentIds.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return currentIds;
  const next = [...currentIds];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Orders decks according to `customOrder` (first) and appends any unranked decks using `fallbackSort`.
 */
export function sortDecksWithCustomOrder(
  decks: Deck[],
  customOrder?: string[],
  fallbackSort: (a: Deck, b: Deck) => number = (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0),
): Deck[] {
  if (!customOrder || customOrder.length === 0) {
    return [...decks].sort(fallbackSort);
  }
  const rank = new Map<string, number>();
  customOrder.forEach((id, idx) => rank.set(id, idx));

  const ranked: Deck[] = [];
  const unranked: Deck[] = [];
  for (const deck of decks) {
    if (rank.has(deck.id)) ranked.push(deck);
    else unranked.push(deck);
  }

  ranked.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  unranked.sort(fallbackSort);
  return [...ranked, ...unranked];
}
