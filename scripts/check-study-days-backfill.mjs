import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  throw new Error('This check requires a disposable local Supabase stack');
}

const db = new pg.Client({ connectionString: url.href });
const user = randomUUID();
const [deletedCourse, legacySurvivingCourse, survivingCourse] = [randomUUID(), randomUUID(), randomUUID()];

async function addSession(day, course, minutes, modules, finished = true) {
  const { rows: [session] } = await db.query(`
    INSERT INTO public.study_sessions (user_id, course_id, started_at, ended_at, duration_minutes, modules_completed)
    VALUES ($1, $2, $3::date + time '12:00', CASE WHEN $6 THEN $3::date + time '13:00' END, $4, $5)
    RETURNING id
  `, [user, course, day, minutes, modules, finished]);
  return session.id;
}

async function readDay(day) {
  const { rows: [stats] } = await db.query(`
    SELECT total_minutes, session_count, modules_completed, courses_studied, streak_day
    FROM public.daily_stats WHERE user_id = $1 AND date = $2
  `, [user, day]);
  return stats;
}

async function checkDay(day, minutes, sessions, modules, courses, streakDay) {
  assert.deepEqual(await readDay(day), {
    total_minutes: minutes,
    session_count: sessions,
    modules_completed: modules,
    courses_studied: [...courses].sort(),
    streak_day: streakDay,
  }, day);
}

const removeSession = (id) => db.query('DELETE FROM public.study_sessions WHERE id = $1', [id]);

await db.connect();
try {
  const { rowCount } = await db.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'study_sessions' AND column_name = 'study_date'
  `);
  assert.equal(rowCount, 0, 'Run against a fresh stack with migrations 00001 through 00004');
  await db.query("SET TIME ZONE 'UTC'");
  await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [user, `study-backfill-${user}@example.com`]);
  await db.query(`
    INSERT INTO public.courses (id, user_id, title, platform)
    VALUES ($1, $4, 'Deleted course', 'udemy'), ($2, $4, 'Legacy surviving course', 'udemy'),
      ($3, $4, 'Surviving course', 'udemy')
  `, [deletedCourse, legacySurvivingCourse, survivingCourse, user]);

  const days = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'];
  const [history, removed, timerDay, nullable, understated] = days;

  await addSession(history, deletedCourse, 60, 4);
  await addSession(history, legacySurvivingCourse, 5, 1);
  await addSession(removed, deletedCourse, 30, 2);
  await addSession(timerDay, deletedCourse, 60, 4);
  await addSession(timerDay, survivingCourse, 5, 1);
  const active = await addSession(timerDay, survivingCourse, 0, 0, false);
  await db.query('UPDATE public.study_sessions SET duration_minutes = 12 WHERE id = $1', [active]);
  await addSession(nullable, survivingCourse, 10, null);
  const understatedSession = await addSession(understated, survivingCourse, 20, 3);
  await db.query('UPDATE public.daily_stats SET streak_day = total_minutes >= 15 WHERE user_id = $1', [user]);
  await db.query(`
    UPDATE public.daily_stats SET total_minutes = NULL, session_count = NULL, modules_completed = NULL,
      courses_studied = NULL, streak_day = NULL WHERE user_id = $1 AND date = $2;
  `, [user, nullable]);
  await db.query(`
    UPDATE public.daily_stats SET total_minutes = 2, session_count = 0, modules_completed = 1,
      courses_studied = 'null'::jsonb, streak_day = false WHERE user_id = $1 AND date = $2
  `, [user, understated]);
  await db.query('DELETE FROM public.courses WHERE id = $1', [deletedCourse]);

  assert.equal((await readDay(history)).total_minutes, 65);
  const before = await Promise.all(days.map(readDay));
  const migration = await readFile(new URL('../supabase/migrations/00005_local_study_days.sql', import.meta.url), 'utf8');
  await db.query(migration);
  assert.deepEqual(await Promise.all(days.map(readDay)), before);

  await db.query('DELETE FROM public.courses WHERE id = $1', [legacySurvivingCourse]);
  const historicalCourses = [deletedCourse, legacySurvivingCourse];
  await checkDay(history, 65, 2, 5, historicalCourses, true);
  const added = await addSession(history, survivingCourse, 5, 2);
  await checkDay(history, 70, 3, 7, [...historicalCourses, survivingCourse], true);
  await db.query('UPDATE public.study_sessions SET duration_minutes = 9, modules_completed = 3 WHERE id = $1', [added]);
  await checkDay(history, 74, 3, 8, [...historicalCourses, survivingCourse], true);
  await removeSession(added);
  await checkDay(history, 65, 2, 5, historicalCourses, true);

  await addSession(removed, survivingCourse, 4, 0);
  await checkDay(removed, 34, 2, 2, [deletedCourse, survivingCourse], true);
  await db.query(`
    UPDATE public.study_sessions SET ended_at = started_at + interval '20 minutes', duration_minutes = 20
    WHERE id = $1
  `, [active]);
  await checkDay(timerDay, 85, 3, 5, [deletedCourse, survivingCourse], true);
  await addSession(nullable, survivingCourse, 5, 2);
  await checkDay(nullable, 15, 2, 2, [survivingCourse], true);
  await db.query('UPDATE public.study_sessions SET duration_minutes = 22 WHERE id = $1', [understatedSession]);
  await checkDay(understated, 22, 1, 3, [survivingCourse], true);
  console.log('Migration preserves historical totals and streak days across session writes and timer handoff');
} finally {
  await db.end();
}
