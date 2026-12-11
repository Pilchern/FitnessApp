-- Program v2.26 schema (owner plan exception, 2026-12-11).
--
-- 1. program_exercises.station: where the exercise is done (bench,
--    leg_attachment, rack, floor, standing). The pairing check warns when a
--    superset shares the bench (two leg_attachment items are allowed: same
--    attachment, alternate).
-- 2. recovery_checkins: morning knee pain above and at the kneecap (0-10) and
--    "worse than the previous morning". Pain below the kneecap stays in the
--    existing knee_graft_pain column (BTB graft = patellar tendon).
-- 3. strength_exercise_sets: optional pain during the set (0-10) and a
--    "held load: knee pain" reason the progression engine reads. Nullable
--    columns only: no logged row changes.
-- 4. training_settings: lift-day target (85 min), set-time calibration
--    window, and the knee pain hold thresholds.
--
-- Additive only, no new tables (existing RLS and updated_at triggers cover
-- them). Idempotent.
-- Down (manual):
--   alter table public.program_exercises drop column if exists station;
--   alter table public.recovery_checkins drop column if exists knee_pain_above,
--     drop column if exists knee_pain_at, drop column if exists knee_pain_worse;
--   alter table public.strength_exercise_sets drop column if exists pain_during,
--     drop column if exists load_held_reason;
--   delete from public.training_settings where key in ('lift_session_target_minutes',
--     'time_calibration_days', 'time_calibration_min_sessions', 'pain_set_hold_above',
--     'pain_rising_days', 'pain_rising_plyo_volume_pct');

-- 1-3. Columns -----------------------------------------------------------------------
alter table public.program_exercises
  add column if not exists station text;

alter table public.recovery_checkins
  add column if not exists knee_pain_above smallint,
  add column if not exists knee_pain_at smallint,
  add column if not exists knee_pain_worse boolean;

alter table public.strength_exercise_sets
  add column if not exists pain_during smallint,
  add column if not exists load_held_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'program_exercises_station_check'
  ) then
    alter table public.program_exercises
      add constraint program_exercises_station_check
      check (station is null or station in ('bench', 'leg_attachment', 'rack', 'floor', 'standing'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'recovery_checkins_knee_pain_location_check'
  ) then
    alter table public.recovery_checkins
      add constraint recovery_checkins_knee_pain_location_check
      check (
        (knee_pain_above is null or knee_pain_above between 0 and 10)
        and (knee_pain_at is null or knee_pain_at between 0 and 10)
      );
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'strength_exercise_sets_pain_check'
  ) then
    alter table public.strength_exercise_sets
      add constraint strength_exercise_sets_pain_check
      check (
        (pain_during is null or pain_during between 0 and 10)
        and (load_held_reason is null or load_held_reason = 'knee_pain')
      );
  end if;
end $$;

comment on column public.recovery_checkins.knee_graft_pain is
  'Morning knee pain below the kneecap (patellar tendon, BTB graft site), 0-10.';
comment on column public.recovery_checkins.knee_pain_above is
  'Morning knee pain above the kneecap (quad tendon), 0-10.';
comment on column public.recovery_checkins.knee_pain_at is
  'Morning knee pain at the kneecap, 0-10.';
comment on column public.recovery_checkins.knee_pain_worse is
  'Knee felt worse than the previous morning (recorded, no engine effect).';
comment on column public.strength_exercise_sets.pain_during is
  'Knee pain during the set, 0-10 (optional, leg exercises).';
comment on column public.strength_exercise_sets.load_held_reason is
  'knee_pain: the load was held because of knee pain; the engine holds the next load too.';
comment on column public.program_exercises.station is
  'Where it is done: bench, leg_attachment, rack, floor or standing (pairing check).';

-- 4. Settings --------------------------------------------------------------------------
insert into public.training_settings
  (user_id, key, value, text_value, label, unit, group_name, sort_order)
select u.user_id, v.key, v.value, null, v.label, v.unit, v.grp, v.sort
from (select distinct user_id from public.training_settings where deleted_at is null) u
cross join (values
  ('lift_session_target_minutes', 85::numeric,
   'Lift day target (warn above)', 'min', 'Session time budget', 85::smallint),
  ('time_calibration_days', 42::numeric,
   'Set times calibrated from the last', 'days', 'Session time budget', 100::smallint),
  ('time_calibration_min_sessions', 4::numeric,
   'Clean logged sessions needed to calibrate', 'sessions', 'Session time budget', 110::smallint),
  ('pain_set_hold_above', 3::numeric,
   'Hold the load when pain during a set was above', '/10', 'Knee check', 90::smallint),
  ('pain_rising_days', 3::numeric,
   'Morning pain above or below the kneecap rising this many days (ending above the clear level)', 'days', 'Knee check', 92::smallint),
  ('pain_rising_plyo_volume_pct', 50::numeric,
   'Rising pain: jump sets kept', '%', 'Knee check', 94::smallint)
) as v(key, value, label, unit, grp, sort)
where not exists (
  select 1 from public.training_settings x
  where x.user_id = u.user_id and x.key = v.key
);
