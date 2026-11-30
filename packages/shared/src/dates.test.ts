import { describe, expect, test } from 'bun:test';
import { addDays, timeToMinutes, toLocalDate } from './dates';

describe('dates', () => {
  test('toLocalDate usa la fecha local', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  test('timeToMinutes', () => {
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('17:30')).toBe(1050);
    expect(() => timeToMinutes('24:00')).toThrow();
  });

  test('addDays cruza meses y años', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
