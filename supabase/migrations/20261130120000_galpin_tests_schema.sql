-- Galpin additions, part A (owner request 2026-11-30): schema only.
-- Apply BEFORE the code merges; the new code reads these columns.
--
-- 1. fitness_tests: general fitness test log (grip, dead hang, push-ups,
--    planks, HR recovery, nasal steady state, movement screen). Same shape
--    as knee_tests (test_type, side, value, unit, rep_index), kept as its
--    own table so the PT Tracker knee_tests flow stays exactly as it is.
-- 2. cardio_sessions: heart rate 1 and 2 min after the effort, and the
--    monthly nasal-only ride (pass/fail + minutes held nasal).
-- 3. program_exercises.rest_seconds_min: a floor on rest between heavy sets
--    (Block 3 compounds: 180 s). Null = the Settings rest applies.
--
-- Additive only. Idempotent.
--
-- Down (manual, in this order; drops only what this file added):
--   alter table public.program_exercises drop column if exists rest_seconds_min;
--   alter table public.cardio_sessions
--     drop column if exists hr_plus_1min, drop column if exists hr_plus_2min,
--     drop column if exists nasal_only, drop column if exists nasal_minutes;
--   drop table if exists public.fitness_tests;  -- only while it holds no rows you want

-- 1. fitness_tests -------------------------------------------------------------
create table if not exists public.fitness_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  test_date date not null,
  -- grip_kg, dead_hang_s, pushups_max, front_plank_s, side_plank_s,
  -- hr_recovery_1min, hr_recovery_2min, nasal_steady_state_min,
  -- movement_hinge / _push / _pull / _squat (0, 1 or 3), ...
  test_type text not null check (test_type ~ '^[a-z0-9_]{1,40}$'),
  -- L / R for sided tests (grip, side plank); null otherwise.
  side text check (side in ('L', 'R')),
  value numeric(10, 3) not null,
  unit text not null check (char_length(unit) between 1 and 20),
  rep_index smallint not null default 1 check (rep_index between 1 and 20),
  source text not null default 'manual' check (source ~ '^[a-z0-9_]{1,40}$'),
  -- Free text; the movement screen keeps its optional video link here.
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- One live value per date, test, side and trial (nulls not distinct: side).
create unique index if not exists fitness_tests_live_key
  on public.fitness_tests (user_id, test_date, test_type, side, rep_index)
  nulls not distinct
  where deleted_at is null;

create index if not exists fitness_tests_user_type_date_idx
  on public.fitness_tests (user_id, test_type, test_date desc)
  where deleted_at is null;

drop trigger if exists set_fitness_tests_updated_at on public.fitness_tests;
create trigger set_fitness_tests_updated_at before update on public.fitness_tests
  for each row execute function public.set_updated_at();

alter table public.fitness_tests enable row level security;
drop policy if exists "fitness_tests_select_own" on public.fitness_tests;
create policy "fitness_tests_select_own" on public.fitness_tests for select to authenticated using (public.owns_row(user_id));
drop policy if exists "fitness_tests_insert_own" on public.fitness_tests;
create policy "fitness_tests_insert_own" on public.fitness_tests for insert to authenticated with check (public.owns_row(user_id));
drop policy if exists "fitness_tests_update_own" on public.fitness_tests;
create policy "fitness_tests_update_own" on public.fitness_tests for update to authenticated using (public.owns_row(user_id)) with check (public.owns_row(user_id));

-- Same grant posture as knee_tests after 20261020170300: the app reads and
-- writes with the service role; no anon/authenticated table grants.
revoke all on public.fitness_tests from anon, authenticated;

-- 2. cardio_sessions -------------------------------------------------------------
alter table public.cardio_sessions
  add column if not exists hr_plus_1min smallint,
  add column if not exists hr_plus_2min smallint,
  add column if not exists nasal_only boolean,
  add column if not exists nasal_minutes smallint;

alter table public.cardio_sessions
  drop constraint if exists cardio_sessions_hr_plus_check,
  add constraint cardio_sessions_hr_plus_check
    check ((hr_plus_1min is null or hr_plus_1min between 30 and 230)
       and (hr_plus_2min is null or hr_plus_2min between 30 and 230)),
  drop constraint if exists cardio_sessions_nasal_minutes_check,
  add constraint cardio_sessions_nasal_minutes_check
    check (nasal_minutes is null or nasal_minutes between 0 and 600);

comment on column public.cardio_sessions.hr_plus_1min is
  'Heart rate 1 min after the hard effort ended (HR recovery test).';
comment on column public.cardio_sessions.hr_plus_2min is
  'Heart rate 2 min after the hard effort ended (HR recovery test).';
comment on column public.cardio_sessions.nasal_only is
  'Monthly nasal-only ride: true = held nasal the whole ride, false = had to mouth-breathe.';
comment on column public.cardio_sessions.nasal_minutes is
  'Minutes held nasal-only on this ride.';

-- 3. program_exercises.rest_seconds_min ---------------------------------------------
alter table public.program_exercises
  add column if not exists rest_seconds_min smallint;

alter table public.program_exercises
  drop constraint if exists program_exercises_rest_seconds_min_check,
  add constraint program_exercises_rest_seconds_min_check
    check (rest_seconds_min is null or rest_seconds_min between 0 and 600);

comment on column public.program_exercises.rest_seconds_min is
  'Floor on rest between sets, seconds. In a superset the partner''s work counts toward it.';
