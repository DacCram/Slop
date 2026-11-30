import { describe, expect, it } from 'vitest';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import {
  buildSlopcards30CardPrompt,
  buildTasksImportPayloadFromPage,
  resolveSlopcardsDeckTarget,
} from './slopcardsBridge';

describe('SlopCards Bridge (Zero SRS Writes)', () => {
  const nb: NoteNotebook = {
    id: 'nb_ac116',
    title: 'AC116',
    courseCode: 'AC116',
    coverColor: '#2563eb',
    order: 0,
    createdAt: 1000,
    updatedAt: 'hlc1',
  };
  const sec: NoteSection = {
    id: 'sec_ch2',
    notebookId: 'nb_ac116',
    title: 'Chapter 2',
    color: '#3b82f6',
    order: 0,
    linkedDeckName: 'Accounting Equation',
    createdAt: 1000,
    updatedAt: 'hlc1',
  };
  const page: NotePage = {
    id: 'pg_1',
    notebookId: 'nb_ac116',
    sectionId: 'sec_ch2',
    title: 'Capital vs Revenue',
    order: 0,
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [
      {
        id: 'tb_1',
        x: 10,
        y: 10,
        width: 200,
        height: 40,
        text: 'Finish Seminar 1 Q2',
        fontFamily: 'sans',
        fontSize: 14,
        bold: false,
        italic: false,
        underline: false,
        color: '#000000',
        isChecklist: true,
        checked: false,
      },
    ],
    tables: [],
    images: [],
    printouts: [],
    tags: [{ id: 'tag_1', kind: 'todo', label: 'Revise IAS 1', x: 20, y: 20 }],
    audioClips: [],
    ocrText: '',
    versions: [],
    createdAt: 1000,
    updatedAt: 'hlc1',
    updatedWallMs: 1000,
  };

  it('targets matching SlopCards course deck and builds 30-card Gemini prompt with blank card_id', () => {
    const target = resolveSlopcardsDeckTarget(nb, sec, page);
    expect(target.courseCode).toBe('AC116');
    expect(target.deckName).toBe('AC116 - Accounting Equation');

    const prompt = buildSlopcards30CardPrompt({
      target,
      pageTitle: page.title,
      contentText: 'Assets = Capital + Liabilities',
    });
    expect(prompt).toContain('exactly 30 high-yield flashcards');
    expect(prompt).toContain('card_id,deck,front,back,tags,hidden');
    expect(prompt).toContain('Leave card_id BLANK');
  });

  it('exports To-Do tags and checklists in exact SlopCards /api/tasks/import shape', () => {
    const tasks = buildTasksImportPayloadFromPage(page, nb);
    expect(tasks.length).toBe(2);
    expect(tasks[0].space).toBe('uni');
    expect(tasks[0].source).toBe('blackboard');
    expect(tasks[0].sourceId).toContain('slopnotes_pg_1');
  });
});
