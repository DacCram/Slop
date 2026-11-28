import { describe, expect, it } from 'vitest';
import { reconstructOneNoteStructureFromOutline } from './onenoteImporter';
import { generateDeterministicSlopcardsCsv, resolveSlopcardsDeckTarget } from '../features/slopcardsBridge';
import type { NotePage } from '../data/types';

describe('OneNote Outline Importer & Deterministic Slopcards CSV', () => {
  it('reconstructs sections and per-page names from PDF outline hierarchy', () => {
    const pageTexts = [
      { pageNum: 1, strings: ['Cost behaviour slides'] },
      { pageNum: 2, strings: ['Cost behaviour continued'] },
      { pageNum: 3, strings: ['Seminar 1 answers'] },
    ];
    const parsed = reconstructOneNoteStructureFromOutline(
      'Test Notebook.pdf',
      [
        {
          title: 'Lectures',
          pageNum: 1,
          children: [{ title: 'Week 1 Costing', pageNum: 1 }],
        },
        {
          title: 'Seminars',
          pageNum: 3,
          children: [{ title: 'Seminar 1 Pack', pageNum: 3 }],
        },
      ],
      pageTexts,
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.sections.map((s) => s.name)).toEqual(['Lectures', 'Seminars']);
    expect(parsed!.sections[0].pages[0].title).toBe('Week 1 Costing');
    expect(parsed!.sections[0].pages[0].endPage).toBe(2);
    expect(parsed!.sections[1].pages[0].title).toBe('Seminar 1 Pack');
  });

  it('exports valid RFC-4180 CSV with blank card_id for Slopcards', () => {
    const page: NotePage = {
      id: 'pg1',
      notebookId: 'nb1',
      sectionId: 'sec1',
      title: 'Accounting Equation',
      order: 0,
      paperTemplate: 'lined',
      paperSize: 'continuous',
      paperOrientation: 'portrait',
      strokes: [],
      textBoxes: [
        {
          id: 'tb1',
          x: 40,
          y: 40,
          width: 300,
          height: 50,
          text: 'Assets = Capital + Liabilities',
          fontFamily: 'sans',
          fontSize: 15,
          bold: false,
          italic: false,
          underline: false,
          color: '#000',
        },
      ],
      tables: [],
      images: [],
      printouts: [],
      tags: [],
      audioClips: [],
      ocrText: '',
      versions: [],
      createdAt: 1,
      updatedAt: 'hlc1',
      updatedWallMs: 1,
    };
    const target = resolveSlopcardsDeckTarget(null, null, page);
    const csv = generateDeterministicSlopcardsCsv(target, page);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('card_id,deck,front,back,tags,hidden');
    expect(lines[1].startsWith(',')).toBe(true);
    expect(lines[1]).toContain('Assets');
    expect(lines[1]).toContain('Capital + Liabilities');
  });
});
