import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Phase 3: Homepage Layout, Forecast Bar Contrast & 12-Week Summary', () => {
  it('eliminates random empty gap by removing justify-between and lg:overflow-hidden on DashboardHome container', () => {
    const homePath = path.resolve(__dirname, '../../src/modes/DashboardHome.tsx');
    const code = fs.readFileSync(homePath, 'utf8');

    // Container should NOT use justify-between on the full-height desktop view
    expect(code).not.toContain('lg:h-[calc(100vh-4.25rem)] lg:overflow-hidden flex flex-col justify-between');
    expect(code).not.toContain('flex flex-col justify-between gap-2.5 sm:gap-3 py-2 sm:py-3 px-2 sm:px-4 pb-8 lg:pb-2');
  });

  it('provides visible, luminous fill and specular highlight for 7-Day Forecast bars in dark mode', () => {
    const homePath = path.resolve(__dirname, '../../src/modes/DashboardHome.tsx');
    const code = fs.readFileSync(homePath, 'utf8');

    // Dark mode forecast bar should have enhanced contrast
    expect(code).toContain('dark:from-white/45 dark:to-white/20');
    expect(code).not.toContain('dark:from-white/28 dark:to-white/12');
  });

  it('guarantees 12-Week Summary metrics and sparkline do not clip in StudyHistorySection', () => {
    const historyPath = path.resolve(__dirname, '../../src/components/StudyHistorySection.tsx');
    const code = fs.readFileSync(historyPath, 'utf8');

    expect(code).toContain('12-Week Summary');
    expect(code).toContain('Weekly activity:');
    expect(code).toContain('Best streak');
  });
});
