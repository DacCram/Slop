import { describe, it, expect } from 'vitest';
import { parseInlineFormatting } from './FormattedCardText';

describe('FormattedCardText inline parser', () => {
  it('parses bold text correctly', () => {
    const parts = parseInlineFormatting('Hello **world**!');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('strong');
  });

  it('parses italic text correctly', () => {
    const parts = parseInlineFormatting('Here is *important* detail');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('em');
  });

  it('parses inline code correctly', () => {
    const parts = parseInlineFormatting('Use `console.log()` here');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('code');
  });

  it('parses bold italic correctly', () => {
    const parts = parseInlineFormatting('This is ***crucial*** note');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('strong');
  });

  it('parses strikethrough correctly', () => {
    const parts = parseInlineFormatting('Old ~~deprecated~~ method');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('del');
  });

  it('parses highlight correctly', () => {
    const parts = parseInlineFormatting('This is ==vital== information');
    expect(parts.length).toBe(3);
    expect((parts[1] as any).type).toBe('mark');
  });

  it('handles bold text containing colons inside or outside', () => {
    const partsInside = parseInlineFormatting('**Definition:** Comparability is...');
    expect(partsInside.length).toBe(3);
    expect((partsInside[1] as any).type).toBe('strong');

    const partsOutside = parseInlineFormatting('**Definition**: Comparability is...');
    expect(partsOutside.length).toBe(3);
    expect((partsOutside[1] as any).type).toBe('strong');
  });
});
