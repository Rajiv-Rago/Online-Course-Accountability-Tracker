import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyStat } from '@/lib/types';
import { getDayBounds } from '@/lib/dates';
import { STREAK_THRESHOLD_MINUTES } from './streak-calculator';

export async function getUserTimezone(
  supabase: SupabaseClient,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from('user_profiles')
    .select('timezone')
    .eq('id', userId)
    .single();
  return data?.timezone ?? 'UTC';
}

/**
 * Rebuild one user's daily_stats row from their finished sessions on that
 * local day. A day saved by a streak freeze stays a streak day.
 */
export async function recalculateDailyStats(
  supabase: SupabaseClient,
  userId: string,
  date: string,
  timezone: string
): Promise<{ data: DailyStat | null; error: string | null }> {
  const { start, end } = getDayBounds(date, timezone);

  const [sessionsResult, existingResult] = await Promise.all([
    supabase
      .from('study_sessions')
      .select('duration_minutes, modules_completed, course_id')
      .eq('user_id', userId)
      .gte('started_at', start)
      .lt('started_at', end)
      .not('ended_at', 'is', null), // exclude active timer sessions
    supabase
      .from('daily_stats')
      .select('frozen')
      .eq('user_id', userId)
      .eq('date', date)
      .maybeSingle(),
  ]);

  // Without these reads we would overwrite good data with zeros
  const readError = sessionsResult.error ?? existingResult.error;
  if (readError) return { data: null, error: readError.message };

  const sessions = sessionsResult.data ?? [];
  const totalMinutes = sessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0);

  const { data, error } = await supabase
    .from('daily_stats')
    .upsert(
      {
        user_id: userId,
        date,
        total_minutes: totalMinutes,
        session_count: sessions.length,
        modules_completed: sessions.reduce((sum, s) => sum + (s.modules_completed || 0), 0),
        courses_studied: Array.from(new Set(sessions.map((s) => s.course_id).filter(Boolean))),
        streak_day:
          totalMinutes >= STREAK_THRESHOLD_MINUTES || existingResult.data?.frozen === true,
      },
      { onConflict: 'user_id,date' }
    )
    .select()
    .single();

  if (error) return { data: null, error: error.message };
  return { data: data as DailyStat, error: null };
}
