import { shiftStudyDate, studyDate } from './study-day';

export const STREAK_THRESHOLD_MINUTES = 15;
export const STREAK_HISTORY_DAYS = 365;

export interface StreakResult {
  currentStreak: number;
  longestStreak: number;
  lastStudyDate: string | null;
  isStudiedToday: boolean;
}

export function calculateStreaks(
  dailyStats: ReadonlyArray<{ date: string; streak_day: boolean }>,
  today: string | Date
): StreakResult {
  const date = typeof today === 'string' ? today : studyDate('UTC', today);
  const studyDays = new Set(dailyStats.filter((day) => day.streak_day && day.date <= date).map((day) => day.date));
  const isStudiedToday = studyDays.has(date);
  let currentStreak = 0;
  let pointer = isStudiedToday ? date : shiftStudyDate(date, -1);

  while (currentStreak < STREAK_HISTORY_DAYS && studyDays.has(pointer)) {
    currentStreak++;
    pointer = shiftStudyDate(pointer, -1);
  }

  let lastStudyDate: string | null = null;
  let longestStreak = 0;
  let run = 0;
  for (const day of Array.from(studyDays).sort()) {
    run = lastStudyDate === shiftStudyDate(day, -1) ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    lastStudyDate = day;
  }

  return { currentStreak, longestStreak, lastStudyDate, isStudiedToday };
}
