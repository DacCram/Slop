import { describe, it, expect } from 'vitest';
import { parseInlineFormatting, parseCardBlocks } from './FormattedCardText';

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

  describe('Hostile card text and XSS resistance', () => {
    it('safely handles script tags and event handlers as plain text strings', () => {
      const hostile = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
      const parts = parseInlineFormatting(hostile);
      // parseInlineFormatting does not parse HTML tags; it returns parts as plain strings/React nodes
      expect(parts).toEqual([hostile]);
    });

    it('handles javascript: URLs without creating clickable links', () => {
      const hostile = '[Click here](javascript:alert(document.cookie))';
      const parts = parseInlineFormatting(hostile);
      // Inline parser does not convert markdown links into anchor elements
      expect(parts).toEqual([hostile]);
    });

    it('handles huge strings (50k characters) without catastrophic backtracking or timeout', () => {
      const start = performance.now();
      const hugeText = 'A'.repeat(25000) + '**bold middle**' + 'B'.repeat(25000);
      const parts = parseInlineFormatting(hugeText);
      const duration = performance.now() - start;
      expect(duration).toBeLessThan(500); // Sub-500ms
      expect(parts.length).toBe(3);
      expect((parts[1] as any).type).toBe('strong');
    });

    it('safely handles RTL and zero-width characters', () => {
      const rtlText = '\u200E\u202E**عربي**\u200B\uFEFF';
      const parts = parseInlineFormatting(rtlText);
      expect(parts.length).toBe(3);
      expect((parts[1] as any).type).toBe('strong');
    });

    it('safely handles unpaired surrogates without throwing', () => {
      const unpaired = 'Prefix \uD800 **surrogate** \uDFFF Suffix';
      expect(() => parseInlineFormatting(unpaired)).not.toThrow();
      const parts = parseInlineFormatting(unpaired);
      expect(parts.length).toBe(3);
    });
  });

  describe('Structured numbered list parsing', () => {
    it('correctly parses structured numbered lists with order and text preserved', () => {
      const listText = '1. Identify the contract\n2. Identify performance obligations\n3. Determine transaction price';
      const blocks = parseCardBlocks(listText, true);
      const numberedBlocks = blocks.filter((b) => b.type === 'numbered');
      expect(numberedBlocks.length).toBe(3);
      expect((numberedBlocks[0] as any).num).toBe('1');
      expect((numberedBlocks[0] as any).text).toBe('Identify the contract');
      expect((numberedBlocks[1] as any).num).toBe('2');
      expect((numberedBlocks[1] as any).text).toBe('Identify performance obligations');
      expect((numberedBlocks[2] as any).num).toBe('3');
      expect((numberedBlocks[2] as any).text).toBe('Determine transaction price');
    });
  });
});

