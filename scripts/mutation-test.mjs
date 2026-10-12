/**
 * scripts/mutation-test.mjs
 *
 * Manual mutation testing harness for Recall core logic:
 * sm2.ts, counts.ts, date.ts, stats.ts.
 * Applies 20 deliberate small mutations one at a time, checks if the
 * test suite kills each mutant, reverts each file cleanly, and reports findings.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();

const MUTANTS = [
  // sm2.ts
  {
    id: 1,
    file: 'src/lib/sm2.ts',
    name: 'sm2: MIN_EASE floor altered from 1.3 to 1.4',
    target: 'export const MIN_EASE = 1.3;',
    replacement: 'export const MIN_EASE = 1.4;',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },
  {
    id: 2,
    file: 'src/lib/sm2.ts',
    name: 'sm2: Lapse ease penalty changed from 0.2 to 0.1',
    target: 'export const LAPSE_EASE_PENALTY = 0.2;',
    replacement: 'export const LAPSE_EASE_PENALTY = 0.1;',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },
  {
    id: 3,
    file: 'src/lib/sm2.ts',
    name: 'sm2: Review Good 2nd rep interval altered from 6 to 5',
    target: 'nextReps === 2 ? 6 :',
    replacement: 'nextReps === 2 ? 5 :',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },
  {
    id: 4,
    file: 'src/lib/sm2.ts',
    name: 'sm2: Hard multiplier altered from 1.2 to 1.1',
    target: 'export const HARD_MULTIPLIER = 1.2;',
    replacement: 'export const HARD_MULTIPLIER = 1.1;',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },
  {
    id: 5,
    file: 'src/lib/sm2.ts',
    name: 'sm2: Easy bonus altered from 1.3 to 1.4',
    target: 'export const EASY_BONUS = 1.3;',
    replacement: 'export const EASY_BONUS = 1.4;',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },
  {
    id: 6,
    file: 'src/lib/sm2.ts',
    name: 'sm2: New card Easy interval altered from 4 to 3',
    target: 'easy:  { label: \'4d\', intervalMinutes: 0, intervalDays: 4, nextState: \'review\' as const }',
    replacement: 'easy:  { label: \'4d\', intervalMinutes: 0, intervalDays: 3, nextState: \'review\' as const }',
    testCmd: 'npx vitest run src/lib/sm2.test.ts',
  },

  // counts.ts
  {
    id: 7,
    file: 'src/lib/counts.ts',
    name: 'counts: DEFAULT_COURSE_NEW_PER_DAY altered from 20 to 25',
    target: 'export const DEFAULT_COURSE_NEW_PER_DAY = 20;',
    replacement: 'export const DEFAULT_COURSE_NEW_PER_DAY = 25;',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 8,
    file: 'src/lib/counts.ts',
    name: 'counts: Swapped reviewLeft with newLeft in getDeckCounts',
    target: 'const reviewCount = Math.max(0, Math.min(reviewDue, reviewLeft));',
    replacement: 'const reviewCount = Math.max(0, Math.min(reviewDue, newLeft));',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 9,
    file: 'src/lib/counts.ts',
    name: 'counts: Learn-ahead window omitted in getDeckCounts',
    target: 'if ((c.dueAt ?? 0) <= now + LEARN_AHEAD_MS) learningSoon++;',
    replacement: 'if ((c.dueAt ?? 0) <= now) learningSoon++;',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 10,
    file: 'src/lib/counts.ts',
    name: 'counts: Mature card interval boundary changed from >= 21 to > 21',
    target: 'if (c.interval >= MATURE_INTERVAL) mature++;',
    replacement: 'if (c.interval > MATURE_INTERVAL) mature++;',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 11,
    file: 'src/lib/counts.ts',
    name: 'counts: Progress percentage rounding altered to Math.floor',
    target: 'total > 0 ? Math.round((started / total) * 100) : 0',
    replacement: 'total > 0 ? Math.floor((started / total) * 100) : 0',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 12,
    file: 'src/lib/counts.ts',
    name: 'counts: Queue counts started definition excludes learning cards',
    target: 'const started = totalLearningBacklog + totalLearned;',
    replacement: 'const started = totalLearned;',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },
  {
    id: 13,
    file: 'src/lib/counts.ts',
    name: 'counts: getFolderNewLeft allows negative remaining cap',
    target: 'return Math.max(0, cap - done);',
    replacement: 'return cap - done;',
    testCmd: 'npx vitest run src/lib/counts.test.ts',
  },

  // date.ts
  {
    id: 14,
    file: 'src/lib/date.ts',
    name: 'date: Cutoff boundary off-by-one (< cutoffHour changed to <= cutoffHour)',
    target: 'if (d.getHours() < cutoffHour) {',
    replacement: 'if (d.getHours() <= cutoffHour) {',
    testCmd: 'npx vitest run src/lib/date.test.ts',
  },
  {
    id: 15,
    file: 'src/lib/date.ts',
    name: 'date: diffDays sign inverted',
    target: 'return Math.round((Date.UTC(by, bm, bd) - Date.UTC(ay, am, ad)) / DAY_MS);',
    replacement: 'return Math.round((Date.UTC(ay, am, ad) - Date.UTC(by, bm, bd)) / DAY_MS);',
    testCmd: 'npx vitest run src/lib/date.test.ts',
  },
  {
    id: 16,
    file: 'src/lib/date.ts',
    name: 'date: addDays off-by-one (d + days + 1)',
    target: 'return toDateStr(new Date(y, m, d + days));',
    replacement: 'return toDateStr(new Date(y, m, d + days + 1));',
    testCmd: 'npx vitest run src/lib/date.test.ts',
  },
  {
    id: 17,
    file: 'src/lib/date.ts',
    name: 'date: formatMinutes boundary altered from < 1 to <= 1',
    target: 'if (mins < 1) return \'<1m\';',
    replacement: 'if (mins <= 1) return \'<1m\';',
    testCmd: 'npx vitest run src/lib/date.test.ts',
  },

  // stats.ts
  {
    id: 18,
    file: 'src/lib/stats.ts',
    name: 'stats: Streak check for alive yesterday omitted',
    target: 'if (!(days[d] > 0)) d = addDays(d, -1);',
    replacement: '// omitted alive check',
    testCmd: 'npx vitest run src/lib/stats.test.ts',
  },
  {
    id: 19,
    file: 'src/lib/stats.ts',
    name: 'stats: Streak counting condition changed to days[d] >= 0 (includes 0s)',
    target: 'while (days[d] > 0) {',
    replacement: 'while (days[d] >= 0 && days[d] !== undefined) {',
    testCmd: 'npx vitest run src/lib/stats.test.ts',
  },
  {
    id: 20,
    file: 'src/lib/stats.ts',
    name: 'stats: Streak stepping reversed from addDays(d, -1) to addDays(d, 1)',
    target: 'd = addDays(d, -1);',
    replacement: 'd = addDays(d, 1);',
    testCmd: 'npx vitest run src/lib/stats.test.ts',
  },
];

console.log('='.repeat(80));
console.log('RECALL MUTATION TESTING HARNESS (20 Deliberate Mutations)');
console.log('='.repeat(80));

let killedCount = 0;
let survivedCount = 0;
const results = [];

for (const m of MUTANTS) {
  const filePath = path.join(ROOT, m.file);
  const originalContent = fs.readFileSync(filePath, 'utf8');

  if (!originalContent.includes(m.target)) {
    console.error(`[ERROR] Target not found for mutant #${m.id}: "${m.target}" in ${m.file}`);
    process.exit(1);
  }

  // Apply mutant
  const mutatedContent = originalContent.replace(m.target, m.replacement);
  fs.writeFileSync(filePath, mutatedContent, 'utf8');

  let killed = false;
  let testOutput = '';

  try {
    execSync(m.testCmd, { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
    // If command succeeded with 0, mutant SURVIVED!
    killed = false;
  } catch (err) {
    // If command failed, mutant was KILLED!
    killed = true;
    testOutput = (err.stdout ?? '') + (err.stderr ?? '');
  } finally {
    // ALWAYS revert mutant!
    fs.writeFileSync(filePath, originalContent, 'utf8');
  }

  // Double check git clean
  execSync(`git checkout -- "${m.file}"`, { cwd: ROOT, stdio: 'ignore' });

  if (killed) {
    killedCount++;
    console.log(`[KILLED]   Mutant #${String(m.id).padStart(2)}: ${m.name}`);
    results.push({ id: m.id, name: m.name, status: 'KILLED' });
  } else {
    survivedCount++;
    console.log(`[SURVIVED] Mutant #${String(m.id).padStart(2)}: ${m.name}`);
    results.push({ id: m.id, name: m.name, status: 'SURVIVED' });
  }
}

console.log('='.repeat(80));
console.log(`Summary: ${killedCount}/20 mutants killed (${Math.round((killedCount / 20) * 100)}% kill rate).`);
console.log(`Survived: ${survivedCount}/20.`);
console.log('='.repeat(80));

// Verify production code files are 100% clean
const gitDiff = execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' }).trim();
const dirtyProdFiles = gitDiff.split('\n').filter((l) => l.includes('src/lib/') && !l.includes('.test.ts'));
if (dirtyProdFiles.length > 0) {
  console.error('[CRITICAL] Production files left dirty after mutation testing!', dirtyProdFiles);
  process.exit(1);
} else {
  console.log('[VERIFIED] Production files completely clean (no mutants committed).');
}
