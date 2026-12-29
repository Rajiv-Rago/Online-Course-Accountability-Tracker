import type { SupabaseClient } from '@supabase/supabase-js';
import { calculateStreaks, STREAK_HISTORY_DAYS } from '@/lib/streak-calculator';
import { shiftStudyDate } from '@/lib/study-day';

export async function readCurrentStreak(supabase: SupabaseClient, userId: string, today: string) {
  const { data, error } = await supabase
    .from('daily_stats')
    .select('date, streak_day')
    .eq('user_id', userId)
    .gte('date', shiftStudyDate(today, -STREAK_HISTORY_DAYS))
    .lte('date', today);
  if (error) throw new Error(error.message);
  return calculateStreaks(data ?? [], today).currentStreak;
}
