'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import type { DailyStat } from '@/lib/types';
import { STREAK_THRESHOLD_MINUTES } from '../lib/streak-calculator';
import { checkAchievements } from '@/blocks/b7-social/actions/achievement-actions';
import { addDays, getLocalDate } from '@/lib/dates';
import { getUserTimezone, recalculateDailyStats } from '../lib/daily-stats';
import { sendToChannels } from '@/blocks/b6-notifications/lib/notification-sender';

interface ActionResult<T = void> {
  data?: T;
  error?: string;
}

async function getAuthUserId(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) throw new Error('Unauthorized');
  return user.id;
}

// ---------------------------------------------------------------------------
// UPSERT DAILY STATS
// Recalculates aggregate stats from study_sessions for a given date.
// ---------------------------------------------------------------------------
export async function upsertDailyStats(
  userId: string,
  date: string
): Promise<ActionResult<DailyStat>> {
  try {
    const supabase = await createClient();
    const timezone = await getUserTimezone(supabase, userId);

    const { data, error } = await recalculateDailyStats(supabase, userId, date, timezone);
    if (error) return { error };

    const totalMinutes = data?.total_minutes ?? 0;

    // Check for daily-stats-based achievements (streaks, consistency, dedication)
    await checkAchievements('daily_stats_updated').catch(() => {});

    // Create streak_warning notification if user had a streak but didn't study enough today
    // (editing an older day must not warn about "today")
    if (!data?.streak_day && totalMinutes > 0 && date === getLocalDate(timezone)) {
      // Only warn if they were on a streak (check yesterday)
      const yesterday = addDays(date, -1);
      const { data: yesterdayStats } = await supabase
        .from('daily_stats')
        .select('streak_day')
        .eq('user_id', userId)
        .eq('date', yesterday)
        .maybeSingle();

      if (yesterdayStats?.streak_day) {
        const remaining = STREAK_THRESHOLD_MINUTES - totalMinutes;
        const { data: streakNotif } = await supabase.from('notifications').insert({
          user_id: userId,
          type: 'streak_warning',
          title: 'Streak at risk!',
          message: `You need ${remaining} more minutes today to keep your streak alive.`,
          action_url: '/progress',
          channels_sent: ['in_app'],
        }).select().single();

        if (streakNotif) {
          await sendToChannels(streakNotif).catch(() => {});
        }
      }
    }

    return { data: data as DailyStat };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// FETCH DAILY STATS
// ---------------------------------------------------------------------------
export async function fetchDailyStats(
  startDate: string,
  endDate: string
): Promise<ActionResult<DailyStat[]>> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from('daily_stats')
      .select('*')
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date', { ascending: true });

    if (error) return { error: error.message };
    return { data: (data ?? []) as DailyStat[] };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// FETCH STREAK DATA (last 365 days of streak_day=true + freeze count)
// ---------------------------------------------------------------------------
export async function fetchStreakData(): Promise<
  ActionResult<{
    dailyStats: DailyStat[];
    freezeCount: number;
    dailyGoalMinutes: number;
    today: string;
  }>
> {
  try {
    const userId = await getAuthUserId();
    const supabase = await createClient();

    const { data: profile, error: profileError } = await supabase
      .from('user_profiles')
      .select('streak_freeze_count, daily_study_goal_mins, timezone')
      .eq('id', userId)
      .single();
    if (profileError) return { error: profileError.message };

    const today = getLocalDate(profile?.timezone ?? 'UTC');

    const { data: stats, error: statsError } = await supabase
      .from('daily_stats')
      .select('*')
      .eq('user_id', userId)
      .gte('date', addDays(today, -365))
      .order('date', { ascending: false });
    if (statsError) return { error: statsError.message };

    return {
      data: {
        dailyStats: (stats ?? []) as DailyStat[],
        freezeCount: profile?.streak_freeze_count ?? 0,
        dailyGoalMinutes: profile?.daily_study_goal_mins ?? 60,
        today,
      },
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// APPLY STREAK FREEZE
// The checks and both writes run in one database function (migration 00005).
// ---------------------------------------------------------------------------
export async function applyStreakFreeze(
  date: string
): Promise<ActionResult<{ remainingFreezes: number }>> {
  try {
    await getAuthUserId();
    const supabase = await createClient();

    const { data, error } = await supabase.rpc('apply_streak_freeze', { p_date: date });
    if (error) return { error: error.message };

    revalidatePath('/progress');
    return { data: { remainingFreezes: data as number } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------------------------------------------------------------------------
// FETCH TODAY STATS + PROFILE GOAL
// ---------------------------------------------------------------------------
export async function fetchTodayStats(): Promise<
  ActionResult<{
    today: DailyStat | null;
    dailyGoalMinutes: number;
  }>
> {
  try {
    const userId = await getAuthUserId();
    const supabase = await createClient();

    const { data: profile, error: profileError } = await supabase
      .from('user_profiles')
      .select('daily_study_goal_mins, timezone')
      .eq('id', userId)
      .single();
    if (profileError) return { error: profileError.message };

    const { data: stat, error: statError } = await supabase
      .from('daily_stats')
      .select('*')
      .eq('user_id', userId)
      .eq('date', getLocalDate(profile?.timezone ?? 'UTC'))
      .maybeSingle();
    if (statError) return { error: statError.message };

    return {
      data: {
        today: (stat as DailyStat) ?? null,
        dailyGoalMinutes: profile?.daily_study_goal_mins ?? 60,
      },
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
