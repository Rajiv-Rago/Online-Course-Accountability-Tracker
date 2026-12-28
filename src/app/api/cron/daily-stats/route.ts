import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getLocalDate } from '@/lib/dates';
import { recalculateDailyStats } from '@/blocks/b3-progress-tracking/lib/daily-stats';

const LOOKBACK_MS = 48 * 60 * 60 * 1000;

/**
 * Safety net for daily_stats: rebuilds every local day that had a session in
 * the last 48 hours, which covers a full day in every timezone.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const supabase = createAdminClient();

    const { data: sessions, error: sessionsError } = await supabase
      .from('study_sessions')
      .select('user_id, started_at, user_profiles!inner(timezone)')
      .gte('started_at', new Date(Date.now() - LOOKBACK_MS).toISOString())
      .not('ended_at', 'is', null);

    if (sessionsError) {
      return NextResponse.json({ error: sessionsError.message }, { status: 500 });
    }

    const days = new Map<string, { userId: string; date: string; timezone: string }>();
    for (const session of sessions ?? []) {
      const profile = session.user_profiles as unknown as { timezone: string | null } | null;
      const timezone = profile?.timezone ?? 'UTC';
      const date = getLocalDate(timezone, new Date(session.started_at));
      days.set(`${session.user_id}:${date}`, { userId: session.user_id, date, timezone });
    }

    let processed = 0;
    let errors = 0;

    for (const { userId, date, timezone } of Array.from(days.values())) {
      try {
        const { error } = await recalculateDailyStats(supabase, userId, date, timezone);
        if (error) errors++;
        else processed++;
      } catch {
        errors++;
      }
    }

    return NextResponse.json({
      message: 'Daily stats aggregation complete',
      daysProcessed: processed,
      errors,
    });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}
