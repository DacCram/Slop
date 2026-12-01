// @vitest-environment jsdom
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { stripPagesForExport } from '../docs/pdfTaskWorkerClient';
import {
  DOWNLOAD_URL_TTL_MS,
  buildPdfFile,
  downloadFile,
  exportNotebookPdfFile,
  exportSvgFile,
  selectNotebookPages,
  slopcardsCsvFile,
} from './pageExportActions';

function makePage(overrides?: Partial<NotePage>): NotePage {
  return {
    id: 'pg_1',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Ratios: week 3',
    order: 0,
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [
      {
        id: 'tb_1',
        x: 60,
        y: 120,
        width: 220,
        height: 40,
        text: 'Gearing ratio',
        fontFamily: 'sans',
        fontSize: 15,
        bold: false,
        italic: false,
        underline: false,
        color: '#141413',
      },
    ],
    tables: [
      {
        id: 'tbl_1',
        x: 40,
        y: 300,
        width: 400,
        height: 120,
        colWidths: [200, 200],
        rows: [
          ['Term', 'Meaning'],
          ['Gearing', 'Debt / (Debt + Equity)'],
        ],
      } as NotePage['tables'][number],
    ],
    images: [],
    printouts: [],
    tags: [],
    audioClips: [],
    ocrText: '',
    versions: [],
    createdAt: 1,
    updatedAt: '1',
    updatedWallMs: 1,
    ...overrides,
  };
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  // jsdom's File has no arrayBuffer(); FileReader works everywhere.
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

describe('pageExportActions', () => {
  beforeEach(() => {
    clearMemoryFallbackForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('buildPdfFile returns a named application/pdf File of the vector export', async () => {
    const file = await buildPdfFile([makePage()], 'Ratios- week 3.pdf');
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('Ratios- week 3.pdf');
    expect(file.type).toBe('application/pdf');
    const bytes = await readFileBytes(file);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it('exportNotebookPdfFile skips deleted pages and names the file after the notebook', async () => {
    const pages = [
      makePage({ id: 'a' }),
      makePage({ id: 'b', deleted: true }),
      makePage({ id: 'c', notebookId: 'nb_other' }),
      makePage({ id: 'd' }),
    ];
    const nbPages = selectNotebookPages(pages, 'nb_1');
    expect(nbPages.map((p) => p.id)).toEqual(['a', 'd']);
    const file = await exportNotebookPdfFile(nbPages, 'AC113: Financial Accounting');
    expect(file.name).toBe('AC113- Financial Accounting.pdf');
    const doc = await PDFDocument.load(await readFileBytes(file));
    expect(doc.getPageCount()).toBe(2);

    const untitled = await exportNotebookPdfFile([makePage({ id: 'x' })], '');
    expect(untitled.name).toBe('Notebook.pdf');
  });

  it('exportSvgFile and slopcardsCsvFile produce typed, safely named files', async () => {
    const page = makePage();
    const svg = await exportSvgFile(page);
    expect(svg.name).toBe('Ratios- week 3.svg');
    expect(svg.type).toBe('image/svg+xml');
    const svgText = new TextDecoder().decode(await readFileBytes(svg));
    expect(svgText).toContain('<svg');
    expect(svgText).toContain('Gearing ratio');

    const notebook = { id: 'nb_1', title: 'AC113 Accounting' } as NoteNotebook;
    const section = { id: 'sec_1', title: 'Week 3: Ratios' } as NoteSection;
    const csv = await slopcardsCsvFile(page, notebook, section);
    expect(csv.name).toBe('AC113 - Week 3- Ratios.csv');
    expect(csv.type).toBe('text/csv;charset=utf-8');
    const csvText = new TextDecoder().decode(await readFileBytes(csv));
    expect(csvText).toContain('Gearing');
  });

  it('downloadFile clicks a hidden <a download> and revokes the URL after 60 s, not 2 s', () => {
    vi.useFakeTimers();
    const createUrl = vi.fn(() => 'blob:mock-url');
    const revokeUrl = vi.fn();
    const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    onTestFinished(() => {
      Object.assign(URL, original);
    });
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });

    const file = new File(['%PDF-1.7'], 'Notes.pdf', { type: 'application/pdf' });
    downloadFile(file);
    expect(createUrl).toHaveBeenCalledWith(file);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('Notes.pdf');
    expect(clicked[0].getAttribute('href')).toBe('blob:mock-url');
    expect(clicked[0].isConnected).toBe(false);

    vi.advanceTimersByTime(2_000);
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DOWNLOAD_URL_TTL_MS);
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-url');
  });

  it('stripPagesForExport drops version history and leaves pages without versions untouched', () => {
    const snap = {
      id: 'ver_1',
      createdAt: 1,
      label: 'v1',
      strokes: [],
      textBoxes: [],
      tables: [],
      tags: [],
    };
    const withVersions = makePage({ id: 'v', versions: [snap, snap] });
    const without = makePage({ id: 'w' });
    const out = stripPagesForExport([withVersions, without]);
    expect(out[0]).not.toBe(withVersions);
    expect(out[0].versions).toEqual([]);
    expect(out[0].textBoxes).toBe(withVersions.textBoxes);
    expect(withVersions.versions).toHaveLength(2);
    expect(out[1]).toBe(without);
  });
});
