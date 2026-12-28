// Demo users for the disposable stack. Refuses to run against anything but localhost.
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
  throw new Error('seed.mjs only runs against a local Supabase');
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

async function addUser(email, name, onboarded = true) {
  const { user } = must(await db.auth.admin.createUser({
    email, password: 'local-password-1', email_confirm: true, user_metadata: { full_name: name },
  }));
  must(await db.from('user_profiles').update({ onboarding_completed: onboarded }).eq('id', user.id));
  return user.id;
}

const alex = await addUser('alex@example.com', 'Alex Demo');
const blair = await addUser('blair@example.com', 'Blair Demo');
await addUser('casey@example.com', 'Casey Demo');
await addUser('new@example.com', 'New Demo', false);

for (const [userId, title] of [[alex, 'React Basics'], [blair, 'Private Course of Blair']]) {
  const course = must(await db.from('courses').insert({
    user_id: userId, title, platform: 'udemy', status: 'in_progress', priority: 1,
    total_modules: 20, completed_modules: 6, total_hours: 30, completed_hours: 9,
    target_completion_date: daysAgo(-60).toISOString().slice(0, 10),
  }).select().single());
  must(await db.from('study_sessions').insert([1, 2, 3, 5, 8].map((n) => ({
    user_id: userId, course_id: course.id, session_type: 'manual',
    started_at: daysAgo(n).toISOString(),
    ended_at: new Date(daysAgo(n).getTime() + 45 * 60000).toISOString(),
    duration_minutes: 45, modules_completed: 1,
  }))));
  must(await db.from('daily_stats').update({ streak_day: true }).eq('user_id', userId));
  // The app has no AI keys here, so AI screens show this saved analysis.
  must(await db.from('ai_analyses').insert({
    user_id: userId, course_id: course.id, analysis_type: 'daily', risk_score: 35, risk_level: 'medium',
    insights: [{ type: 'suggestion', title: 'Steady pace', description: 'Saved demo analysis.', confidence: 0.8 }],
    interventions: [{ type: 'action', message: 'Plan two sessions this week.', priority: 'medium', action_url: null }],
    patterns: { optimal_time: null, avg_session_length: 45, consistency_score: 0.7, preferred_day: null },
    model: 'demo',
  }));
}
must(await db.from('notifications').insert({
  user_id: alex, type: 'reminder', title: 'Time to study React Basics!', message: 'Demo reminder.',
  channels_sent: ['in_app'],
}));
console.log('Seeded alex, blair, casey and new (not onboarded) @example.com, password local-password-1');
