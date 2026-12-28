-- =============================================================================
-- 00005_streak_freezes_and_local_days.sql
-- 1. Restores streak freezes: 00002 dropped the column the app still uses.
-- 2. Records which days were frozen, so recalculating a day keeps its freeze.
-- 3. Assigns study sessions to days in the user's timezone instead of UTC.
-- =============================================================================

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS streak_freeze_count INTEGER NOT NULL DEFAULT 3
    CHECK (streak_freeze_count >= 0);

COMMENT ON COLUMN public.user_profiles.streak_freeze_count IS 'Remaining streak-freeze tokens the user can spend.';

ALTER TABLE public.daily_stats
  ADD COLUMN IF NOT EXISTS frozen BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.daily_stats.frozen IS 'True when a streak freeze was spent on this day.';

-- ---------------------------------------------------------------------------
-- The calendar day a moment falls on for a user. Unknown timezones use UTC.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.user_local_date(p_user_id UUID, p_at TIMESTAMPTZ)
RETURNS DATE AS $$
DECLARE
  tz TEXT;
BEGIN
  SELECT timezone INTO tz FROM public.user_profiles WHERE id = p_user_id;
  RETURN (p_at AT TIME ZONE COALESCE(tz, 'UTC'))::date;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN (p_at AT TIME ZONE 'UTC')::date;
END;
$$ LANGUAGE plpgsql STABLE SET search_path = '';

-- ---------------------------------------------------------------------------
-- Same trigger function as 00001, except for how session_date is derived.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_study_session_aggregate()
RETURNS TRIGGER AS $$
DECLARE
  session_date DATE;
  course_uuid  TEXT;
BEGIN
  session_date := public.user_local_date(NEW.user_id, NEW.started_at);
  course_uuid  := NEW.course_id::text;

  INSERT INTO public.daily_stats (user_id, date, total_minutes, session_count, modules_completed, courses_studied, streak_day)
  VALUES (
    NEW.user_id,
    session_date,
    NEW.duration_minutes,
    1,
    NEW.modules_completed,
    jsonb_build_array(course_uuid),
    false  -- streak_day is evaluated separately
  )
  ON CONFLICT (user_id, date)
  DO UPDATE SET
    total_minutes     = daily_stats.total_minutes     + EXCLUDED.total_minutes,
    session_count     = daily_stats.session_count     + EXCLUDED.session_count,
    modules_completed = daily_stats.modules_completed + EXCLUDED.modules_completed,
    courses_studied   = (
      SELECT jsonb_agg(DISTINCT val)
      FROM (
        SELECT val FROM jsonb_array_elements(daily_stats.courses_studied) AS val
        UNION
        SELECT val FROM jsonb_array_elements(EXCLUDED.courses_studied) AS val
      ) sub
    ),
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- ---------------------------------------------------------------------------
-- Spend one freeze on yesterday and return how many are left. Everything
-- happens in one transaction, so a rejected freeze is never spent.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_streak_freeze(p_date DATE)
RETURNS INTEGER AS $$
DECLARE
  uid       UUID := auth.uid();
  remaining INTEGER;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_date IS DISTINCT FROM public.user_local_date(uid, now()) - 1 THEN
    RAISE EXCEPTION 'A streak freeze can only be used for yesterday';
  END IF;

  -- Locks the profile row, so concurrent requests run one after the other
  UPDATE public.user_profiles
    SET streak_freeze_count = streak_freeze_count - 1
    WHERE id = uid AND streak_freeze_count > 0
    RETURNING streak_freeze_count INTO remaining;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No streak freezes remaining';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.daily_stats
    WHERE user_id = uid AND date = p_date AND streak_day
  ) THEN
    RAISE EXCEPTION 'Yesterday already counts towards your streak';
  END IF;

  INSERT INTO public.daily_stats (user_id, date, streak_day, frozen)
  VALUES (uid, p_date, true, true)
  ON CONFLICT (user_id, date)
  DO UPDATE SET streak_day = true, frozen = true;

  RETURN remaining;
END;
$$ LANGUAGE plpgsql SET search_path = '';
