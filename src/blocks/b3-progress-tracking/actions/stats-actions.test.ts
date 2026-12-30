import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setMockUser, clearMockUser } from '@/test/helpers/auth';
import { buildDailyStat } from '@/test/factories';
import type { MockSupabaseClient } from '@/test/mocks/supabase';

let mockClient: MockSupabaseClient;

beforeEach(async () => {
  vi.clearAllMocks();
  mockClient = await setMockUser();
});

afterEach(() => vi.useRealTimers());

describe('fetchDailyStats', () => {
  it('returns stats ordered by date ascending', async () => {
    const stats = [
      buildDailyStat({ date: '2024-06-14', total_minutes: 30 }),
      buildDailyStat({ date: '2024-06-15', total_minutes: 60 }),
    ];
    mockClient.__setTableResult('daily_stats', { data: stats, error: null });

    const { fetchDailyStats } = await import('./stats-actions');
    const result = await fetchDailyStats('2024-06-14', '2024-06-15');

    expect(result.data).toHaveLength(2);
    expect(result.data![0].date).toBe('2024-06-14');
    expect(result.data![1].date).toBe('2024-06-15');
    expect(result.data![0].total_minutes).toBe(30);
    expect(result.data![1].total_minutes).toBe(60);
  });

  it('returns empty array when no stats exist', async () => {
    mockClient.__setTableResult('daily_stats', { data: [], error: null });

    const { fetchDailyStats } = await import('./stats-actions');
    const result = await fetchDailyStats('2024-06-14', '2024-06-15');
    expect(result.data).toEqual([]);
  });

  it('returns error on DB failure', async () => {
    mockClient.__setTableResult('daily_stats', { data: null, error: { message: 'DB error' } });

    const { fetchDailyStats } = await import('./stats-actions');
    const result = await fetchDailyStats('2024-06-14', '2024-06-15');
    expect(result.error).toBe('DB error');
  });
});

describe('fetchStreakData', () => {
  it('returns daily stats, effective balance and profile goal', async () => {
    const stats = [
      buildDailyStat({ date: '2024-06-15', streak_day: true }),
      buildDailyStat({ date: '2024-06-14', streak_day: true }),
    ];
    mockClient.__setTableResult('daily_stats', { data: stats, error: null });
    mockClient.__setTableResult('user_profiles', {
      data: { timezone: 'Asia/Manila', daily_study_goal_mins: 45 },
      error: null,
    });

    mockClient.rpc.mockResolvedValueOnce({ data: 2, error: null });
    const { fetchStreakData } = await import('./stats-actions');
    const result = await fetchStreakData();

    expect(result.data!.dailyStats).toHaveLength(2);
    expect(result.data!.freezeCount).toBe(2);
    expect(result.data!.dailyGoalMinutes).toBe(45);
  });

  it('returns database errors instead of dropping the balance or the goal', async () => {
    mockClient.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Could not load balance' } });
    const { fetchStreakData } = await import('./stats-actions');
    expect(await fetchStreakData()).toEqual({ error: 'Could not load balance' });
  });

  it('returns error when unauthenticated', async () => {
    await clearMockUser();

    const { fetchStreakData } = await import('./stats-actions');
    const result = await fetchStreakData();
    expect(result.error).toBe('Unauthorized');
  });
});

describe('applyStreakFreeze', () => {
  it('lets the database spend for local yesterday without client-supplied ids or dates', async () => {
    mockClient.rpc.mockResolvedValueOnce({ data: 0, error: null });

    const { applyStreakFreeze } = await import('./stats-actions');
    expect(await applyStreakFreeze()).toEqual({ data: { remainingFreezes: 0 } });
    expect(mockClient.rpc).toHaveBeenCalledExactlyOnceWith('apply_streak_freeze');
  });

  it('returns an eligibility error from the database', async () => {
    const message = 'There is no streak to save';
    mockClient.rpc.mockResolvedValueOnce({ data: null, error: { message } });

    const { applyStreakFreeze } = await import('./stats-actions');
    expect(await applyStreakFreeze()).toEqual({ error: message });
  });

  it('returns error when unauthenticated', async () => {
    await clearMockUser();
    const { applyStreakFreeze } = await import('./stats-actions');
    expect(await applyStreakFreeze()).toEqual({ error: 'Unauthorized' });
  });
});

describe('fetchTodayStats', () => {
  it('returns today stat and daily goal from profile', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T16:00:00Z'));
    const stat = buildDailyStat({ date: '2026-12-29', total_minutes: 45, session_count: 3 });
    mockClient.__setTableResult('daily_stats', { data: stat, error: null });
    mockClient.__setTableResult('user_profiles', {
      data: { daily_study_goal_mins: 90, timezone: 'Asia/Manila' },
      error: null,
    });

    const { fetchTodayStats } = await import('./stats-actions');
    const result = await fetchTodayStats();

    expect(result.data!.today).toBeDefined();
    expect(result.data!.today!.total_minutes).toBe(45);
    expect(result.data!.today!.session_count).toBe(3);
    expect(result.data!.dailyGoalMinutes).toBe(90);
    expect(result.data!.todayDate).toBe('2026-12-29');
  });

  it('returns null for today stats when no stats exist, with default goal', async () => {
    mockClient.__setTableResult('daily_stats', { data: null, error: null });
    mockClient.__setTableResult('user_profiles', { data: null, error: null });

    const { fetchTodayStats } = await import('./stats-actions');
    const result = await fetchTodayStats();

    expect(result.data!.today).toBeNull();
    expect(result.data!.dailyGoalMinutes).toBe(60); // default
  });

  it('returns error when unauthenticated', async () => {
    await clearMockUser();

    const { fetchTodayStats } = await import('./stats-actions');
    const result = await fetchTodayStats();
    expect(result.error).toBe('Unauthorized');
  });
});
