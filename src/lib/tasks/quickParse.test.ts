import { describe, expect, it } from 'vitest';
import { parseQuickTaskInput } from './quickParse';

const BASE = '2026-11-29'; // a Sunday

describe('quick task parsing additions', () => {
  it('drops a dangling "due" once the date is lifted out', () => {
    const r = parseQuickTaskInput('Essay due fri 3pm', BASE);
    expect(r.title).toBe('Essay');
    expect(r.dueDate).toBe('2026-12-04');
    expect(r.dueTime).toBe('15:00');
  });

  it('understands "in N days" and "in N weeks"', () => {
    expect(parseQuickTaskInput('Renew licence in 3 days', BASE).dueDate).toBe('2026-12-02');
    expect(parseQuickTaskInput('Dentist in 2 weeks', BASE).dueDate).toBe('2026-12-13');
  });

  it('understands "next week", "tonight" and "tmrw"', () => {
    expect(parseQuickTaskInput('Plan trip next week', BASE).dueDate).toBe('2026-12-06');
    const tonight = parseQuickTaskInput('Call mum tonight', BASE);
    expect(tonight.dueDate).toBe(BASE);
    expect(tonight.dueTime).toBe('20:00');
    expect(parseQuickTaskInput('Gym tmrw', BASE).dueDate).toBe('2026-11-30');
  });

  it('keeps words that only look like connectors when no date was found', () => {
    expect(parseQuickTaskInput('Pass the bar', BASE).title).toBe('Pass the bar');
  });
});
