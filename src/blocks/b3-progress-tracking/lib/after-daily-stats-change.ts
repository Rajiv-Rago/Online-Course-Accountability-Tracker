import { revalidatePath } from 'next/cache';
import type { createClient } from '@/lib/supabase/server';
import { STREAK_THRESHOLD_MINUTES } from '@/lib/streak-calculator';
import { checkAchievements } from '@/blocks/b7-social/actions/achievement-actions';
import { sendToChannels } from '@/blocks/b6-notifications/lib/notification-sender';

export async function afterDailyStatsChange(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  date: string
) {
  const { data, error } = await supabase
    .from('daily_stats')
    .select('total_minutes')
    .eq('user_id', userId)
    .eq('date', date)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const achievements = await checkAchievements('daily_stats_updated');

  const totalMinutes = data?.total_minutes ?? 0;
  const streakDay = totalMinutes >= STREAK_THRESHOLD_MINUTES;
  // Create streak_warning notification if user had a streak but didn't study enough today
  if (!streakDay && totalMinutes > 0) {
    // Only warn if they were on a streak (check yesterday)
    const yesterday = new Date(new Date(date).getTime() - 86400000)
      .toISOString()
      .split('T')[0];
    const { data: yesterdayStats, error: yesterdayError } = await supabase
      .from('daily_stats')
      .select('streak_day')
      .eq('user_id', userId)
      .eq('date', yesterday)
      .maybeSingle();

    if (yesterdayError) throw new Error(yesterdayError.message);
    if (yesterdayStats?.streak_day) {
      const remaining = STREAK_THRESHOLD_MINUTES - totalMinutes;
      const { data: streakNotif, error: notificationError } = await supabase.from('notifications').insert({
        user_id: userId,
        type: 'streak_warning',
        title: 'Streak at risk!',
        message: `You need ${remaining} more minutes today to keep your streak alive.`,
        action_url: '/progress',
        channels_sent: ['in_app'],
      }).select().single();

      if (notificationError) throw new Error(notificationError.message);
      if (streakNotif) {
        const delivery = await sendToChannels(streakNotif);
        if (delivery.errors.length) throw new Error(delivery.errors.join(', '));
      }
    }
  }
  if (achievements.error) throw new Error(achievements.error);
}

export async function runSessionFollowups(
  ...steps: Array<() => Promise<void | { error?: string }> | void>
): Promise<{ warning?: string }> {
  let warning: string | undefined;
  for (const step of [...steps, () => {
    revalidatePath('/progress');
    revalidatePath('/courses');
  }]) {
    try {
      const result = await step();
      if (result?.error) throw new Error(result.error);
    } catch (error) {
      console.error('Session follow-up failed', error);
      warning = 'Some related updates failed.';
    }
  }
  return warning ? { warning } : {};
}
