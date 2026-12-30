'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { ActionResult, LeaderboardEntry } from '@/lib/types';
import { getCurrentWeekRange, rankEntries } from '../lib/leaderboard-calculator';
import { readCurrentStreak } from '@/lib/supabase/read-streak';
import { shiftStudyDate, studyDate } from '@/lib/study-day';

// =============================================================================
// getWeeklyLeaderboard
// =============================================================================

export async function getWeeklyLeaderboard(): Promise<ActionResult<LeaderboardEntry[]>> {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: 'Unauthorized' };

    // Get all accepted buddy IDs
    const { data: buddyRows, error: buddyError } = await supabase
      .from('study_buddies')
      .select('requester_id, recipient_id')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${user.id},recipient_id.eq.${user.id}`);

    if (buddyError) return { error: buddyError.message };

    const participantIds = new Set<string>([user.id]);
    for (const row of buddyRows ?? []) {
      participantIds.add(row.requester_id === user.id ? row.recipient_id : row.requester_id);
    }

    const ids = Array.from(participantIds);
    const { start, end } = getCurrentWeekRange();

    const admin = createAdminClient();

    const [profilesResult, sessionsResult] = await Promise.all([
      admin
        .from('user_profiles')
        .select('id, display_name, avatar_url, timezone')
        .in('id', ids),
      admin
        .from('study_sessions')
        .select('user_id, duration_minutes')
        .in('user_id', ids)
        .gte('started_at', `${start}T00:00:00Z`)
        .lt('started_at', `${shiftStudyDate(end, 1)}T00:00:00Z`),
    ]);
    if (profilesResult.error) return { error: profilesResult.error.message };
    if (sessionsResult.error) return { error: sessionsResult.error.message };
    const profileMap = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));

    // Aggregate sessions per user
    const sessionAgg = new Map<string, { minutes: number; count: number }>();
    for (const s of sessionsResult.data ?? []) {
      const existing = sessionAgg.get(s.user_id) ?? { minutes: 0, count: 0 };
      existing.minutes += s.duration_minutes;
      existing.count += 1;
      sessionAgg.set(s.user_id, existing);
    }

    const now = new Date();
    const entries = await Promise.all(ids.map(async (id): Promise<Omit<LeaderboardEntry, 'rank'>> => {
      const profile = profileMap.get(id);
      const agg = sessionAgg.get(id) ?? { minutes: 0, count: 0 };
      const streak = await readCurrentStreak(admin, id, studyDate(profile?.timezone, now));

      return {
        user_id: id,
        name: profile?.display_name || 'Unknown',
        avatar_url: profile?.avatar_url ?? null,
        hours_this_week: Math.round((agg.minutes / 60) * 10) / 10,
        sessions_this_week: agg.count,
        streak,
      };
    }));

    return { data: rankEntries(entries) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
