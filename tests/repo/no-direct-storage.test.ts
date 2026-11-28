/**
 * Guard: nothing outside the storage layer may touch browser storage directly.
 * All data access goes through src/lib/repo (the Repository interface).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', 'src');

/** The only files allowed to reference storage APIs. */
const ALLOWED = [
  'lib/storage.ts', // legacy localStorage backend (consumed only by lib/repo/legacyRepository.ts)
  'lib/fsSync.ts', // keeps a FileSystemDirectoryHandle in its own device-local IndexedDB (not user data)
];
const ALLOWED_DIRS = ['lib/repo/'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe('storage access is confined to the repository layer', () => {
  const offenders: string[] = [];
  for (const file of walk(SRC)) {
    const rel = relative(SRC, file).split(sep).join('/');
    if (ALLOWED.includes(rel) || ALLOWED_DIRS.some((d) => rel.startsWith(d))) continue;
    const text = readFileSync(file, 'utf8');
    if (/\b(localStorage|sessionStorage|indexedDB)\b/.test(text.replace(/\/\/.*$/gm, ''))) offenders.push(rel);
  }

  it('no component, helper or store references localStorage / sessionStorage / indexedDB directly', () => {
    expect(offenders).toEqual([]);
  });

  it('only the legacy repository imports the legacy loadData/saveData', () => {
    const users: string[] = [];
    for (const file of walk(SRC)) {
      const rel = relative(SRC, file).split(sep).join('/');
      if (rel === 'lib/storage.ts' || rel.startsWith('lib/repo/')) continue;
      if (/\b(loadData|saveData|readPref|writePref)\b/.test(readFileSync(file, 'utf8').replace(/\/\/.*$/gm, ''))) users.push(rel);
    }
    expect(users).toEqual([]);
  });
});
