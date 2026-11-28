import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearMemoryFallbackForTests,
  deletePagePreview,
  getCachedPagePreview,
  getNotebookLastPageId,
  loadPagePreview,
  readLastViewedMap,
  readPageViewport,
  recordPageViewed,
  savePagePreview,
  setNotebookLastPageId,
  writePageViewport,
} from './idbStore';

describe('SlopNotes Recycle Bin & Viewport Persistence Helpers', () => {
  beforeEach(() => {
    clearMemoryFallbackForTests();
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
    }
  });

  it('persists and deletes v2 page previews cleanly', async () => {
    await savePagePreview('pg_1', 'data:image/webp;base64,AAAA');
    expect(getCachedPagePreview('pg_1')).toBe('data:image/webp;base64,AAAA');
    expect(await loadPagePreview('pg_1')).toBe('data:image/webp;base64,AAAA');

    await deletePagePreview('pg_1');
    expect(getCachedPagePreview('pg_1')).toBeNull();
    expect(await loadPagePreview('pg_1')).toBeNull();
  });

  it('records last viewed timestamps, notebook last page, and viewport coordinates', () => {
    recordPageViewed('pg_a', 1000);
    recordPageViewed('pg_b', 2500);
    const map = readLastViewedMap();
    expect(map.pg_a).toBe(1000);
    expect(map.pg_b).toBe(2500);

    setNotebookLastPageId('nb_1', 'pg_b');
    expect(getNotebookLastPageId('nb_1')).toBe('pg_b');
    setNotebookLastPageId('nb_1', null);
    expect(getNotebookLastPageId('nb_1')).toBeNull();

    writePageViewport('pg_b', { tx: 40, ty: -420, scale: 1.25, worldX: 0, worldY: 396.8 });
    const vp = readPageViewport('pg_b');
    expect(vp).toEqual({ tx: 40, ty: -420, scale: 1.25, worldX: 0, worldY: 396.8 });
  });
});
