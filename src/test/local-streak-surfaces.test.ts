import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { generateObject } from 'ai';
import { fetchStreakData } from '@/blocks/b3-progress-tracking/actions/stats-actions';
import { runDailyAnalysis, generateWeeklyReports } from '@/blocks/b4-ai-analysis/lib/ai-pipeline';
import { getDashboardData } from '@/blocks/b5-dashboard/actions/dashboard-actions';
import { calculateStreak } from '@/blocks/b5-dashboard/lib/dashboard-utils';
import { getAchievements } from '@/blocks/b7-social/actions/achievement-actions';
import { getBuddyActivity } from '@/blocks/b7-social/actions/buddy-actions';
import { getWeeklyLeaderboard } from '@/blocks/b7-social/actions/leaderboard-actions';
import { calculateStreaks } from '@/lib/streak-calculator';
import { shiftStudyDate, studyDate } from '@/lib/study-day';
import { buildCourse, buildDailyStat, buildProfile } from './factories';
import { DEFAULT_USER, setMockAdminClient, setMockUser } from './helpers/auth';

const buddyId = '00000000-0000-0000-0000-000000000002';
const timezone = 'Asia/Manila';
const localToday = '2026-02-20';

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-02-19T16:01:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('streaks across app surfaces', () => {
  it.each([
    { label: '365 days with a partial day today', gap: 0, streak: 365 },
    { label: 'a missing day in a recent streak', gap: 3, streak: 2 },
    { label: 'a missed yesterday', gap: 1, streak: 0 },
  ])('agrees for $label', async ({ gap, streak }) => {
    const rows = [
      buildDailyStat({ date: localToday, streak_day: false, total_minutes: 5 }),
      ...Array.from({ length: 365 }, (_, i) => i + 1)
        .filter((offset) => offset !== gap)
        .map((offset) => buildDailyStat({
          date: shiftStudyDate(localToday, -offset),
          streak_day: true,
          frozen: offset === 2,
          total_minutes: offset === 2 ? 0 : 30,
        })),
    ];
    const profile = buildProfile({ timezone, daily_study_goal_mins: 90 });
    const course = buildCourse({ target_completion_date: null });
    const client = await setMockUser();
    const admin = await setMockAdminClient();

    client.__setTableResult('user_profiles', { data: profile, error: null });
    client.__setTableResult('daily_stats', { data: rows, error: null });
    client.__setTableResult('study_buddies', { data: { id: 'accepted-relationship' }, error: null });
    client.rpc.mockResolvedValue({ data: 1, error: null });
    admin.__setTableResult('user_profiles', { data: { ...profile, id: buddyId }, error: null });
    admin.__setTableResult('daily_stats', { data: rows, error: null });
    admin.__setTableResult('courses', { data: [course], error: null });

    const progress = (await fetchStreakData()).data!;
    expect(progress.todayDate).toBe(localToday);
    expect(calculateStreaks(progress.dailyStats, progress.todayDate).currentStreak).toBe(streak);
    const dashboard = (await getDashboardData()).data!;
    expect(calculateStreak(dashboard.dailyStats, dashboard.profile.timezone)).toBe(streak);
    const buddy = (await getBuddyActivity(buddyId)).data!;
    expect(buddy.streak).toBe(streak);
    expect(buddy.profile).not.toHaveProperty('timezone');
    const achievements = (await getAchievements()).data!;
    expect(achievements.locked.find(({ achievement_type }) => achievement_type === 'streak_100')?.current)
      .toBe(Math.min(100, streak));

    client.__setTableResult('study_buddies', {
      data: [{ requester_id: DEFAULT_USER.id, recipient_id: buddyId }], error: null,
    });
    admin.__setTableResult('user_profiles', {
      data: [{ ...profile, id: DEFAULT_USER.id, notify_weekly_report: false }, { ...profile, id: buddyId }],
      error: null,
    });
    expect((await getWeeklyLeaderboard()).data?.map((entry) => entry.streak)).toEqual([streak, streak]);

    admin.__setTableResult('user_profiles', { data: [{ ...profile, notify_weekly_report: false }], error: null });
    expect(await runDailyAnalysis()).toMatchObject({ processed: 1, errors: 0 });
    expect(await generateWeeklyReports()).toMatchObject({ processed: 1, errors: 0 });
    expect(vi.mocked(generateObject).mock.calls.map(([request]) => request.prompt)).toEqual([
      expect.stringContaining(`Current streak: ${streak} days`),
      expect.stringContaining(`Current streak: ${streak} days`),
    ]);
  });

  it('uses the user zone at midnight and UTC for an invalid zone', () => {
    expect(studyDate(timezone)).toBe(localToday);
    expect(studyDate('America/Los_Angeles')).toBe('2026-02-19');
    expect(studyDate('invalid/zone')).toBe('2026-02-19');
  });
});
