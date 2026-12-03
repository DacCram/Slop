import { describe, expect, it } from 'vitest';
import {
  getDeviceLabel,
  resolveVisitPage,
  shouldRecordVisit,
  VISIT_MIN_INTERVAL_MS,
  visitTimesByPage,
} from './notebookVisit';
import { mergeRemoteChangesetWithDiff } from '../sync/notesSyncAdapter';
import type { NotebookVisit, NoteNotebook, NotePage, NotesDatabaseState } from './types';

const visit = (over: Partial<NotebookVisit> = {}): NotebookVisit => ({
  pageId: 'p1',
  tx: 24,
  ty: 76,
  scale: 1,
  worldX: 0,
  worldY: 0,
  at: 1_000_000,
  deviceId: 'dev_a',
  deviceLabel: 'iPad',
  ...over,
});

const nb = (over: Partial<NoteNotebook> = {}): NoteNotebook => ({
  id: 'nb1',
  title: 'Law',
  coverColor: '#000',
  order: 0,
  createdAt: 0,
  updatedAt: '0001',
  ...over,
});

describe('notebook visits (cross-device resume)', () => {
  it('records a new page, a new device, or a real move after the interval; not small scrolls', () => {
    const prev = visit();
    expect(shouldRecordVisit(undefined, prev)).toBe(true);
    expect(shouldRecordVisit(prev, visit({ pageId: 'p2', at: prev.at + 1 }))).toBe(true);
    expect(shouldRecordVisit(prev, visit({ deviceId: 'dev_b', at: prev.at + 1 }))).toBe(true);
    expect(shouldRecordVisit(prev, visit({ worldY: 40, at: prev.at + VISIT_MIN_INTERVAL_MS * 5 }))).toBe(false);
    expect(shouldRecordVisit(prev, visit({ worldY: 900, at: prev.at + 1000 }))).toBe(false);
    expect(shouldRecordVisit(prev, visit({ worldY: 900, at: prev.at + VISIT_MIN_INTERVAL_MS }))).toBe(true);
  });

  it('resolves the visited page only while it exists in that notebook', () => {
    const pages = [
      { id: 'p1', notebookId: 'nb1' },
      { id: 'p2', notebookId: 'nb1', deleted: true },
    ] as NotePage[];
    expect(resolveVisitPage(nb({ lastVisit: visit() }), pages)?.id).toBe('p1');
    expect(resolveVisitPage(nb({ lastVisit: visit({ pageId: 'p2' }) }), pages)).toBeUndefined();
    expect(resolveVisitPage(nb(), pages)).toBeUndefined();
  });

  it('maps visits to page times', () => {
    expect(visitTimesByPage([nb({ lastVisit: visit({ at: 5 }) }), nb({ id: 'nb2' })])).toEqual({ p1: 5 });
  });

  it('labels devices from the user agent', () => {
    expect(getDeviceLabel({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe('iPad');
    expect(getDeviceLabel({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe('Mac');
    expect(getDeviceLabel({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 })).toBe('Windows PC');
    expect(getDeviceLabel({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile', maxTouchPoints: 5 })).toBe('Android phone');
  });

  it('sync merge keeps the newest visit whichever side wins the notebook record', () => {
    const local: NotesDatabaseState = {
      notebooks: [nb({ updatedAt: '0005', title: 'Renamed here', lastVisit: visit({ at: 10 }) })],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    };
    // Remote is older (loses) but carries a newer visit from the PC.
    const older = nb({ updatedAt: '0003', lastVisit: visit({ at: 20, deviceId: 'dev_pc', pageId: 'p9' }) });
    const r1 = mergeRemoteChangesetWithDiff(local, {
      notebooks: [{ id: 'nb1', updatedAt: older.updatedAt, dataJson: JSON.stringify(older) }],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    });
    expect(r1.merged.notebooks[0].title).toBe('Renamed here');
    expect(r1.merged.notebooks[0].lastVisit?.pageId).toBe('p9');

    // Remote is newer (wins) but its visit is older: the local visit is kept.
    const newer = nb({ updatedAt: '0009', title: 'Remote title', lastVisit: visit({ at: 1 }) });
    const r2 = mergeRemoteChangesetWithDiff(local, {
      notebooks: [{ id: 'nb1', updatedAt: newer.updatedAt, dataJson: JSON.stringify(newer) }],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    });
    expect(r2.merged.notebooks[0].title).toBe('Remote title');
    expect(r2.merged.notebooks[0].lastVisit?.at).toBe(10);
  });
});
