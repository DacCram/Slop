import { describe, expect, it, vi } from 'vitest';
import {
  PrintoutTileCache,
  clearTileRenderQueues,
  enqueueTileRender,
} from './printoutTileCache';

function makeMockBitmap(width: number, height: number) {
  return {
    width,
    height,
    close: vi.fn(),
  } as unknown as ImageBitmap;
}

describe('PrintoutTileCache & priority render queue', () => {
  it('evicts least-recently-used tiles and closes ImageBitmap when over byte budget', () => {
    // 1 MB budget (setBudgetBytes clamps min to 1 MB)
    const cache = new PrintoutTileCache(1024 * 1024);
    // Each 512x512 RGBA tile is 1,048,576 bytes (1 MB)
    const bmp1 = makeMockBitmap(512, 512);
    const bmp2 = makeMockBitmap(512, 512);

    cache.setTile('docA:p0:base:0', bmp1, 512, 512);
    expect(cache.getStats().count).toBe(1);
    expect(cache.getTile('docA:p0:base:0')).not.toBeNull();

    // Adding a second 1MB tile exceeds 1MB budget -> evicts bmp1 and calls close()
    cache.setTile('docA:p1:base:0', bmp2, 512, 512);
    expect(cache.getStats().count).toBe(1);
    expect((bmp1.close as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
    expect(cache.getTile('docA:p0:base:0')).toBeNull();
    expect(cache.getTile('docA:p1:base:0')).not.toBeNull();
  });

  it('evictPagesOutside purges distant pages while preserving nearby ones', () => {
    const cache = new PrintoutTileCache(16 * 1024 * 1024);
    const bmp0 = makeMockBitmap(100, 100);
    const bmp3 = makeMockBitmap(100, 100);
    const bmp10 = makeMockBitmap(100, 100);

    cache.setTile('docB:p0:base:0', bmp0, 100, 100);
    cache.setTile('docB:p3:base:0', bmp3, 100, 100);
    cache.setTile('docB:p10:base:0', bmp10, 100, 100);

    cache.evictPagesOutside('docB', 2, 5);
    expect(cache.getTile('docB:p0:base:0')).toBeNull();
    expect(cache.getTile('docB:p3:base:0')).not.toBeNull();
    expect(cache.getTile('docB:p10:base:0')).toBeNull();
    expect((bmp0.close as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
    expect((bmp10.close as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });

  it('runs visible priority jobs ahead of preload jobs', async () => {
    clearTileRenderQueues();
    const order: string[] = [];

    const pPreload = enqueueTileRender({
      key: 'q:preload',
      priority: 'preload',
      task: async () => {
        order.push('preload');
      },
    });
    const pVisible = enqueueTileRender({
      key: 'q:visible',
      priority: 'visible',
      task: async () => {
        order.push('visible');
      },
    });

    await Promise.all([pPreload, pVisible]);
    expect(order[0]).toBe('visible');
    expect(order).toContain('preload');
  });
});
