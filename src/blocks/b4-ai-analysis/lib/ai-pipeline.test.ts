import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateObject } from 'ai';
import { createAdminClient } from '@/lib/supabase/admin';
import { createMockSupabaseClient, type MockSupabaseClient } from '@/test/mocks/supabase';
import { runDailyAnalysis } from './ai-pipeline';

vi.mock('@/blocks/b6-notifications/lib/notification-sender', () => ({
  sendToChannels: vi.fn().mockResolvedValue({ channelsSent: [], errors: [] }),
}));

let mock: MockSupabaseClient;

function setAiScore(risk_score: number) {
  vi.mocked(generateObject).mockResolvedValue({
    object: { risk_score, insights: [], interventions: [], patterns: {} },
    usage: { totalTokens: 1 },
  } as never);
}

function setPreviousAlerts(...levels: string[]) {
  mock.__setResult('notifications', 'select', {
    data: levels.map((risk_level) => ({ metadata: { risk_level } })),
    error: null,
  });
}

const alerts = () => mock.__getCalls('notifications', 'insert');

beforeEach(() => {
  mock = createMockSupabaseClient();
  vi.mocked(createAdminClient).mockReturnValue(mock as never);
  mock.__setResult('user_profiles', 'select', {
    data: [{ id: 'u1', timezone: 'Asia/Manila', daily_study_goal_mins: 60 }],
    error: null,
  });
  mock.__setResult('courses', 'select', {
    data: [{ id: 'c1', title: 'Course', priority: 2, completed_modules: 0, total_modules: 10, created_at: new Date().toISOString() }],
    error: null,
  });
  mock.__setResult('study_sessions', 'select', { data: [], error: null });
  mock.__setResult('daily_stats', 'select', { data: [], error: null });
});

describe('runDailyAnalysis', () => {
  it('does not treat a course added today as abandoned', async () => {
    setAiScore(10);
    await runDailyAnalysis();
    expect(mock.__getCalls('ai_analyses', 'insert')[0].data).toMatchObject({ risk_score: 10, risk_level: 'low' });
    expect(alerts()).toHaveLength(0);
  });

  it('alerts the first time a course is at high risk', async () => {
    setAiScore(60);
    await runDailyAnalysis();
    expect(alerts()).toHaveLength(1);
  });

  it.each([
    ['stays quiet when it already alerted at this level', 60, 'high', 0],
    ['alerts again when high becomes critical', 80, 'high', 1],
    ['stays quiet when critical was already sent', 80, 'critical', 0],
  ])('%s', async (_name, score, previous, expected) => {
    setAiScore(score);
    setPreviousAlerts(previous);
    await runDailyAnalysis();
    expect(alerts()).toHaveLength(expected);
  });
});
