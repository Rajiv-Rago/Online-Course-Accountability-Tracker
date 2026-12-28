/**
 * Calendar-day helpers. Dates are "YYYY-MM-DD" strings in the user's timezone.
 * Unknown timezones fall back to UTC.
 */

function partsIn(timezone: string, at: Date): Record<string, string> {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(at);

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timezone);
  } catch {
    parts = format('UTC');
  }
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** The calendar day a moment falls on in a timezone. */
export function getLocalDate(timezone: string, at: Date = new Date()): string {
  const p = partsIn(timezone, at);
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

/** Whole days from one date to another (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  );
}

/** The moment a wall-clock time ("HH:MM") happens on a date in a timezone. */
export function localTimeToUtc(date: string, time: string, timezone: string): Date {
  const wallClock = Date.parse(`${date}T${time}:00Z`);
  const offsetAt = (ms: number) => {
    const p = partsIn(timezone, new Date(ms));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - ms;
  };
  // The second pass corrects the offset when the clocks change that day
  const guess = wallClock - offsetAt(wallClock);
  return new Date(wallClock - offsetAt(guess));
}

/** Start (inclusive) and end (exclusive) of a local day, as ISO timestamps. */
export function getDayBounds(date: string, timezone: string): { start: string; end: string } {
  return {
    start: localTimeToUtc(date, '00:00', timezone).toISOString(),
    end: localTimeToUtc(addDays(date, 1), '00:00', timezone).toISOString(),
  };
}
