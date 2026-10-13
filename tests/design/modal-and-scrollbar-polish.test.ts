import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Modal, Scrollbar & Copy Polish', () => {
  it('defines Apple Liquid Glass custom scrollbar styling in src/index.css', () => {
    const cssPath = path.resolve(__dirname, '../../src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('scrollbar-width: thin');
    expect(css).toContain('rgba(255, 255, 255, 0.18)');
    expect(css).toContain('rgba(255, 255, 255, 0.32)');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).toContain('width: 6px');
  });

  it('guarantees SettingsModal uses consistent circular radio indicator component for all backup schedule options', () => {
    const settingsPath = path.resolve(__dirname, '../../src/components/SettingsModal.tsx');
    const code = fs.readFileSync(settingsPath, 'utf8');

    // Radio indicator should use rounded-full circular classes
    expect(code).toContain('rounded-full border flex items-center justify-center');
    expect(code).toContain('rounded-full bg-current');
  });

  it('guarantees zero em dashes exist in UI copy across src/', () => {
    function walk(dir: string, results: string[] = []): string[] {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules') walk(full, results);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          // Exclude parser regex files and FlashcardMode if any
          const basename = path.basename(full);
          if (basename === 'FormattedCardText.tsx' || basename === 'csv.ts') continue;
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('\u2014')) {
            results.push(full);
          }
        }
      }
      return results;
    }

    const filesWithEmDash = walk(path.resolve(__dirname, '../../src'));
    expect(filesWithEmDash, `Files containing em dashes: ${filesWithEmDash.join(', ')}`).toEqual([]);
  });

  it('guarantees no macOS traffic-light dots or ⌘ symbols in UI components', () => {
    const editCardModalPath = path.resolve(__dirname, '../../src/components/EditCardModal.tsx');
    const editCardCode = fs.readFileSync(editCardModalPath, 'utf8');

    expect(editCardCode).not.toContain('#ff5f56');
    expect(editCardCode).not.toContain('#febc2e');
    expect(editCardCode).not.toContain('#27c93f');
    expect(editCardCode).not.toContain('⌘');
    expect(editCardCode).toContain('Ctrl + Enter');

    function checkNoCmd(dir: string, cmdFiles: string[] = []): string[] {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules') checkNoCmd(full, cmdFiles);
        } else if (/\.(tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('⌘')) {
            cmdFiles.push(full);
          }
        }
      }
      return cmdFiles;
    }

    const filesWithCmd = checkNoCmd(path.resolve(__dirname, '../../src'));
    expect(filesWithCmd, `Files containing ⌘: ${filesWithCmd.join(', ')}`).toEqual([]);
  });
});
