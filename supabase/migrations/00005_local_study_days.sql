BEGIN;

ALTER TABLE public.study_sessions ADD COLUMN study_date date;
UPDATE public.study_sessions SET study_date = (started_at AT TIME ZONE 'UTC')::date;
ALTER TABLE public.study_sessions ALTER COLUMN study_date SET NOT NULL;
CREATE INDEX study_sessions_user_study_date_idx ON public.study_sessions (user_id, study_date);

ALTER TABLE public.daily_stats
  ADD COLUMN frozen boolean NOT NULL DEFAULT false,
  ADD COLUMN legacy_rollup boolean NOT NULL DEFAULT true,
  ADD COLUMN retained_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN retained_sessions integer NOT NULL DEFAULT 0,
  ADD COLUMN retained_modules integer NOT NULL DEFAULT 0,
  ADD COLUMN retained_courses jsonb NOT NULL DEFAULT '[]'::jsonb;
-- Preserve stored study history whose original sessions were already removed.
WITH session_totals AS (
  SELECT user_id, study_date,
         sum(duration_minutes) FILTER (WHERE ended_at IS NOT NULL) AS minutes,
         count(*) AS sessions,
         sum(modules_completed) FILTER (WHERE ended_at IS NOT NULL) AS modules,
         jsonb_agg(DISTINCT course_id) AS courses
  FROM public.study_sessions
  GROUP BY user_id, study_date
), retained AS (
  SELECT d.id,
         GREATEST(0, COALESCE(d.total_minutes, 0) - GREATEST(0, s.minutes)) AS minutes,
         GREATEST(0, COALESCE(d.session_count, 0) - COALESCE(s.sessions, 0)) AS sessions,
         GREATEST(0, COALESCE(d.modules_completed, 0) - GREATEST(0, s.modules)) AS modules,
         (
           SELECT COALESCE(jsonb_agg(DISTINCT course ORDER BY course), '[]'::jsonb)
           FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(d.courses_studied) = 'array' THEN d.courses_studied ELSE '[]'::jsonb END
           ) AS course
           WHERE jsonb_typeof(course) = 'string'
             AND NOT COALESCE(s.courses, '[]'::jsonb) @> jsonb_build_array(course)
         ) AS courses
  FROM public.daily_stats AS d
  LEFT JOIN session_totals AS s ON s.user_id = d.user_id AND s.study_date = d.date
)
UPDATE public.daily_stats AS d
SET retained_minutes = r.minutes, retained_sessions = r.sessions,
    retained_modules = r.modules, retained_courses = r.courses
FROM retained AS r
WHERE d.id = r.id AND (r.minutes, r.sessions, r.modules, r.courses) <> (0, 0, 0, '[]'::jsonb);

ALTER TABLE public.daily_stats ALTER COLUMN legacy_rollup SET DEFAULT false;
COMMENT ON COLUMN public.daily_stats.legacy_rollup IS 'Preserve historical aggregates until their sessions change.';
COMMENT ON COLUMN public.daily_stats.streak_day IS 'True for at least 15 minutes of study or a frozen day.';

CREATE FUNCTION public.local_study_date(p_at timestamptz, p_timezone text)
RETURNS date
LANGUAGE plpgsql STABLE SET search_path = ''
AS $$
BEGIN
  -- Match the app's zone names so PostgreSQL abbreviations and POSIX rules use UTC.
  IF p_timezone ~* '^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)/[A-Za-z0-9_+/-]+$' THEN
    RETURN (p_at AT TIME ZONE p_timezone)::date;
  END IF;
  RETURN (p_at AT TIME ZONE 'UTC')::date;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN (p_at AT TIME ZONE 'UTC')::date;
END;
$$;

CREATE FUNCTION public.assign_study_date()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.study_date IS DISTINCT FROM OLD.study_date THEN
      RAISE EXCEPTION 'A recorded study date cannot change';
    END IF;
  ELSIF NEW.study_date IS NULL THEN
    NEW.study_date := (NEW.started_at AT TIME ZONE 'UTC')::date;
    -- Older clients include an active timer in their UTC rollup until it is finalized.
    IF NEW.ended_at IS NULL THEN
      INSERT INTO public.daily_stats (user_id, date, total_minutes, session_count, modules_completed,
                                     courses_studied, legacy_rollup)
      VALUES (NEW.user_id, NEW.study_date, NEW.duration_minutes, 1, NEW.modules_completed,
              jsonb_build_array(NEW.course_id), true)
      ON CONFLICT (user_id, date) DO UPDATE
        SET total_minutes = daily_stats.total_minutes + EXCLUDED.total_minutes,
            session_count = daily_stats.session_count + 1,
            modules_completed = daily_stats.modules_completed + EXCLUDED.modules_completed,
            courses_studied = (
              SELECT jsonb_agg(DISTINCT course)
              FROM jsonb_array_elements(daily_stats.courses_studied || EXCLUDED.courses_studied) AS course
            );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assign_study_date
  BEFORE INSERT OR UPDATE OF study_date ON public.study_sessions
  FOR EACH ROW EXECUTE FUNCTION public.assign_study_date();

CREATE FUNCTION public.refresh_study_day(p_user_id uuid, p_date date, p_preserve_legacy boolean)
RETURNS boolean
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_legacy boolean;
BEGIN
  INSERT INTO public.daily_stats (user_id, date)
  VALUES (p_user_id, p_date)
  ON CONFLICT (user_id, date) DO NOTHING;

  -- Serialize refreshes with other session writes and freeze applications.
  SELECT legacy_rollup INTO STRICT v_legacy
    FROM public.daily_stats WHERE user_id = p_user_id AND date = p_date FOR UPDATE;
  IF p_preserve_legacy AND v_legacy THEN
    RETURN false;
  END IF;

  UPDATE public.daily_stats AS d
    SET total_minutes = d.retained_minutes + s.minutes,
        session_count = d.retained_sessions + s.sessions,
        modules_completed = d.retained_modules + s.modules,
        courses_studied = (
          SELECT COALESCE(jsonb_agg(DISTINCT course ORDER BY course), '[]'::jsonb)
          FROM jsonb_array_elements(d.retained_courses || s.courses) AS course
        ),
        streak_day = d.frozen OR d.retained_minutes + s.minutes >= 15,
        legacy_rollup = false
    FROM (
      SELECT COALESCE(sum(duration_minutes), 0) AS minutes, count(*) AS sessions,
             COALESCE(sum(modules_completed), 0) AS modules,
             COALESCE(jsonb_agg(DISTINCT course_id ORDER BY course_id), '[]'::jsonb) AS courses
      FROM public.study_sessions
      WHERE user_id = p_user_id AND study_date = p_date AND ended_at IS NOT NULL
    ) AS s
    WHERE d.user_id = p_user_id AND d.date = p_date;
  RETURN true;
END;
$$;

DROP TRIGGER trg_study_session_aggregate ON public.study_sessions;
CREATE OR REPLACE FUNCTION public.handle_study_session_aggregate()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.ended_at IS NOT NULL AND EXISTS (
      SELECT FROM public.user_profiles WHERE id = OLD.user_id
    ) THEN
      IF EXISTS (SELECT FROM public.courses WHERE id = OLD.course_id) THEN
        PERFORM public.refresh_study_day(OLD.user_id, OLD.study_date, false);
      ELSE
        -- A course cascade removes the source sessions, so retain their contribution before refreshing.
        INSERT INTO public.daily_stats (user_id, date, retained_minutes, retained_sessions,
                                       retained_modules, retained_courses)
        VALUES (OLD.user_id, OLD.study_date, OLD.duration_minutes, 1, COALESCE(OLD.modules_completed, 0),
                jsonb_build_array(OLD.course_id))
        ON CONFLICT (user_id, date) DO UPDATE
          SET retained_minutes = daily_stats.retained_minutes + EXCLUDED.retained_minutes,
              retained_sessions = daily_stats.retained_sessions + EXCLUDED.retained_sessions,
              retained_modules = daily_stats.retained_modules + EXCLUDED.retained_modules,
              retained_courses = (
                SELECT jsonb_agg(DISTINCT course ORDER BY course)
                FROM jsonb_array_elements(daily_stats.retained_courses || EXCLUDED.retained_courses) AS course
              );
        PERFORM public.refresh_study_day(OLD.user_id, OLD.study_date, false);
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id <> NEW.user_id AND OLD.ended_at IS NOT NULL THEN
      PERFORM public.refresh_study_day(OLD.user_id, OLD.study_date, false);
    END IF;
    IF OLD.ended_at IS NULL AND NEW.ended_at IS NULL THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.ended_at IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.refresh_study_day(NEW.user_id, NEW.study_date, false);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_study_session_aggregate
  AFTER INSERT OR DELETE OR UPDATE OF ended_at, duration_minutes, modules_completed, course_id, user_id
  ON public.study_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_study_session_aggregate();

CREATE FUNCTION public.refresh_local_daily_stats()
RETURNS integer
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_day record;
  v_processed integer := 0;
BEGIN
  FOR v_day IN
    SELECT p.id, d.today
    FROM public.user_profiles AS p
    CROSS JOIN LATERAL (SELECT public.local_study_date(statement_timestamp(), p.timezone) AS today) AS d
    WHERE EXISTS (
      SELECT FROM public.study_sessions AS s
      WHERE s.user_id = p.id AND s.study_date = d.today AND s.ended_at IS NOT NULL
    ) OR EXISTS (
      SELECT FROM public.daily_stats AS stats WHERE stats.user_id = p.id AND stats.date = d.today
    )
    ORDER BY p.id
  LOOP
    IF public.refresh_study_day(v_day.id, v_day.today, true) THEN
      v_processed := v_processed + 1;
    END IF;
  END LOOP;
  RETURN v_processed;
END;
$$;

CREATE TABLE public.streak_freeze_balances (
  user_id uuid PRIMARY KEY REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 1 CHECK (balance BETWEEN 0 AND 2),
  granted_month date NOT NULL
);

ALTER TABLE public.streak_freeze_balances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.streak_freeze_balances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.streak_freeze_balances TO authenticated;
CREATE POLICY "Users can view own streak freeze balance"
  ON public.streak_freeze_balances FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

INSERT INTO public.streak_freeze_balances (user_id, granted_month)
SELECT id, date_trunc('month', public.local_study_date(statement_timestamp(), timezone)::timestamp)::date
FROM public.user_profiles;

CREATE FUNCTION public.initialize_streak_freezes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.streak_freeze_balances (user_id, granted_month)
  VALUES (NEW.id, date_trunc('month', public.local_study_date(statement_timestamp(), NEW.timezone)::timestamp)::date);
  RETURN NEW;
END;
$$;

CREATE TRIGGER initialize_streak_freezes
  AFTER INSERT ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.initialize_streak_freezes();

CREATE FUNCTION public.available_streak_freezes(p_balance integer, p_granted_month date, p_today date)
RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT LEAST(2, p_balance + GREATEST(0,
    (EXTRACT(YEAR FROM p_today) - EXTRACT(YEAR FROM p_granted_month))::integer * 12
    + (EXTRACT(MONTH FROM p_today) - EXTRACT(MONTH FROM p_granted_month))::integer
  ))
$$;

CREATE FUNCTION public.get_streak_freeze_balance()
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.available_streak_freezes(b.balance, b.granted_month,
    public.local_study_date(statement_timestamp(), p.timezone))
  FROM public.streak_freeze_balances AS b JOIN public.user_profiles AS p ON p.id = b.user_id
  WHERE b.user_id = (SELECT auth.uid())
$$;

CREATE FUNCTION public.apply_streak_freeze()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_today date;
  v_balance public.streak_freeze_balances%ROWTYPE;
  v_remaining integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO STRICT v_balance FROM public.streak_freeze_balances
    WHERE user_id = v_user_id FOR UPDATE;
  SELECT public.local_study_date(statement_timestamp(), timezone) INTO STRICT v_today
    FROM public.user_profiles WHERE id = v_user_id;

  IF NOT EXISTS (
    SELECT FROM public.daily_stats WHERE user_id = v_user_id AND date = v_today - 2 AND streak_day
  ) THEN
    RAISE EXCEPTION 'There is no streak to save';
  END IF;

  INSERT INTO public.daily_stats (user_id, date, frozen, streak_day)
  VALUES (v_user_id, v_today - 1, true, true)
  ON CONFLICT (user_id, date) DO UPDATE SET frozen = true, streak_day = true
  WHERE daily_stats.streak_day IS NOT TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yesterday already counts toward your streak';
  END IF;

  v_remaining := public.available_streak_freezes(v_balance.balance, v_balance.granted_month, v_today) - 1;
  IF v_remaining < 0 THEN
    RAISE EXCEPTION 'No streak freezes remaining';
  END IF;

  UPDATE public.streak_freeze_balances
    SET balance = v_remaining,
        granted_month = GREATEST(granted_month, date_trunc('month', v_today::timestamp)::date)
    WHERE user_id = v_user_id;
  RETURN v_remaining;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_study_date(), public.handle_study_session_aggregate(),
  public.initialize_streak_freezes(), public.refresh_study_day(uuid, date, boolean),
  public.local_study_date(timestamptz, text), public.available_streak_freezes(integer, date, date),
  public.refresh_local_daily_stats(), public.get_streak_freeze_balance(), public.apply_streak_freeze()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_local_daily_stats(),
  public.local_study_date(timestamptz, text), public.refresh_study_day(uuid, date, boolean)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.get_streak_freeze_balance(), public.apply_streak_freeze()
  TO authenticated;

COMMIT;
