/**
 * src/lib/cardContentFormatter.ts
 *
 * Dedicated smart card content parser for Recall study modes and card renderers:
 * 1. Inline & multi-line sequential numbered lists (`1. ... 2. ... 3. ...`, `1) ... 2) ...`, `(1) ... (2) ...`),
 *    strictly validating sequential numbering (`1, 2, 3...`) and guarding against splitting currency decimals
 *    (`£1,200.50`), dates (`12.04.2026`), or statutory/accounting citations (`IAS 1.15`, `ISA (UK) 315`).
 * 2. Multi-line newline lists (3+ distinct newline-separated lines) & bullet lists (`•`, `-`, `*`).
 * 3. Tables, fenced code blocks, callout blockquotes, headers, and key-value definitions.
 */

export type CardBlock =
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'quote'; text: string; alertType?: 'note' | 'tip' | 'important' | 'warning' }
  | { type: 'header'; level: number; text: string }
  | { type: 'hr' }
  | { type: 'numbered'; num: string; text: string; indent: number }
  | { type: 'bullet'; text: string; indent: number }
  | { type: 'key-value'; key: string; val: string }
  | { type: 'p'; text: string }
  | { type: 'spacer' };

const CITATION_PREFIX_RE =
  /\b(?:IAS|IFRS|ISA|FRS|SSAP|GAAP|UK|US|Section|Sec|Para|Paragraph|Art|Article|Note|Ch|Chapter|Part|Table|Fig|Figure|Vol|No|Standard|Rule|Step|Stage|Phase|Level|Tier|Grade|Item|Point)\s*$/i;

export interface InlineNumberedSplit {
  prefix?: string;
  items: { num: string; text: string }[];
}

/**
 * Splits a single line containing 2 or more sequential numbered items (`1. ... 2. ... 3. ...`,
 * `1) ... 2) ...`, or `(1) ... (2) ...`).
 * Returns null if the line does not contain at least items 1 and 2 in sequence.
 */
export function splitInlineNumberedList(line: string): InlineNumberedSplit | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Match candidate markers: start of string, whitespace, punctuation, or sentence-ending period
  // followed by `(N)` or `N.` or `N)` and at least one whitespace character.
  const markerRe = /((?:^|[\s:;\u2014\u2013\-]|[a-zA-Z)"'\]]\.))(?:\((\d{1,2})\)|(\d{1,2})([.)]))\s+/g;

  interface Candidate {
    numVal: number;
    style: 'wrapped' | 'dot' | 'paren';
    markerStart: number;
    contentStart: number;
  }

  const candidates: Candidate[] = [];
  let match: RegExpExecArray | null;

  while ((match = markerRe.exec(trimmed)) !== null) {
    const boundaryPrefix = match[1] ?? '';
    const wrappedNum = match[2];
    const bareNum = match[3];
    const punct = match[4];

    const numVal = parseInt(wrappedNum ?? bareNum, 10);
    if (Number.isNaN(numVal) || numVal < 1 || numVal > 50) continue;

    const markerStart = match.index + boundaryPrefix.length;
    const contentStart = match.index + match[0].length;

    // Guard against statutory / accounting standard prefixes like "IAS 1. Presentation" or "IFRS 2. Share-based"
    const textBefore = trimmed.slice(0, markerStart);
    if (CITATION_PREFIX_RE.test(textBefore)) {
      continue;
    }

    const style: Candidate['style'] = wrappedNum ? 'wrapped' : punct === ')' ? 'paren' : 'dot';
    candidates.push({
      numVal,
      style,
      markerStart,
      contentStart,
    });
  }

  if (candidates.length < 2) return null;

  // Find a sequential chain starting at 1 -> 2 -> 3 ... with consistent marker style
  for (let startIdx = 0; startIdx < candidates.length; startIdx++) {
    const first = candidates[startIdx];
    if (first.numVal !== 1) continue;

    const chain: Candidate[] = [first];
    let expected = 2;

    for (let j = startIdx + 1; j < candidates.length; j++) {
      const cand = candidates[j];
      if (cand.numVal === expected && cand.style === first.style) {
        chain.push(cand);
        expected++;
      }
    }

    if (chain.length >= 2) {
      const prefixRaw = trimmed.slice(0, chain[0].markerStart).trim();
      const items: { num: string; text: string }[] = [];
      let valid = true;

      for (let k = 0; k < chain.length; k++) {
        const start = chain[k].contentStart;
        const end = k + 1 < chain.length ? chain[k + 1].markerStart : trimmed.length;
        let itemText = trimmed.slice(start, end).trim();
        // Clean trailing whitespace before punctuation (e.g. "principal ;" -> "principal;") and duplicate semicolons
        itemText = itemText.replace(/\s+([;,.\u2014\u2013\-])$/, '$1').replace(/;{2,}$/, ';');
        if (!itemText) {
          valid = false;
          break;
        }
        items.push({
          num: String(chain[k].numVal),
          text: itemText,
        });
      }

      if (valid && items.length >= 2) {
        return {
          prefix: prefixRaw.length > 0 ? prefixRaw : undefined,
          items,
        };
      }
    }
  }

  return null;
}

/**
 * Splits a single line containing 2 or more inline bullet items separated by `•`
 * (e.g. "• First point • Second point • Third point").
 */
export function splitInlineBulletList(line: string): { prefix?: string; items: string[] } | null {
  const trimmed = line.trim();
  if (!trimmed.includes('•')) return null;

  const parts = trimmed.split(/\s*•\s*/);
  if (parts.length < 3) return null; // At least 2 bullet symbols (`• A • B`)

  const prefix = parts[0].trim();
  const items = parts.slice(1).map((p) => p.trim()).filter(Boolean);
  if (items.length < 2) return null;

  return {
    prefix: prefix.length > 0 ? prefix : undefined,
    items,
  };
}

/**
 * Parses card text into structured semantic blocks (tables, code, inline & multiline lists, headers, etc.).
 */
export function parseCardBlocks(text: string, isAnswer = false): CardBlock[] {
  const trimmedAll = text.trim();
  if (!trimmedAll) return [];

  const rawLines = trimmedAll.split('\n');
  const blocks: CardBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'spacer') {
        blocks.push({ type: 'spacer' });
      }
      i++;
      continue;
    }

    // 1. Fenced code block (```lang ... ```)
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // 2. Markdown Table
    if (trimmed.includes('|') && !trimmed.startsWith('```')) {
      const tableDelimiterRegex = /^\s*\|?[-:\s|]+\|?\s*$/;
      if (i + 1 < rawLines.length && tableDelimiterRegex.test(rawLines[i + 1])) {
        const parseRow = (line: string) => {
          let s = line.trim();
          if (s.startsWith('|')) s = s.slice(1);
          if (s.endsWith('|')) s = s.slice(0, -1);
          return s.split('|').map((c) => c.trim());
        };

        const headers = parseRow(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < rawLines.length && rawLines[i].trim().includes('|')) {
          rows.push(parseRow(rawLines[i]));
          i++;
        }
        blocks.push({ type: 'table', headers, rows });
        continue;
      }
    }

    // 3. Horizontal Rule (--- or === or ___)
    if (/^[-=_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // 4. Blockquote (> Note... or > [!NOTE]...)
    if (trimmed.startsWith('>')) {
      let quoteText = trimmed.replace(/^>\s*/, '');
      let alertType: 'note' | 'tip' | 'important' | 'warning' | undefined;
      if (quoteText.startsWith('[!NOTE]')) {
        alertType = 'note';
        quoteText = quoteText.replace(/^\[!NOTE\]\s*/, '');
      } else if (quoteText.startsWith('[!TIP]')) {
        alertType = 'tip';
        quoteText = quoteText.replace(/^\[!TIP\]\s*/, '');
      } else if (quoteText.startsWith('[!IMPORTANT]')) {
        alertType = 'important';
        quoteText = quoteText.replace(/^\[!IMPORTANT\]\s*/, '');
      } else if (quoteText.startsWith('[!WARNING]')) {
        alertType = 'warning';
        quoteText = quoteText.replace(/^\[!WARNING\]\s*/, '');
      }
      blocks.push({ type: 'quote', text: quoteText, alertType });
      i++;
      continue;
    }

    // 5. Header (#, ##, ###, ####)
    const headerMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headerMatch) {
      blocks.push({
        type: 'header',
        level: headerMatch[1].length,
        text: headerMatch[2],
      });
      i++;
      continue;
    }

    // Detect indentation level
    const indentMatch = rawLine.match(/^(\s*)/);
    const indentSpaces = indentMatch ? indentMatch[1].replace(/\t/g, '  ').length : 0;
    const indentLevel = Math.min(3, Math.floor(indentSpaces / 2));

    // 6. Inline sequential numbered list on a single line (e.g. "1. First... 2. Second... 3. Third...")
    const inlineNumbered = splitInlineNumberedList(trimmed);
    if (inlineNumbered) {
      if (inlineNumbered.prefix) {
        blocks.push({ type: 'p', text: inlineNumbered.prefix });
      }
      for (const item of inlineNumbered.items) {
        blocks.push({
          type: 'numbered',
          num: item.num,
          text: item.text,
          indent: indentLevel,
        });
      }
      i++;
      continue;
    }

    // 6b. Inline bullet list on a single line (e.g. "• First • Second • Third")
    const inlineBullets = splitInlineBulletList(trimmed);
    if (inlineBullets) {
      if (inlineBullets.prefix) {
        blocks.push({ type: 'p', text: inlineBullets.prefix });
      }
      for (const item of inlineBullets.items) {
        blocks.push({
          type: 'bullet',
          text: item,
          indent: indentLevel,
        });
      }
      i++;
      continue;
    }

    // 7. Single-item numbered list line (e.g. "1. Item", "1) Item", "(1) Item", "a) Item")
    const numMatch =
      trimmed.match(/^(\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)]\s+(.+)$/) ||
      trimmed.match(/^\((\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)\)\s+(.+)$/);
    if (numMatch) {
      blocks.push({
        type: 'numbered',
        num: numMatch[1],
        text: numMatch[2],
        indent: indentLevel,
      });
      i++;
      continue;
    }

    // 8. Bullet list line (e.g. - Item, * Item, • Item, + Item, ▪ Item, ▫ Item, ‣ Item, – Item)
    const bulletMatch = trimmed.match(/^([-*•+▪▫‣–\u2014])\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'bullet',
        text: bulletMatch[2],
        indent: indentLevel,
      });
      i++;
      continue;
    }

    // 9. Key-Value Definition (e.g. "**Definition:** ...", "**Why it matters**: ...", or "Definition: ...")
    const kvMatch = trimmed.match(/^(\*\*[^*]+(?::\*\*|\*\*:)|\*\*[^*]+\*\*|[A-Za-z0-9\s\u2014–_-]{2,32}:)\s*(.*)$/);
    if (kvMatch) {
      const rawKey = kvMatch[1].replace(/^\*\*|\*\*$/g, '').replace(/:$/, '').trim();
      const rawVal = kvMatch[2].trim();
      if (rawKey && rawVal && (isAnswer || trimmed.length > 40)) {
        blocks.push({
          type: 'key-value',
          key: rawKey,
          val: rawVal,
        });
        i++;
        continue;
      }
    }

    // 10. Standard paragraph
    blocks.push({
      type: 'p',
      text: trimmed,
    });
    i++;
  }

  // Multi-line un-numbered list promotion:
  // When a card contains 3 or more distinct newline-separated plain lines (and none are journal entries),
  // promote those plain lines into structured bullet list items.
  const nonSpacerBlocks = blocks.filter((b) => b.type !== 'spacer');
  const plainCount = nonSpacerBlocks.filter((b) => b.type === 'p').length;
  const hasExplicitListOrTable = nonSpacerBlocks.some(
    (b) => b.type === 'numbered' || b.type === 'bullet' || b.type === 'table' || b.type === 'code',
  );

  if (!hasExplicitListOrTable && plainCount >= 3) {
    return blocks
      .filter((b) => b.type !== 'spacer')
      .map((b, idx) => {
        if (b.type === 'p') {
          // Keep an introductory heading line ending with ':' as a paragraph/intro if followed by >= 3 items
          if (idx === 0 && b.text.endsWith(':') && plainCount >= 4) {
            return b;
          }
          // Do not bullet-promote an accounting journal entry line
          if (b.text.includes('|') && /^(?:dr|cr)\b/i.test(b.text)) {
            return b;
          }
          return {
            type: 'bullet' as const,
            text: b.text,
            indent: 0,
          };
        }
        return b;
      });
  }

  return blocks;
}

/**
 * Returns true if the card text contains structured list, table, code, or multi-line bullet formatting.
 */
export function hasStructuredCardFormatting(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 3) return true;

  if (
    lines.some(
      (l) =>
        /^\s*(\d+[.)]|\([a-zA-Z0-9]+\)|[-*•+▪▫‣–\u2014]|#{1,4}|>|\|)\s+/.test(l) ||
        splitInlineNumberedList(l) !== null ||
        splitInlineBulletList(l) !== null,
    )
  ) {
    return true;
  }

  return trimmed.includes('```') || trimmed.includes('---') || trimmed.includes('===');
}
