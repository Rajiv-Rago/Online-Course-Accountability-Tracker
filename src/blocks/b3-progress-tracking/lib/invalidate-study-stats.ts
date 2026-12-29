import type { QueryClient } from '@tanstack/react-query';

export function invalidateStudyStats(queryClient: QueryClient) {
  for (const key of ['streak', 'daily-stats', 'dashboard', 'leaderboard', 'achievements']) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
  queryClient.invalidateQueries({ queryKey: ['viz', 'heatmap'] });
}
