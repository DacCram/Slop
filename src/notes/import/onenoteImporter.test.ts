import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildImportedEntitiesForSections,
  reconstructOneNoteStructureFromPages,
} from './onenoteImporter';

describe('OneNote PDF Export Importer', () => {
  it('reconstructs Notebook -> Sections -> Pages with contiguous page ranges', () => {
    const parsed = reconstructOneNoteStructureFromPages('Law and Businesss.pdf', [
      {
        pageNum: 1,
        strings: ['Week 1 Lecture', 'Monday, 28 September 2026', '14:28', 'Lectures Page 1'],
      },
      {
        pageNum: 2,
        strings: ['Slide 2 continuation', 'Lectures Page 2'],
      },
      {
        pageNum: 3,
        strings: ['Seminar Question Pack', 'Tuesday, 13 October 2026', '16:03', 'Seminars Page 3'],
      },
    ]);

    expect(parsed.notebookTitle).toBe('Law and Businesss');
    expect(parsed.sections.map((s) => s.name)).toEqual(['Lectures', 'Seminars']);
    expect(parsed.sections[0].pages[0].title).toBe('Week 1 Lecture');
    expect(parsed.sections[0].pages[0].startPage).toBe(1);
    expect(parsed.sections[0].pages[0].endPage).toBe(2);
    expect(parsed.sections[1].pages[0].startPage).toBe(3);

    let seq = 0;
    const trial = buildImportedEntitiesForSections({
      parsed,
      sectionNamesToImport: ['Lectures'],
      blobId: 'blob_1',
      pdfFileName: 'Law and Businesss.pdf',
      hlc: () => `hlc_${++seq}`,
    });
    expect(trial.sections.length).toBe(1);
    expect(trial.pages.length).toBe(1);
    expect(trial.pages[0].printouts[0].pageRange).toEqual([1, 2]);
  });

  it('parses the real Law and Businesss.pdf export from C:\\Users\\pande\\Documents when present', async () => {
    const realPath = 'C:/Users/pande/Documents/Law and Businesss.pdf';
    if (!fs.existsSync(realPath)) return;

    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const data = new Uint8Array(fs.readFileSync(realPath));
    const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
    const pageTexts: Array<{ pageNum: number; strings: string[] }> = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      pageTexts.push({
        pageNum: i,
        strings: tc.items.map((it) => ('str' in it ? it.str : '')).filter(Boolean),
      });
    }
    const parsed = reconstructOneNoteStructureFromPages('Law and Businesss.pdf', pageTexts);
    expect(parsed.totalPdfPages).toBe(69);
    expect(parsed.sections.map((s) => s.name)).toContain('Lectures');
    expect(parsed.sections.map((s) => s.name)).toContain('Seminars');
    expect(parsed.sections.map((s) => s.name)).toContain('New Section 1');
  }, 15000);
});
