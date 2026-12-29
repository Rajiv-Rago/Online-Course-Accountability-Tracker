'use client';

import { useQuery } from '@tanstack/react-query';
import { shiftStudyDate, studyWeekStart } from '@/lib/study-day';
import type { DailyStat } from '@/lib/types';
import { fetchDailyStats, fetchTodayStats } from '../actions/stats-actions';
import { aggregateWeek, compareWeeks, type WeeklyAggregate } from '../lib/stats-aggregator';

export interface DailyStatsData {
  today: DailyStat | null;
  todayDate: string;
  weekStart: string;
  thisWeek: DailyStat[];
  lastWeek: DailyStat[];
  thisWeekAggregate: WeeklyAggregate;
  lastWeekAggregate: WeeklyAggregate;
  comparison: { minutesDelta: number; sessionsDelta: number; activeDaysDelta: number };
  dailyGoalMinutes: number;
  goalProgress: number;
}

export function useDailyStats() {
  return useQuery({
    queryKey: ['daily-stats'],
    queryFn: async (): Promise<DailyStatsData> => {
      const todayResult = await fetchTodayStats();
      if (todayResult.error) throw new Error(todayResult.error);
      const { today, todayDate, dailyGoalMinutes } = todayResult.data!;
      const weekStart = studyWeekStart(todayDate);
      const result = await fetchDailyStats(shiftStudyDate(weekStart, -7), todayDate);
      if (result.error) throw new Error(result.error);
      const thisWeek = (result.data ?? []).filter((day) => day.date >= weekStart);
      const lastWeek = (result.data ?? []).filter((day) => day.date < weekStart);

      const thisWeekAggregate = aggregateWeek(thisWeek);
      const lastWeekAggregate = aggregateWeek(lastWeek);
      const comparison = compareWeeks(thisWeekAggregate, lastWeekAggregate);

      const goalProgress =
        dailyGoalMinutes > 0
          ? (today?.total_minutes ?? 0) / dailyGoalMinutes
          : 0;

      return {
        today,
        todayDate,
        weekStart,
        thisWeek,
        lastWeek,
        thisWeekAggregate,
        lastWeekAggregate,
        comparison,
        dailyGoalMinutes,
        goalProgress,
      };
    },
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}
