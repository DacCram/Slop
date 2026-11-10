// Tiny object pool + AABB helpers. Ported from Neon Dash src/logic/pool.js and collision.js (MIT).

export class Pool<T> {
  private free: T[] = [];
  created = 0;
  constructor(private factory: () => T, private reset: ((o: T) => void) | null = null, prefill = 0) {
    for (let i = 0; i < prefill; i++) this.free.push(this.make());
  }
  private make(): T {
    this.created++;
    return this.factory();
  }
  acquire(): T {
    return this.free.length ? (this.free.pop() as T) : this.make();
  }
  release(obj: T): void {
    if (this.reset) this.reset(obj);
    this.free.push(obj);
  }
}

/** Remove item i in O(1) by swapping in the last item (order not kept). */
export function swapRemove<T>(arr: T[], i: number): void {
  const last = arr.length - 1;
  if (i !== last) arr[i] = arr[last];
  arr.length = last;
}

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}
export const makeBox = (): Box => ({ minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 });

export function overlaps(a: Box, b: Box): boolean {
  return (
    a.minX < b.maxX && a.maxX > b.minX &&
    a.minY < b.maxY && a.maxY > b.minY &&
    a.minZ < b.maxZ && a.maxZ > b.minZ
  );
}
