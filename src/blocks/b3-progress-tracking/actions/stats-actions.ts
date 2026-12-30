'use server';

import { createClient } from '@/lib/supabase/server';
import { checkAchievements } from '@/blocks/b7-social/actions/achievement-actions';
import { revalidatePath } from 'next/cache';
import type { ActionResult, DailyStat } from '@/lib/types';
import { STREAK_HISTORY_DAYS } from '@/lib/streak-calculator';
import { shiftStudyDate, studyDate } from '@/lib/study-day';
import { z } from 'zod';

async function getAuthUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('Unauthorized');
  return { supabase, userId: user.id };
}

async function getDailyStatsContext(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('timezone, daily_study_goal_mins')
    .eq('id', userId)
    .single();
  if (error) throw new Error(error.message);
  return {
    todayDate: studyDate(profile?.timezone),
    dailyGoalMinutes: profile?.daily_study_goal_mins ?? 60,
  };
}

export async function fetchDailyStats(
  startDate: string,
  endDate: string
): Promise<ActionResult<DailyStat[]>> {
  try {
    const dates = z.object({ startDate: z.string().date(), endDate: z.string().date() });
    const range = dates.parse({ startDate, endDate });
    const { supabase, userId } = await getAuthUser();

    const { data, error } = await supabase
      .from('daily_stats')
      .select('*')
      .eq('user_id', userId)
      .gte('date', range.startDate)
      .lte('date', range.endDate)
      .order('date', { ascending: true });

    if (error) return { error: error.message };
    return { data: (data ?? []) as DailyStat[] };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function fetchStreakData(): Promise<
  ActionResult<{ dailyStats: DailyStat[]; freezeCount: number; dailyGoalMinutes: number; todayDate: string }>
> {
  try {
    const { supabase, userId } = await getAuthUser();
    const { todayDate, dailyGoalMinutes } = await getDailyStatsContext(supabase, userId);
    const [stats, balance] = await Promise.all([
      supabase
        .from('daily_stats')
        .select('*')
        .eq('user_id', userId)
        .gte('date', shiftStudyDate(todayDate, -STREAK_HISTORY_DAYS))
        .lte('date', todayDate)
        .order('date', { ascending: false }),
      supabase.rpc('get_streak_freeze_balance'),
    ]);
    if (stats.error) return { error: stats.error.message };
    if (balance.error) return { error: balance.error.message };
    if (balance.data === null) return { error: 'Could not load your streak freeze balance' };

    return { data: { dailyStats: stats.data ?? [], freezeCount: balance.data, dailyGoalMinutes, todayDate } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function applyStreakFreeze(): Promise<ActionResult<{ remainingFreezes: number }>> {
  try {
    const { supabase } = await getAuthUser();
    const { data, error } = await supabase.rpc('apply_streak_freeze');
    if (error) return { error: error.message };

    await checkAchievements('daily_stats_updated');
    revalidatePath('/progress');
    return { data: { remainingFreezes: data } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function fetchTodayStats(): Promise<
  ActionResult<{ today: DailyStat | null; dailyGoalMinutes: number; todayDate: string }>
> {
  try {
    const { supabase, userId } = await getAuthUser();
    const { todayDate, dailyGoalMinutes } = await getDailyStatsContext(supabase, userId);
    const { data, error } = await supabase
      .from('daily_stats')
      .select('*')
      .eq('user_id', userId)
      .eq('date', todayDate)
      .maybeSingle();
    if (error) return { error: error.message };

    return { data: { today: data, dailyGoalMinutes, todayDate } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
