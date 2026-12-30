const REGION_TIME_ZONE = /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+/-]+$/i;

export function studyDate(timezone?: string | null, now = new Date()): string {
  if (!timezone || !REGION_TIME_ZONE.test(timezone)) return now.toISOString().slice(0, 10);
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function shiftStudyDate(date: string, days: number): string {
  const utc = new Date(date + 'T00:00:00Z');
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function studyWeekStart(date: string): string {
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return shiftStudyDate(date, -((weekday + 6) % 7));
}
