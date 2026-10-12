import type { IgnoredLine } from './types';
import type { ReconciliationTracker } from './reconciliation';

export interface TabularLine {
  lineNumber: number;
  text: string;
}

export interface ExtractedTable {
  tabularLines: TabularLine[];
  ignored: IgnoredLine[];
  cleanRaw: string;
}

const OPEN_FENCE_REGEX = /^\s*```(?:csv|tsv|txt)?\s*$/i;
const CLOSE_FENCE_REGEX = /^\s*```\s*$/;

// Recognised headers: question/answer, front/back, term/definition
const HEADER_REGEX = /^\s*["']?(question|front|term)["']?\s*[,;\t]\s*["']?(answer|back|definition)["']?/i;

export function extractTableAndFences(
  rawInput: string,
  tracker: ReconciliationTracker
): ExtractedTable {
  // Strip UTF-8 BOM if present
  let cleanInput = rawInput;
  if (cleanInput.charCodeAt(0) === 0xfeff) {
    cleanInput = cleanInput.slice(1);
  }

  // Split into physical lines
  const lines = cleanInput.split(/\r\n|\n|\r/);
  const ignored: IgnoredLine[] = [];

  // 1. Check for code fence block
  let openIdx = -1;
  let closeIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    if (OPEN_FENCE_REGEX.test(lines[i])) {
      openIdx = i;
      break;
    }
  }

  if (openIdx !== -1) {
    for (let i = openIdx + 1; i < lines.length; i++) {
      if (CLOSE_FENCE_REGEX.test(lines[i])) {
        closeIdx = i;
        break;
      }
    }
  }

  const tabularLines: TabularLine[] = [];

  if (openIdx !== -1 && closeIdx !== -1) {
    // Fenced block detected
    // Pre-fence lines
    for (let i = 0; i < openIdx; i++) {
      const lineNum = i + 1;
      const text = lines[i];
      if (text.trim() === '') {
        tracker.addBlankLine(lineNum);
      } else {
        ignored.push({ lineNumber: lineNum, text, reason: 'prose' });
        tracker.addIgnoredLine(lineNum);
      }
    }

    // Opening fence
    ignored.push({ lineNumber: openIdx + 1, text: lines[openIdx], reason: 'fence' });
    tracker.addIgnoredLine(openIdx + 1);

    // Tabular lines inside fence
    for (let i = openIdx + 1; i < closeIdx; i++) {
      tabularLines.push({ lineNumber: i + 1, text: lines[i] });
    }

    // Closing fence
    ignored.push({ lineNumber: closeIdx + 1, text: lines[closeIdx], reason: 'fence' });
    tracker.addIgnoredLine(closeIdx + 1);

    // Post-fence lines
    for (let i = closeIdx + 1; i < lines.length; i++) {
      const lineNum = i + 1;
      const text = lines[i];
      if (text.trim() === '') {
        tracker.addBlankLine(lineNum);
      } else {
        ignored.push({ lineNumber: lineNum, text, reason: 'prose' });
        tracker.addIgnoredLine(lineNum);
      }
    }
  } else {
    // No code fence. Check if there is leading prose before a recognized header
    let headerIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (HEADER_REGEX.test(lines[i])) {
        headerIdx = i;
        break;
      }
    }

    let startTableIdx = 0;
    if (headerIdx > 0) {
      // Lines before headerIdx are leading prose / blank
      for (let i = 0; i < headerIdx; i++) {
        const lineNum = i + 1;
        const text = lines[i];
        if (text.trim() === '') {
          tracker.addBlankLine(lineNum);
        } else {
          ignored.push({ lineNumber: lineNum, text, reason: 'prose' });
          tracker.addIgnoredLine(lineNum);
        }
      }
      startTableIdx = headerIdx;
    }

    for (let i = startTableIdx; i < lines.length; i++) {
      tabularLines.push({ lineNumber: i + 1, text: lines[i] });
    }
  }

  return {
    tabularLines,
    ignored,
    cleanRaw: cleanInput,
  };
}
