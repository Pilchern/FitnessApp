-- Program v2.22 (owner request 2026-11-30): Galpin additions. The owner's
-- plan file calls these "v2.20 Galpin additions"; the app already used
-- v2.20 (no cables, 11/16) and v2.21 (cardio plan, 11/17), so this is v2.22.
--
-- Non-lift work, cues and rest only. No lift exercise, slot, set count, rep
-- range or superset grouping changes; no gate changes. Requires part A
-- (20261130120000, rest_seconds_min).
--
--  1. Zone 2 midweek ride (ride_kind zone2, Block 2 on): ~37 min steady,
--     then 6 x 20 s all-out / 40 s easy, seated, current resistance; 45 min
--     total. The sprints use the existing sprint-finisher path (off on hold
--     and knee-off days), switched on from cardio week 1.
--  2. Core (after ride), Block 2 on: push-ups (1 set; target from the latest
--     push-up test, set in code) and neck isometrics (4 x 15 s).
--  3. Upper compounds, Block 2 on: cue "Max-intent concentric every rep."
--  4. Block 3 (weeks 19-21, from 2026-12-28) main lifts: rest >= 180 s and
--     a cue. Block 3 rows already exist with the 3-5 rep range; nothing is
--     copied.
--  5. Supplements (8) and habits: Protein 180 g -> 200 g, Wash sheets.
--  6. Setting: fitness test battery weeks (2026-12-21 deload, then June).
--  7. Program version.
--
-- Idempotent. Reversible: see "Down" at the end.

create temp view v222_blocks as
select b.id, b.name, b.start_week
from public.program_blocks b
join public.training_programs p on p.id = b.program_id and p.is_active and p.deleted_at is null
where b.deleted_at is null and b.start_week >= 14;

-- 1. Zone 2 midweek ride ------------------------------------------------------
update public.program_sessions s
set structure = 'Seated, cadence 85 to 90, about 37 min steady; then the sprints. 45 min total. Hold watts; add 5 W when HR at those watts falls 5+ bpm for 2 weeks. No new resistance until bike_resistance_ceiling gate clears.',
    updated_at = now()
where s.block_id in (select id from v222_blocks)
  and s.deleted_at is null
  and s.session_type = 'peloton'
  and s.ride_kind = 'zone2'
  and s.structure = 'Seated, cadence 85 to 90. Hold watts; add 5 W when HR at those watts falls 5+ bpm for 2 weeks.';

update public.training_settings
set value = 1, label = 'Zone 2 ride sprints on (1 = 6 x 20 s all-out / 40 s easy after ~37 min)', updated_at = now()
where deleted_at is null and key = 'sprint_finisher_cleared' and value is distinct from 1;

update public.training_settings
set value = 1, updated_at = now()
where deleted_at is null and key = 'sprint_finisher_from_week' and value is distinct from 1;

-- 2. Core: push-ups and neck isometrics -----------------------------------------
insert into public.program_exercises
  (user_id, program_session_id, exercise_order, exercise_name, block_part,
   primary_muscle, readiness_requirement, measure, side_mode, load_kind,
   sets_min, sets_max, reps_min, reps_max, seconds_target, category,
   counts_as_quad_set, cue)
select s.user_id, s.id, v.ord, v.name, 'upper', null, 'any', v.measure,
       'bilateral', 'bodyweight', v.sets, v.sets, v.reps, v.reps, v.secs,
       'core', false, v.cue
from public.program_sessions s
cross join (values
  (110::smallint, 'Push-Up', 'reps', 1::smallint, 10::smallint, null::smallint,
   'Full push-ups only. Target = last push-up test max - 2, +1 rep a week, capped at max + 10 until you retest.'),
  (111, 'Neck Isometrics', 'time', 4, null, 15,
   'Front, back, left, right: 15 s each. Hand pushes, head stays still, easy effort.')
) as v(ord, name, measure, sets, reps, secs, cue)
where s.block_id in (select id from v222_blocks)
  and s.deleted_at is null
  and s.session_type = 'accessory'
  and s.name = 'Core (after ride)'
  and not exists (
    select 1 from public.program_exercises x
    where x.program_session_id = s.id and x.exercise_name = v.name and x.deleted_at is null
  );

update public.program_sessions s
set structure = s.structure || ' Then 1 set of push-ups and neck isometrics (4 x 15 s).',
    updated_at = now()
where s.block_id in (select id from v222_blocks)
  and s.deleted_at is null
  and s.name = 'Core (after ride)'
  and position('push-ups and neck isometrics' in coalesce(s.structure, '')) = 0;

-- 3. Upper compounds: max-intent cue ---------------------------------------------
update public.program_exercises e
set cue = case when coalesce(e.cue, '') = '' then 'Max-intent concentric every rep.'
               else e.cue || ' Max-intent concentric every rep.' end,
    updated_at = now()
from public.program_sessions s
where s.id = e.program_session_id and s.deleted_at is null
  and s.block_id in (select id from v222_blocks)
  and e.deleted_at is null
  and e.exercise_name in ('Barbell Bench Press', 'Incline Dumbbell Press',
    'Close-Grip Bench Press', 'Pull-Up', 'Chin-Up', 'Dumbbell Row')
  and position('Max-intent concentric' in coalesce(e.cue, '')) = 0;

-- 4. Block 3 main lifts: rest floor ------------------------------------------------
update public.program_exercises e
set rest_seconds_min = 180,
    cue = case when coalesce(e.cue, '') = '' then 'Rest >=3 min between heavy sets; superset partner fills the gap.'
               else e.cue || ' Rest >=3 min between heavy sets; superset partner fills the gap.' end,
    updated_at = now()
from public.program_sessions s
where s.id = e.program_session_id and s.deleted_at is null
  and s.session_type = 'lift'
  and s.block_id in (select id from v222_blocks where name = 'Block 3 Heavy + Power')
  and e.deleted_at is null
  and e.category = 'main'
  and e.rest_seconds_min is null;

-- 5. Supplements and habits ----------------------------------------------------------
insert into public.supplements (user_id, name, kind, is_active)
select u.user_id, v.name, v.kind, true
from (select distinct user_id from public.training_programs where is_active and deleted_at is null) u
cross join (values
  ('Creatine 5 g (AM)', 'supplement'),
  ('Omega-3 (AM, with shake)', 'supplement'),
  ('Collagen + vitamin C (pre-lift, lift days)', 'supplement'),
  ('Multivitamin', 'supplement'),
  ('D3 + K2', 'supplement'),
  ('CoQ10 (dinner)', 'supplement'),
  ('Magnesium', 'supplement'),
  ('Glycine (bed)', 'supplement'),
  ('Wash sheets (weekly)', 'habit')
) as v(name, kind)
where not exists (
  select 1 from public.supplements x
  where x.user_id = u.user_id and x.name = v.name and x.deleted_at is null
);

update public.supplements
set name = 'Protein 200 g', updated_at = now()
where deleted_at is null and kind = 'habit' and name = 'Protein 180 g';

-- 6. Fitness test battery weeks (June and December; edit in Settings) ---------------
insert into public.training_settings
  (user_id, key, value, text_value, label, unit, group_name, sort_order)
select u.user_id, 'fitness_test_weeks', null, '2026-12-21, 2027-06-21',
  'Fitness test battery weeks (Mondays, YYYY-MM-DD, comma-separated)', null, 'Tests', 10
from (select distinct user_id from public.training_settings where deleted_at is null) u
where not exists (
  select 1 from public.training_settings x
  where x.user_id = u.user_id and x.key = 'fitness_test_weeks' and x.deleted_at is null
);

-- 7. Version --------------------------------------------------------------------------
update public.training_programs
set version = 'program v2.22, 2026-11-30', updated_at = now()
where is_active and deleted_at is null and version is distinct from 'program v2.22, 2026-11-30';

drop view v222_blocks;

-- Down (manual; restores the pre-v2.22 state, soft deletes only):
--   update program_sessions set structure = 'Seated, cadence 85 to 90. Hold watts; add 5 W when HR at those watts falls 5+ bpm for 2 weeks.'
--     where ride_kind = 'zone2' and structure like 'Seated, cadence 85 to 90, about 37 min steady%';
--   update training_settings set value = 0, label = 'Sprint finisher cleared (1 = Thursday 4-6 x 20-30 s all-out)' where key = 'sprint_finisher_cleared';
--   update training_settings set value = 5 where key = 'sprint_finisher_from_week';
--   update program_exercises set deleted_at = now() where exercise_name in ('Push-Up', 'Neck Isometrics') and exercise_order in (110, 111) and deleted_at is null;
--   update program_sessions set structure = replace(structure, ' Then 1 set of push-ups and neck isometrics (4 x 15 s).', '') where name = 'Core (after ride)';
--   update program_exercises set cue = nullif(replace(cue, ' Max-intent concentric every rep.', ''), 'Max-intent concentric every rep.') where cue like '%Max-intent concentric every rep.%';
--   update program_exercises set rest_seconds_min = null, cue = replace(cue, ' Rest >=3 min between heavy sets; superset partner fills the gap.', '') where rest_seconds_min = 180;
--   update supplements set deleted_at = now() where name in ('Creatine 5 g (AM)', 'Omega-3 (AM, with shake)', 'Collagen + vitamin C (pre-lift, lift days)', 'Multivitamin', 'D3 + K2', 'CoQ10 (dinner)', 'Magnesium', 'Glycine (bed)', 'Wash sheets (weekly)') and deleted_at is null;
--   update supplements set name = 'Protein 180 g' where name = 'Protein 200 g' and kind = 'habit';
--   update training_settings set deleted_at = now() where key = 'fitness_test_weeks' and deleted_at is null;
--   update training_programs set version = 'program v2.21, 2026-11-17' where is_active;
