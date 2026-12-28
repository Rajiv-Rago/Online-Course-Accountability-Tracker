import { describe, it, expect } from 'vitest';
import { addDays, daysBetween, getDayBounds, getLocalDate, localTimeToUtc } from './dates';

describe('getLocalDate', () => {
  const at = new Date('2026-03-10T02:30:00Z');

  it.each([
    ['UTC', '2026-03-10'],
    ['America/New_York', '2026-03-09'],
    ['Asia/Manila', '2026-03-10'],
    ['Not/AZone', '2026-03-10'],
  ])('%s -> %s', (timezone, expected) => {
    expect(getLocalDate(timezone, at)).toBe(expected);
  });
});

describe('getDayBounds', () => {
  it('uses local midnight', () => {
    expect(getDayBounds('2026-03-10', 'Asia/Manila')).toEqual({
      start: '2026-03-09T16:00:00.000Z',
      end: '2026-03-10T16:00:00.000Z',
    });
  });

  it.each([
    ['2026-03-08', 23],
    ['2026-11-01', 25],
  ])('handles the clock change on %s (%i hours)', (date, hours) => {
    const { start, end } = getDayBounds(date, 'America/New_York');
    expect((Date.parse(end) - Date.parse(start)) / 3_600_000).toBe(hours);
  });
});

it('puts local noon on the same local date in every timezone', () => {
  for (const timezone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata', 'UTC']) {
    expect(getLocalDate(timezone, localTimeToUtc('2026-06-15', '12:00', timezone))).toBe('2026-06-15');
  }
});

it('adds and counts days across month ends', () => {
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
});
