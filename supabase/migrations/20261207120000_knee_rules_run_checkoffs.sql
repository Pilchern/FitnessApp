-- Knee-check back-off rules and walk-jog run minutes (owner request
-- 2026-12-07, program v2.25 "Rehab rules").
--
-- 1. program_session_checkoffs: optional run and walk minutes, so a checked
--    walk-jog feeds the shared stage ladder and weekly run minutes.
-- 2. training_settings, group "Knee check": thresholds for the swelling
--    (7-day volume cut) and patellar tendon pain flags. The tendon series is
--    the existing morning "pain below the kneecap" tap (knee_graft_pain): with
--    a BTB graft that is the patellar tendon.
--
-- Additive only, no new tables (existing RLS covers both). Idempotent.
-- Down (manual):
--   alter table public.program_session_checkoffs drop column if exists run_minutes, drop column if exists walk_minutes;
--   delete from public.training_settings where key in ('tendon_pain_flag_above',
--     'tendon_pain_clear_at_or_under', 'tendon_pain_clear_days', 'swelling_flag_days',
--     'swelling_volume_cut_pct', 'swelling_plyo_volume_pct');

-- 1. Run minutes on check-offs ------------------------------------------------------
alter table public.program_session_checkoffs
  add column if not exists run_minutes numeric(5, 1),
  add column if not exists walk_minutes numeric(5, 1);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'program_session_checkoffs_run_minutes_check'
  ) then
    alter table public.program_session_checkoffs
      add constraint program_session_checkoffs_run_minutes_check
      check (run_minutes is null or (run_minutes >= 0 and run_minutes <= 600));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'program_session_checkoffs_walk_minutes_check'
  ) then
    alter table public.program_session_checkoffs
      add constraint program_session_checkoffs_walk_minutes_check
      check (walk_minutes is null or (walk_minutes >= 0 and walk_minutes <= 600));
  end if;
end $$;

-- 2. Knee-check thresholds -----------------------------------------------------------
insert into public.training_settings
  (user_id, key, value, text_value, label, unit, group_name, sort_order)
select u.user_id, v.key, v.value, null, v.label, v.unit, 'Knee check', v.sort
from (select distinct user_id from public.training_settings where deleted_at is null) u
cross join (values
  ('tendon_pain_flag_above', 3::numeric,
   'Tendon flag: pain below the kneecap above (or 3 rising days)', '/10', 70::smallint),
  ('tendon_pain_clear_at_or_under', 2::numeric,
   'Tendon flag clears: pain at or under', '/10', 72::smallint),
  ('tendon_pain_clear_days', 3::numeric,
   'Tendon flag clears after this many days in a row', 'days', 74::smallint),
  ('swelling_flag_days', 7::numeric,
   'Swelling 1+ flag lasts', 'days', 80::smallint),
  ('swelling_volume_cut_pct', 30::numeric,
   'Swelling flag: cut weekly volume by', '%', 82::smallint),
  ('swelling_plyo_volume_pct', 50::numeric,
   'Swelling flag: plyo sets kept', '%', 84::smallint)
) as v(key, value, label, unit, sort)
where not exists (
  select 1 from public.training_settings x
  where x.user_id = u.user_id and x.key = v.key and x.deleted_at is null
);
