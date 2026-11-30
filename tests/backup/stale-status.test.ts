import { describe, expect, it } from 'vitest';
import { BackupManager } from '../../src/lib/backup/manager';
import { createMemoryRepository } from '../../src/lib/repo/memoryRepository';

const HOUR = 3_600_000;

function managerAt(clock: { now: number }, lastBackupAt: number | null) {
  const repo = createMemoryRepository();
  if (lastBackupAt !== null) repo.setSetting('recall.backup.last_at', String(lastBackupAt));
  return new BackupManager({ repository: repo, destinations: [], now: () => clock.now, interval: 'hourly' });
}

describe('backup stale status', () => {
  it('is not stale after a quiet period with nothing changed since the last backup', () => {
    const clock = { now: 1_000 * HOUR };
    const m = managerAt(clock, clock.now - 30 * HOUR);
    expect(m.getStatus().isStale).toBe(false);
    m.dispose();
  });

  it('is stale when changes have gone unbacked-up for more than twice the interval', () => {
    const clock = { now: 1_000 * HOUR };
    const m = managerAt(clock, clock.now - 30 * HOUR);
    clock.now -= 3 * HOUR;
    m.recordChange();
    clock.now += 3 * HOUR;
    expect(m.getStatus().isStale).toBe(true);
    m.dispose();
  });

  it('is stale when no backup has ever been made', () => {
    const clock = { now: 1_000 * HOUR };
    const m = managerAt(clock, null);
    expect(m.getStatus().isStale).toBe(true);
    m.dispose();
  });
});
