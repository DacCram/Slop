import { describe, expect, it } from 'vitest';
import {
  cardsToAnkiTSV,
  cardsToCSV,
  deckNameFromFile,
  detectDelimiter,
  formatNumberedList,
  hasUnclosedQuote,
  isHeaderRow,
  parseCSV,
  parseFlashcards,
  parseCourseAndDeckName,
  parsePastedText,
} from './csv';
import { DEMO_DECK_CSV } from '../data/demoDeck';

describe('parseCSV (RFC 4180)', () => {
  it('handles commas inside quotes', () => {
    const rows = parseCSV('What is accounting?,"A process of recording, analysing and summarising transactions of an entity."');
    expect(rows).toEqual([['What is accounting?', 'A process of recording, analysing and summarising transactions of an entity.']]);
  });

  it('handles escaped quotes', () => {
    expect(parseCSV('a,"He said ""hi"""')).toEqual([['a', 'He said "hi"']]);
  });

  it('handles multiline quoted fields and CRLF', () => {
    const rows = parseCSV('Q1,"line 1\r\nline 2"\r\nQ2,A2\r\n');
    expect(rows).toEqual([
      ['Q1', 'line 1\r\nline 2'],
      ['Q2', 'A2'],
    ]);
  });

  it('handles lone CR line endings, BOM and empty fields', () => {
    expect(parseCSV('\uFEFFa,b\rc,')).toEqual([
      ['a', 'b'],
      ['c', ''],
    ]);
  });

  it('supports tab delimiters', () => {
    expect(parseCSV('term\tdef, with comma', '\t')).toEqual([['term', 'def, with comma']]);
  });
});

describe('detectDelimiter', () => {
  it('detects comma for Gemini exports', () => {
    expect(detectDelimiter('Q,"A, b"\nQ2,A2')).toBe(',');
  });
  it('detects tab for Quizlet/Anki exports', () => {
    expect(detectDelimiter('Term\tDefinition, with comma\nT2\tD2')).toBe('\t');
  });
});

describe('header detection', () => {
  it.each([
    [['Front', 'Back']],
    [['Question', 'Answer']],
    [['term', 'definition']],
    [[' FRONT: ', 'back']],
  ])('treats %j as header', (row) => expect(isHeaderRow(row)).toBe(true));

  it('treats real cards as data', () => {
    expect(isHeaderRow(['What is accounting?', 'A process...'])).toBe(false);
  });

  it('skips header rows when parsing', () => {
    const r = parseFlashcards('Front,Back\nQ1,A1\nQ2,A2');
    expect(r.headerDetected).toBe(true);
    expect(r.cards).toHaveLength(2);
    expect(r.cards[0]).toEqual({ front: 'Q1', back: 'A1', tags: [] });
  });

  it('keeps row 1 as a card when there is no header', () => {
    const r = parseFlashcards('Q1,A1\nQ2,A2');
    expect(r.headerDetected).toBe(false);
    expect(r.cards).toHaveLength(2);
  });

  it('honours forced header mode', () => {
    expect(parseFlashcards('Q1,A1\nQ2,A2', { header: 'yes' }).cards).toHaveLength(1);
    expect(parseFlashcards('Front,Back\nQ2,A2', { header: 'no' }).cards).toHaveLength(2);
  });
});

describe('parseFlashcards', () => {
  it('parses the 50-card demo deck including multiline + escaped quotes', () => {
    const r = parseFlashcards(DEMO_DECK_CSV);
    expect(r.cards).toHaveLength(50);
    expect(r.skipped).toBe(0);
    expect(r.cards[25].back).toContain('\n• Investing activities');
    expect(r.cards[30].back).toContain('"net book value"');
  });

  it('skips rows missing a front or back and blank lines', () => {
    const r = parseFlashcards('Q1,A1\n\nQ2,\n,A3\nQ4,A4');
    expect(r.cards.map((c) => c.front)).toEqual(['Q1', 'Q4']);
    expect(r.skipped).toBe(2);
  });

  it('re-joins unquoted commas when the file is 2-column', () => {
    const r = parseFlashcards('Q1,A1\nQ2,A2\nQ3,one, two and three');
    expect(r.cards[2].back).toBe('one, two and three');
  });

  it('reads a tags column in 3-column files', () => {
    const r = parseFlashcards('Q1\tA1\tch1 ratios\nQ2\tA2\tch2');
    expect(r.cards[0].tags).toEqual(['ch1', 'ratios']);
  });

  it('ignores Anki file directives', () => {
    const r = parseFlashcards('#separator:tab\n#html:true\nQ1\tA1');
    expect(r.cards).toEqual([{ front: 'Q1', back: 'A1', tags: [] }]);
  });
});

describe('deckNameFromFile', () => {
  it.each([
    ['flashcards.csv', 'Flashcards'],
    ['gemini_notebook-accounting basics.csv', 'Gemini Notebook Accounting Basics'],
    ['C:\\fakepath\\IFRS_notes.txt', 'IFRS Notes'],
    ['.csv', 'Imported Deck'],
  ])('%s -> %s', (input, expected) => expect(deckNameFromFile(input)).toBe(expected));
});

describe('parsePastedText', () => {
  it('parses Gemini comma-separated paste with quotes and commas', () => {
    const text = `What is accounting?,"A process of recording, analysing and summarising transactions."
Who are the primary users?,"Existing and potential investors, lenders, and creditors."`;
    const res = parsePastedText(text);
    expect(res.cards).toHaveLength(2);
    expect(res.detectedDelimiter).toBe(',');
    expect(res.cards[0].front).toBe('What is accounting?');
    expect(res.cards[0].back).toBe('A process of recording, analysing and summarising transactions.');
  });

  it('parses Tab-separated (Quizlet / Anki) paste', () => {
    const text = "Term 1\tDef 1\nTerm 2\tDef 2";
    const res = parsePastedText(text);
    expect(res.cards).toHaveLength(2);
    expect(res.detectedDelimiter).toBe('\t');
    expect(res.cards[0]).toEqual({ front: 'Term 1', back: 'Def 1', tags: [] });
  });

  it('auto-detects and discards header row', () => {
    const text = `Front,Back\nQuestion 1,Answer 1\nQuestion 2,Answer 2`;
    const res = parsePastedText(text);
    expect(res.hasHeader).toBe(true);
    expect(res.cards).toHaveLength(2);
    expect(res.cards[0].front).toBe('Question 1');
  });

  it('supports swapping front and back', () => {
    const text = `English Word,French Translation\nHello,Bonjour\nGoodbye,Au revoir`;
    const res = parsePastedText(text, { swapFrontBack: true });
    expect(res.cards[0].front).toBe('Bonjour');
    expect(res.cards[0].back).toBe('Hello');
  });

  it('handles warnings for skipped single-column rows', () => {
    const text = `Q1,A1\nInvalidRowWithoutDelimiter\nQ2,A2`;
    const res = parsePastedText(text);
    expect(res.cards).toHaveLength(2);
    expect(res.skipped).toBe(1);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('only 1 column');
  });

  it('handles pipe delimiter paste', () => {
    const text = "Asset | Something with economic value\nLiability | An obligation";
    const res = parsePastedText(text);
    expect(res.cards).toHaveLength(2);
    expect(res.detectedDelimiter).toBe('|');
    expect(res.cards[0].front).toBe('Asset');
    expect(res.cards[0].back).toBe('Something with economic value');
  });
});

describe('parseCourseAndDeckName', () => {
  it('extracts course folder from subfolder path', () => {
    expect(parseCourseAndDeckName('AC116/flashcards.csv')).toEqual({
      courseFolder: 'AC116',
      deckName: 'Flashcards',
    });
    expect(parseCourseAndDeckName('Commercial Law\\Topic 1 - Contracts.csv')).toEqual({
      courseFolder: 'Commercial Law',
      deckName: 'Topic 1 Contracts',
    });
  });

  it('extracts course folder from filename prefix', () => {
    expect(parseCourseAndDeckName('AC116 - Financial Accounting.csv')).toEqual({
      courseFolder: 'AC116',
      deckName: 'Financial Accounting',
    });
    expect(parseCourseAndDeckName('CS101 - Algorithms and Data Structures.csv')).toEqual({
      courseFolder: 'CS101',
      deckName: 'Algorithms And Data Structures',
    });
  });

  it('falls back to deck name when no folder prefix exists', () => {
    expect(parseCourseAndDeckName('flashcards.csv')).toEqual({
      deckName: 'Flashcards',
    });
    expect(parseCourseAndDeckName('Accounting Basics.csv')).toEqual({
      deckName: 'Accounting Basics',
    });
  });
});

describe('export utilities', () => {
  it('exports cards to standard 2-column CSV', () => {
    const cards = [
      { front: 'Capital expenditure', back: 'Spending on non-current assets' },
      { front: 'Revenue expenditure, with comma', back: 'Everyday costs "incurred"' },
    ];
    const csv = cardsToCSV(cards);
    expect(csv).toContain('Capital expenditure,Spending on non-current assets');
    expect(csv).toContain('"Revenue expenditure, with comma","Everyday costs ""incurred"""');

    const reparsed = parseFlashcards(csv);
    expect(reparsed.cards).toHaveLength(2);
    expect(reparsed.cards[1].front).toBe('Revenue expenditure, with comma');
    expect(reparsed.cards[1].back).toBe('Everyday costs "incurred"');
  });

  it('exports cards to Anki TSV with directives', () => {
    const cards = [
      { front: 'Front', back: 'Back with\nnewline', tags: ['finance', 'basics'] },
    ];
    const tsv = cardsToAnkiTSV(cards);
    expect(tsv).toContain('#separator:tab');
    expect(tsv).toContain('#html:true');
    expect(tsv).toContain('#tags column:3');
    expect(tsv).toContain('Front\tBack with<br>newline\tfinance basics');
  });
});

describe('formatNumberedList & Multiline Preservation', () => {
  it('formats inline comma-separated numbered lists into separate lines', () => {
    const raw =
      '1. Integrity, 2. Objectivity, 3. Professional Competence and Due Care, 4. Confidentiality, and 5. Professional Behaviour.';
    const formatted = formatNumberedList(raw);
    expect(formatted).toBe(
      '1. Integrity\n2. Objectivity\n3. Professional Competence and Due Care\n4. Confidentiality\n5. Professional Behaviour.',
    );
  });

  it('formats numbered lists with introductory text and colons', () => {
    const raw =
      'The 5 fundamental principles are: 1. Integrity, 2. Objectivity, 3. Professional Competence, 4. Confidentiality, and 5. Professional Behaviour.';
    const formatted = formatNumberedList(raw);
    expect(formatted).toBe(
      'The 5 fundamental principles are:\n1. Integrity\n2. Objectivity\n3. Professional Competence\n4. Confidentiality\n5. Professional Behaviour.',
    );
  });

  it('preserves raw multiline lists without collapsing newlines', () => {
    const raw = '1. Integrity\n2. Objectivity\n3. Professional Competence';
    const formatted = formatNumberedList(raw);
    expect(formatted).toBe('1. Integrity\n2. Objectivity\n3. Professional Competence');
  });

  it('preserves bulleted lists with newlines', () => {
    const raw =
      'Cash inflows and outflows during a period, classified into:\n• Operating activities\n• Investing activities\n• Financing activities';
    const formatted = formatNumberedList(raw);
    expect(formatted).toBe(
      'Cash inflows and outflows during a period, classified into:\n• Operating activities\n• Investing activities\n• Financing activities',
    );
  });

  it('does not format normal decimals like 2.5 million', () => {
    const raw = 'The company reported 2.5 million in revenue and 1.2 million in profit.';
    expect(formatNumberedList(raw)).toBe(raw);
  });
});

describe('Import Integrity & Malformed Line Detection', () => {
  it('detects unclosed quotes', () => {
    expect(hasUnclosedQuote('What is accounting?,"A process of recording')).toBe(true);
    expect(hasUnclosedQuote('What is accounting?,"A process of recording"')).toBe(false);
    expect(hasUnclosedQuote('Asset,"Cost less ""depreciation""."')).toBe(false);
  });

  it('records malformed rows and warns with exact row numbers and reasons', () => {
    const malformedCsv = `What is GAAP?,Generally Accepted Accounting Principles\nThis line has no separator at all\nAnother term,\n,Missing front term`;
    const res = parseFlashcards(malformedCsv);
    expect(res.cards).toHaveLength(1);
    expect(res.skipped).toBe(3);
    expect(res.malformedRows).toHaveLength(3);
    expect(res.malformedRows[0].rowNumber).toBe(2);
    expect(res.malformedRows[0].reason).toContain('Only 1 column found');
    expect(res.malformedRows[1].rowNumber).toBe(3);
    expect(res.malformedRows[1].reason).toContain('Back / Answer text is empty');
    expect(res.malformedRows[2].rowNumber).toBe(4);
    expect(res.malformedRows[2].reason).toContain('Front / Question text is empty');
  });

  it('guarantees 50 of 50 cards parsed with 0 skipped on clean 50-card CSV', () => {
    const res = parseFlashcards(DEMO_DECK_CSV);
    expect(res.totalCardRows).toBe(50);
    expect(res.cards).toHaveLength(50);
    expect(res.skipped).toBe(0);
    expect(res.malformedRows).toHaveLength(0);
  });
});

