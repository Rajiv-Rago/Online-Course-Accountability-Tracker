'use client';

import { invalidateStudyStats } from '../lib/invalidate-study-stats';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { calculateStreaks } from '@/lib/streak-calculator';
import type { DailyStat } from '@/lib/types';
import { fetchStreakData, applyStreakFreeze } from '../actions/stats-actions';

export interface StreakData {
  todayDate: string;
  dailyStats: DailyStat[];
  currentStreak: number;
  longestStreak: number;
  freezeCount: number;
  lastStudyDate: string | null;
  isStudiedToday: boolean;
  dailyGoalMinutes: number;
}

export function useStreak() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['streak'],
    queryFn: async (): Promise<StreakData> => {
      const result = await fetchStreakData();
      if (result.error) throw new Error(result.error);

      const { dailyStats, freezeCount, dailyGoalMinutes, todayDate } = result.data!;
      return { ...calculateStreaks(dailyStats, todayDate), dailyStats, freezeCount, dailyGoalMinutes, todayDate };
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const freezeMutation = useMutation({
    mutationFn: () => applyStreakFreeze(),
    onSuccess: (result) => {
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success(
          `Streak freeze applied! ${result.data!.remainingFreezes} remaining`
        );
        invalidateStudyStats(queryClient);
      }
    },
    onError: (error) => toast.error(error.message),
  });

  return {
    data: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error,
    applyFreeze: freezeMutation,
  };
}
