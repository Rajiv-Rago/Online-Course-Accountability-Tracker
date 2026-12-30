import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setMockUser } from '@/test/helpers/auth';
import { DailyStatsSummary } from './daily-stats-summary';

describe('DailyStatsSummary', () => {
  it('shows the daily goal configured in the signed-in profile', async () => {
    const supabase = await setMockUser();
    supabase.__setTableResult('user_profiles', {
      data: { daily_study_goal_mins: 90, timezone: 'Asia/Manila' },
      error: null,
    });
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <DailyStatsSummary />
      </QueryClientProvider>
    );

    expect(await screen.findByText('0% (0m/1h 30m)')).toBeInTheDocument();
  });
});
