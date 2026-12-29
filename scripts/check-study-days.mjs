import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
  throw new Error('This check requires a disposable local Supabase stack');
}

const options = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url.href, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const publicClient = () => createClient(url.href, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
const anonymous = publicClient();
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const refuses = (result, message) => assert.match(result.error?.message ?? '', message);
const denied = (result) => assert.equal(result.error?.code, '42501');
const localDate = (zone, at = new Date()) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(at);
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

const createdUsers = [];
const password = randomUUID();

async function signIn(email) {
  const client = publicClient();
  must(await client.auth.signInWithPassword({ email, password }));
  return client;
}

async function addCourse(user) {
  return must(await user.client.from('courses').insert({
    user_id: user.id, title: 'Study day check', platform: 'udemy',
  }).select('id').single()).id;
}

async function addUser(timezone) {
  const email = `study-check-${randomUUID()}@example.com`;
  const { user: { id } } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  createdUsers.push(id);
  must(await admin.from('user_profiles').update({ timezone, onboarding_completed: true }).eq('id', id));
  const user = { id, email, client: await signIn(email) };
  return { ...user, course: await addCourse(user) };
}

async function addSession(user, date, minutes, overrides = {}) {
  return must(await user.client.from('study_sessions').insert({
    user_id: user.id, course_id: user.course, study_date: date,
    started_at: `${date}T12:00:00Z`, ended_at: `${date}T13:00:00Z`,
    duration_minutes: minutes, modules_completed: 1, ...overrides,
  }).select().single());
}

async function updateSession(user, id, updates) {
  return must(await user.client.from('study_sessions').update(updates).eq('id', id).select().single());
}

async function deleteSession(user, id) {
  must(await user.client.from('study_sessions').delete().eq('id', id));
}

async function readDay(user, date) {
  return must(await user.client.from('daily_stats')
    .select('total_minutes,session_count,modules_completed,courses_studied,frozen,streak_day')
    .eq('date', date).maybeSingle());
}

const balance = async (user) => must(await user.client.rpc('get_streak_freeze_balance'));
const freeze = (user) => user.client.rpc('apply_streak_freeze');
const grant = async (user, count, month) => must(await admin.from('streak_freeze_balances')
  .update({ balance: count, granted_month: month }).eq('user_id', user.id));

try {
  const utc = await addUser('UTC');
  const today = localDate('UTC');
  const yesterday = shift(today, -1);
  const previous = shift(today, -2);
  assert.equal(await readDay(utc, today), null);
  const first = await addSession(utc, today, 14);
  assert.deepEqual(await readDay(utc, today), {
    total_minutes: 14, session_count: 1, modules_completed: 1,
    courses_studied: [utc.course], frozen: false, streak_day: false,
  });
  const second = await addSession(utc, today, 1);
  assert.deepEqual(await readDay(utc, today), {
    total_minutes: 15, session_count: 2, modules_completed: 2,
    courses_studied: [utc.course], frozen: false, streak_day: true,
  });
  const otherCourse = await addCourse(utc);
  await addSession(utc, today, 5, { course_id: otherCourse });
  assert.equal((await readDay(utc, today)).courses_studied.length, 2);
  await deleteSession(utc, first.id);
  await deleteSession(utc, second.id);
  assert.equal((await readDay(utc, today)).total_minutes, 5);
  await addSession(utc, today, 20);
  const beforeCourseDelete = await readDay(utc, today);
  must(await utc.client.from('courses').delete().eq('id', otherCourse));
  assert.deepEqual(await readDay(utc, today), beforeCourseDelete);
  must(await admin.rpc('refresh_local_daily_stats'));
  assert.deepEqual(await readDay(utc, today), beforeCourseDelete);
  const lone = await addSession(utc, previous, 15);
  await deleteSession(utc, lone.id);
  assert.deepEqual(await readDay(utc, previous), {
    total_minutes: 0, session_count: 0, modules_completed: 0,
    courses_studied: [], frozen: false, streak_day: false,
  });
  console.log('Rollup totals, threshold, distinct courses, session deletion and course history passed');

  const zones = [
    ['America/Los_Angeles', '2026-03-10T07:00:00Z'],
    ['Asia/Manila', '2026-03-09T16:00:00Z'],
    ['Pacific/Auckland', '2026-03-09T11:00:00Z'],
  ];
  for (const [zone, midnight] of zones) {
    const user = await addUser(zone);
    for (const offset of [-60000, 60000]) {
      const at = new Date(Date.parse(midnight) + offset);
      const day = localDate(zone, at);
      const timer = await addSession(user, day, 0, {
        started_at: at.toISOString(), ended_at: null, session_type: 'timer',
      });
      assert.equal(timer.study_date, day);
      assert.equal(await readDay(user, day), null);
      await updateSession(user, timer.id, { ended_at: at.toISOString(), duration_minutes: 20 });
      assert.equal((await readDay(user, day)).total_minutes, 20);
    }
    const manual = await addSession(user, '2026-03-02', 16, { started_at: '2026-03-02T23:30:00Z' });
    assert.equal(manual.study_date, '2026-03-02');
    const oldManual = await addSession(user, '2026-03-01', 20, { study_date: undefined });
    assert.equal(oldManual.study_date, '2026-03-01');
    const oldTimer = await addSession(user, '2026-03-11', 0, {
      started_at: '2026-03-11T23:30:00Z', study_date: undefined, ended_at: null, session_type: 'timer',
    });
    assert.equal(oldTimer.study_date, '2026-03-11');
    assert.equal((await readDay(user, '2026-03-11')).session_count, 1);
    await updateSession(user, oldTimer.id, { ended_at: '2026-03-12T00:00:00Z', duration_minutes: 20 });
    assert.equal((await readDay(user, '2026-03-11')).session_count, 1);
    assert.equal(await readDay(user, '2026-03-12'), null);
  }
  for (const timezone of [null, '', 'Invalid/Zone', '+08:00']) {
    assert.equal(must(await admin.rpc('local_study_date', {
      p_at: '2026-03-09T23:30:00Z', p_timezone: timezone,
    })), '2026-03-09');
  }
  console.log('Local midnight, manual dates, legacy UTC inserts and timer handoff passed');

  refuses(await freeze(utc), /no streak to save/i);
  assert.equal(await balance(utc), 1);
  await addSession(utc, previous, 20);
  const low = await addSession(utc, yesterday, 5);
  const month = today.slice(0, 7) + '-01';
  await grant(utc, 0, month);
  refuses(await freeze(utc), /no streak freezes remaining/i);
  assert.equal((await readDay(utc, yesterday)).frozen, false);
  await grant(utc, 2, month);
  const secondLogin = await signIn(utc.email);
  const attempts = await Promise.all([freeze(utc), secondLogin.rpc('apply_streak_freeze')]);
  assert.deepEqual(attempts.filter((result) => !result.error).map((result) => result.data), [1]);
  refuses(attempts.find((result) => result.error), /already counts/i);
  assert.equal(await balance(utc), 1);
  await updateSession(utc, low.id, { duration_minutes: 7 });
  must(await admin.rpc('refresh_study_day', { p_user_id: utc.id, p_date: yesterday, p_preserve_legacy: true }));
  assert.deepEqual(await readDay(utc, yesterday), {
    total_minutes: 7, session_count: 1, modules_completed: 1,
    courses_studied: [utc.course], frozen: true, streak_day: true,
  });
  await deleteSession(utc, low.id);
  assert.equal((await readDay(utc, yesterday)).streak_day, true);
  const earlierMonth = (months) => {
    const date = new Date(month + 'T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() - months);
    return date.toISOString().slice(0, 10);
  };
  for (const [saved, elapsedMonths, expected] of [[0, 0, 0], [0, 1, 1], [0, 6, 2], [2, 1, 2]]) {
    await grant(utc, saved, earlierMonth(elapsedMonths));
    assert.equal(await balance(utc), expected);
  }
  console.log('Freeze refusals, concurrent spending, recalculation and monthly grants passed');

  const other = await addUser('Asia/Manila');
  assert.equal(await balance(other), 1);
  assert.deepEqual(must(await other.client.from('streak_freeze_balances').select('user_id')), [{ user_id: other.id }]);
  refuses(await freeze(other), /no streak to save/i);
  assert.equal(await balance(utc), 2);
  for (const client of [other.client, anonymous]) {
    denied(await client.from('streak_freeze_balances').update({ balance: 0 }).eq('user_id', utc.id).select());
    denied(await client.from('streak_freeze_balances').insert({ user_id: utc.id, granted_month: month }).select());
    denied(await client.from('streak_freeze_balances').delete().eq('user_id', utc.id).select());
    denied(await client.rpc('refresh_local_daily_stats'));
    denied(await client.rpc('refresh_study_day', { p_user_id: utc.id, p_date: yesterday, p_preserve_legacy: false }));
    denied(await client.rpc('local_study_date', { p_at: new Date().toISOString(), p_timezone: 'UTC' }));
    denied(await client.rpc('available_streak_freezes', { p_balance: 2, p_granted_month: month, p_today: today }));
  }
  denied(await anonymous.from('streak_freeze_balances').select());
  denied(await anonymous.rpc('get_streak_freeze_balance'));
  denied(await anonymous.rpc('apply_streak_freeze'));
  console.log('Direct authenticated and anonymous balance access and function grants passed');
} finally {
  for (const id of createdUsers) must(await admin.auth.admin.deleteUser(id));
}
