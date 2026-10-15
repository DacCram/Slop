import { describe, it, expect } from 'vitest';
import {
  splitInlineNumberedList,
  parseCardBlocks,
  hasStructuredCardFormatting,
} from './cardContentFormatter';

describe('cardContentFormatter - Smart List Detection & Structured Card Formatting', () => {
  it('splits inline sequential numbered lists (1. ... 2. ... 3. ... 4. ... 5. ...) into separate numbered blocks', () => {
    const input =
      '1. Helps devote attention to important audit areas. 2. Identifies potential problems early. 3. Ensures the audit is properly organised and managed. 4. Assists in assigning work to team members. 5. Facilitates direction, supervision, and review.';

    const split = splitInlineNumberedList(input);
    expect(split).not.toBeNull();
    expect(split?.items).toHaveLength(5);
    expect(split?.items[0]).toEqual({
      num: '1',
      text: 'Helps devote attention to important audit areas.',
    });
    expect(split?.items[1]).toEqual({
      num: '2',
      text: 'Identifies potential problems early.',
    });
    expect(split?.items[4]).toEqual({
      num: '5',
      text: 'Facilitates direction, supervision, and review.',
    });

    const blocks = parseCardBlocks(input, true);
    const numberedBlocks = blocks.filter((b) => b.type === 'numbered');
    expect(numberedBlocks).toHaveLength(5);
    expect(hasStructuredCardFormatting(input)).toBe(true);
  });

  it('supports inline parenthesized numbered lists like 1) ... 2) ... and (1) ... (2) ... with optional prefix', () => {
    const inputParen = 'Three main elements: 1) Control environment 2) Risk assessment process 3) Information system';
    const blocks1 = parseCardBlocks(inputParen, true);
    expect(blocks1[0]).toEqual({ type: 'p', text: 'Three main elements:' });
    expect(blocks1.filter((b) => b.type === 'numbered')).toHaveLength(3);

    const inputWrapped = '(1) Relevance (2) Faithful representation (3) Comparability';
    const blocks2 = parseCardBlocks(inputWrapped, true);
    expect(blocks2.filter((b) => b.type === 'numbered')).toHaveLength(3);
  });

  it('never falsely splits currency decimals (£1,200.50), dates, or accounting standards (IAS 1.15, ISA (UK) 315)', () => {
    const proseWithNumbers =
      'Under IAS 1.15 and ISA (UK) 315, the entity recognised £1,200.50 on 12.04.2026 and compared IAS 1. Presentation with IAS 2. Inventories.';

    expect(splitInlineNumberedList(proseWithNumbers)).toBeNull();
    const blocks = parseCardBlocks(proseWithNumbers, true);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({ type: 'p', text: proseWithNumbers });
  });

  it('preserves decimals and statutory citations inside genuine inline numbered list items', () => {
    const mixed =
      '1. Under IAS 1.15, recognise £1,200.50 immediately. 2. Under ISA (UK) 315, assess inherent risk at 2.5%.';
    const blocks = parseCardBlocks(mixed, true);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({
      type: 'numbered',
      num: '1',
      text: 'Under IAS 1.15, recognise £1,200.50 immediately.',
      indent: 0,
    });
    expect(blocks[1]).toEqual({
      type: 'numbered',
      num: '2',
      text: 'Under ISA (UK) 315, assess inherent risk at 2.5%.',
      indent: 0,
    });
  });

  it('converts 3 or more newline-separated un-numbered lines into structured bullet list items', () => {
    const multiLineUnnumbered = [
      'Characteristics of the engagement',
      'Reporting objectives and timing of the audit',
      'Significant factors directing the engagement team',
      'Results of preliminary engagement activities',
      'Nature, timing, and extent of resources necessary',
    ].join('\n');

    expect(hasStructuredCardFormatting(multiLineUnnumbered)).toBe(true);
    const blocks = parseCardBlocks(multiLineUnnumbered, true);
    const bullets = blocks.filter((b) => b.type === 'bullet');
    expect(bullets).toHaveLength(5);
    expect(bullets[0]).toEqual({
      type: 'bullet',
      text: 'Characteristics of the engagement',
      indent: 0,
    });
  });
});
