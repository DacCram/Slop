// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  computeOptionDimensions,
  createInitialBodies,
  generateBounceMatchRound,
  stepBouncePhysics,
} from '../../src/lib/games/bounceMatch';
import type { SRSCard } from '../../src/types/srs';

const ROOT = path.resolve(__dirname, '../..');

function makeDeckCards(count: number): SRSCard[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `card-${idx + 1}`,
    front: `Term ${idx + 1}`,
    back: `Definition for accounting concept number ${idx + 1} with realistic wrapped prose`,
    deckId: 'deck-mobile-test',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    interval: 1,
    ease: 2.5,
    reps: 1,
    lapses: 0,
    due: 1700000000000,
    state: 'review',
  }));
}

describe('pre-paint theme initialization and CSP compliance', () => {
  it('loads pre-paint theme script externally without inline script violations', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toMatch(/<script>\s*\/\/ Apply theme before first paint/);

    const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
    expect(headers).toContain("script-src 'self'");
    expect(headers).toMatch(/\/index\.html\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/);
    expect(headers).toMatch(/\/theme-init\.js\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/);
  });

  it('applies saved dark/dusk/brown/nord/oled themes immediately even when OS prefers light mode', () => {
    const scriptSrc = fs.readFileSync(path.join(ROOT, 'public/theme-init.js'), 'utf8');
    const cases: Array<{ mode: string; dark: boolean; tone: string; bgHex: string; bgRgb: string }> = [
      { mode: 'dark', dark: true, tone: '', bgHex: '#11151e', bgRgb: 'rgb(17, 21, 30)' },
      { mode: 'dusk', dark: true, tone: 'dusk', bgHex: '#235347', bgRgb: 'rgb(35, 83, 71)' },
      { mode: 'brown', dark: true, tone: 'brown', bgHex: '#271e18', bgRgb: 'rgb(39, 30, 24)' },
      { mode: 'nord', dark: true, tone: 'nord', bgHex: '#1c2331', bgRgb: 'rgb(28, 35, 49)' },
      { mode: 'oled', dark: true, tone: 'oled', bgHex: '#050608', bgRgb: 'rgb(5, 6, 8)' },
      { mode: 'fuchsia', dark: true, tone: 'fuchsia', bgHex: '#57194b', bgRgb: 'rgb(87, 25, 75)' },
      { mode: 'sepia', dark: false, tone: 'sepia', bgHex: '#efe8d8', bgRgb: 'rgb(239, 232, 216)' },
    ];

    for (const c of cases) {
      document.documentElement.className = '';
      document.documentElement.removeAttribute('data-tone');
      document.documentElement.removeAttribute('data-mode');
      document.documentElement.style.backgroundColor = '';
      document.head.innerHTML = '<meta name="theme-color" content="#000000" />';
      localStorage.clear();
      localStorage.setItem('recall.theme.mode', c.mode);
      localStorage.setItem('recall.theme.preset', 'editorial');

      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: () => ({
          matches: false,
          addEventListener: () => {},
          removeEventListener: () => {},
        }),
      });

      vm.runInThisContext(scriptSrc);

      expect(document.documentElement.classList.contains('dark')).toBe(c.dark);
      expect(document.documentElement.getAttribute('data-mode')).toBe(c.dark ? 'dark' : 'light');
      expect(document.documentElement.style.backgroundColor).toBe(c.bgRgb);
      if (c.tone) {
        expect(document.documentElement.getAttribute('data-tone')).toBe(c.tone);
      } else {
        expect(document.documentElement.hasAttribute('data-tone')).toBe(false);
      }
      expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(c.bgHex);
    }
  });
});

describe('mobile layout and legibility safeguards', () => {
  it('renders 7-day forecast grid inside a single non-scrolling widget', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/modes/DashboardHome.tsx'), 'utf8');
    const fnStart = src.indexOf('function ForecastBarChart');
    const fnEnd = src.indexOf('export function DashboardHome', fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const forecastSrc = src.slice(fnStart, fnEnd);

    expect(forecastSrc).toContain('grid-cols-7');
    expect(forecastSrc).not.toContain('overflow-x-auto');
    expect(forecastSrc).not.toContain('min-w-[332px]');
  });

  it('never pairs var(--accent) background with hardcoded text-white in Bounce Match or Games Hub', () => {
    const hubSrc = fs.readFileSync(path.join(ROOT, 'src/components/GamesHubModal.tsx'), 'utf8');
    const bounceSrc = fs.readFileSync(path.join(ROOT, 'src/modes/BounceMatchMode.tsx'), 'utf8');

    expect(hubSrc).not.toContain('bg-[var(--accent)] text-white');
    expect(bounceSrc).not.toContain('bg-[var(--accent)] text-white');
    expect(bounceSrc).toContain('bg-[var(--accent)] text-[var(--accent-foreground)]');
  });

  it('uses uniform iPhone-style circular/capsule controls in mobile game headers without changing desktop classes', () => {
    const gameFiles = [
      'src/modes/BlocksMode.tsx',
      'src/modes/CrossyRoadMode.tsx',
      'src/modes/FallingMode.tsx',
      'src/modes/MatchMode.tsx',
      'src/modes/TypeRushMode.tsx',
      'src/modes/BounceMatchMode.tsx',
      'src/modes/SilverSurferMode.tsx',
    ];
    for (const rel of gameFiles) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src, `${rel} missing h-9 uniform mobile height`).toContain('h-9');
      expect(src, `${rel} missing rounded-full mobile pill styling`).toContain('rounded-full');
    }

    const hubSrc = fs.readFileSync(path.join(ROOT, 'src/components/GamesHubModal.tsx'), 'utf8');
    expect(hubSrc).toContain('h-8 w-8');
    expect(hubSrc).toContain('rounded-full sm:rounded-lg');

    const timerSrc = fs.readFileSync(path.join(ROOT, 'src/components/GameBreakTimerBar.tsx'), 'utf8');
    expect(timerSrc).toContain("'h-9 px-3 sm:px-3.5'");
    expect(timerSrc).toContain("'h-9 w-9 p-0 sm:w-auto sm:px-3.5'");
  });

  it('keeps desktop 3-column bento layout restored and converts squareish widget elements to rounded pills', () => {
    const historySrc = fs.readFileSync(path.join(ROOT, 'src/components/StudyHistorySection.tsx'), 'utf8');
    expect(historySrc).toContain('grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch');
    expect(historySrc).toContain('flex flex-row lg:flex-col 2xl:flex-row items-stretch gap-2 sm:gap-2.5');
    // All 3 bento cards share equal lg:col-span-4 desktop proportions
    const colSpanMatches = historySrc.match(/lg:col-span-4/g) ?? [];
    expect(colSpanMatches.length).toBeGreaterThanOrEqual(3);
    // Squareish controls removed from StudyHistorySection
    expect(historySrc).not.toContain('rounded-md');
    expect(historySrc).not.toContain('rounded-[4px]');
    expect(historySrc).not.toContain('rounded-t-[3px]');
    expect(historySrc).not.toContain('rounded-t-[2px]');

    const dailyGoalSrc = fs.readFileSync(path.join(ROOT, 'src/components/DailyGoalWidget.tsx'), 'utf8');
    expect(dailyGoalSrc).not.toContain('sm:rounded-md');
    expect(dailyGoalSrc).not.toContain('sm:rounded-lg');

    const weakSpotsSrc = fs.readFileSync(path.join(ROOT, 'src/components/WeakSpotsNudgeWidget.tsx'), 'utf8');
    expect(weakSpotsSrc).not.toContain('rounded-md');

    const dashSrc = fs.readFileSync(path.join(ROOT, 'src/modes/DashboardHome.tsx'), 'utf8');
    expect(dashSrc).not.toContain('rounded-[3px]');
    expect(dashSrc).not.toContain('rounded-[7px]');
  });

  it('keeps Bounce Match cards separated and inside bounds on portrait mobile viewports (375px and 390px)', () => {
    const deck = makeDeckCards(12);
    const mobileArenas = [
      { width: 351, height: 430 },
      { width: 366, height: 520 },
    ];

    for (const optionCount of [4, 6, 8] as const) {
      const round = generateBounceMatchRound(deck, 1, { optionCount })!;
      expect(round).not.toBeNull();

      for (const arena of mobileArenas) {
        const dims = computeOptionDimensions(arena.width, arena.height, optionCount);
        expect(dims.width).toBeGreaterThanOrEqual(44);
        expect(dims.height).toBeGreaterThanOrEqual(44);

        let bodies = createInitialBodies(round.options, arena.width, arena.height, 6);
        for (let frame = 0; frame < 600; frame++) {
          bodies = stepBouncePhysics(bodies, arena.width, arena.height, 1 / 60, 6, 6);
          for (let i = 0; i < bodies.length; i++) {
            const a = bodies[i];
            expect(a.x).toBeGreaterThanOrEqual(6 - 0.01);
            expect(a.y).toBeGreaterThanOrEqual(6 - 0.01);
            expect(a.x + a.width).toBeLessThanOrEqual(arena.width - 6 + 0.01);
            expect(a.y + a.height).toBeLessThanOrEqual(arena.height - 6 + 0.01);

            for (let j = i + 1; j < bodies.length; j++) {
              const b = bodies[j];
              const ox = a.x < b.x + b.width && a.x + a.width > b.x;
              const oy = a.y < b.y + b.height && a.y + a.height > b.y;
              expect(ox && oy).toBe(false);
            }
          }
        }
      }
    }
  });
});
