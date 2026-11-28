import { computeStrokeBBox } from './geometry';
import type { BBox, InkStroke } from './types';

const CELL_SIZE = 256;
const MAX_CELL_SPAN = 16;

function safeStrokeBBox(stroke: InkStroke): BBox {
  const b = stroke.bbox;
  if (
    b &&
    Number.isFinite(b.minX) &&
    Number.isFinite(b.minY) &&
    Number.isFinite(b.maxX) &&
    Number.isFinite(b.maxY)
  ) {
    return b;
  }
  return computeStrokeBBox(Array.isArray(stroke.points) ? stroke.points : [], Math.max(4, stroke.size || 2));
}

function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/**
 * Flat 256px-cell spatial grid for O(1)-ish viewport rendering and eraser hit-testing.
 * Oversized or degenerate strokes go into a separate bucket to bound cell fan-out.
 */
export class StrokeSpatialIndex {
  private cells = new Map<string, InkStroke[]>();
  private oversized: InkStroke[] = [];
  private byId = new Map<string, InkStroke>();
  private orderMap = new WeakMap<InkStroke, number>();
  private nextOrder = 0;

  build(strokes: readonly InkStroke[]): void {
    this.cells.clear();
    this.oversized = [];
    this.byId.clear();
    this.orderMap = new WeakMap<InkStroke, number>();
    this.nextOrder = 0;
    for (const s of strokes) {
      this.add(s);
    }
  }

  add(stroke: InkStroke): void {
    if (this.byId.has(stroke.id)) {
      this.removeById(stroke.id);
    }
    this.byId.set(stroke.id, stroke);
    if (!this.orderMap.has(stroke)) {
      this.orderMap.set(stroke, this.nextOrder++);
    }
    const b = safeStrokeBBox(stroke);
    const minCx = Math.floor(b.minX / CELL_SIZE);
    const maxCx = Math.floor(b.maxX / CELL_SIZE);
    const minCy = Math.floor(b.minY / CELL_SIZE);
    const maxCy = Math.floor(b.maxY / CELL_SIZE);
    if (
      !Number.isFinite(minCx) ||
      !Number.isFinite(maxCx) ||
      !Number.isFinite(minCy) ||
      !Number.isFinite(maxCy) ||
      maxCx - minCx > MAX_CELL_SPAN ||
      maxCy - minCy > MAX_CELL_SPAN
    ) {
      this.oversized.push(stroke);
      return;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = cellKey(cx, cy);
        const bucket = this.cells.get(key);
        if (bucket) bucket.push(stroke);
        else this.cells.set(key, [stroke]);
      }
    }
  }

  removeById(id: string): void {
    const existing = this.byId.get(id);
    if (!existing) return;
    this.byId.delete(id);
    this.removeInstance(existing, id);
  }

  remove(stroke: InkStroke): void {
    if (this.byId.has(stroke.id)) {
      this.removeById(stroke.id);
      return;
    }
    this.removeInstance(stroke, stroke.id);
  }

  private removeInstance(stroke: InkStroke, id: string): void {
    const b = safeStrokeBBox(stroke);
    const minCx = Math.floor(b.minX / CELL_SIZE);
    const maxCx = Math.floor(b.maxX / CELL_SIZE);
    const minCy = Math.floor(b.minY / CELL_SIZE);
    const maxCy = Math.floor(b.maxY / CELL_SIZE);
    if (
      !Number.isFinite(minCx) ||
      !Number.isFinite(maxCx) ||
      !Number.isFinite(minCy) ||
      !Number.isFinite(maxCy) ||
      maxCx - minCx > MAX_CELL_SPAN ||
      maxCy - minCy > MAX_CELL_SPAN
    ) {
      for (let i = this.oversized.length - 1; i >= 0; i--) {
        if (this.oversized[i] === stroke || this.oversized[i].id === id) {
          this.oversized.splice(i, 1);
        }
      }
      return;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = cellKey(cx, cy);
        const bucket = this.cells.get(key);
        if (!bucket) continue;
        for (let i = bucket.length - 1; i >= 0; i--) {
          if (bucket[i] === stroke || bucket[i].id === id) {
            bucket.splice(i, 1);
          }
        }
        if (bucket.length === 0) this.cells.delete(key);
      }
    }
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): InkStroke[] {
    const seen = new Set<InkStroke>();
    const minCx = Math.floor(minX / CELL_SIZE);
    const maxCx = Math.floor(maxX / CELL_SIZE);
    const minCy = Math.floor(minY / CELL_SIZE);
    const maxCy = Math.floor(maxY / CELL_SIZE);

    if (
      Number.isFinite(minCx) &&
      Number.isFinite(maxCx) &&
      Number.isFinite(minCy) &&
      Number.isFinite(maxCy) &&
      (maxCx - minCx + 1) * (maxCy - minCy + 1) <= 1024
    ) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const bucket = this.cells.get(cellKey(cx, cy));
          if (!bucket) continue;
          for (const s of bucket) {
            const b = safeStrokeBBox(s);
            if (b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY) {
              seen.add(s);
            }
          }
        }
      }
    } else {
      for (const bucket of this.cells.values()) {
        for (const s of bucket) {
          const b = safeStrokeBBox(s);
          if (b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY) {
            seen.add(s);
          }
        }
      }
    }

    for (const s of this.oversized) {
      const b = safeStrokeBBox(s);
      if (b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY) {
        seen.add(s);
      }
    }

    return Array.from(seen);
  }

  queryRectOrdered(minX: number, minY: number, maxX: number, maxY: number): InkStroke[] {
    const list = this.queryRect(minX, minY, maxX, maxY);
    list.sort((a, b) => (this.orderMap.get(a) ?? 0) - (this.orderMap.get(b) ?? 0));
    return list;
  }
}
