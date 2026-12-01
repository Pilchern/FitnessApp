-- Program v2.23, part A (owner request 2026-12-01): schema only.
-- Apply BEFORE the code merges. Older code rejects a 'tempo' row on read, so
-- no row may use 'tempo' until the v2.23 code is deployed (part B does that).
--
-- 1. program_sessions.ride_kind and cardio_sessions.session_kind accept 'tempo'
--    (Thursday ride becomes a 30-40 min tempo ride).
-- 2. cardio_sessions.hard_minutes: minutes at or above 85% of max heart rate,
--    computed on import from the workout heart rate series.
--
-- Additive only. Idempotent.
--
-- Down (manual; only while no row uses 'tempo'):
--   alter table public.cardio_sessions drop column if exists hard_minutes;
--   then re-create both checks without 'tempo'.

alter table public.program_sessions
  drop constraint if exists program_sessions_ride_kind_check,
  add constraint program_sessions_ride_kind_check
    check (ride_kind = any (array[
      'zone2', 'climb_intervals', 'threshold_intervals', 'vo2_intervals',
      'zone2_long', 'tempo'
    ]));

alter table public.cardio_sessions
  drop constraint if exists cardio_sessions_session_kind_check,
  add constraint cardio_sessions_session_kind_check
    check (session_kind = any (array['zone2', 'vo2', 'recovery', 'other', 'tempo']));

alter table public.cardio_sessions
  add column if not exists hard_minutes smallint;

alter table public.cardio_sessions
  drop constraint if exists cardio_sessions_hard_minutes_check,
  add constraint cardio_sessions_hard_minutes_check
    check (hard_minutes is null or hard_minutes between 0 and 600);

comment on column public.cardio_sessions.hard_minutes is
  'Minutes at or above 85% of max heart rate (from the workout HR series).';
