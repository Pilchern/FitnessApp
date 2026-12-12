-- Program v2.27: rehab consolidation (owner unlock in session, 2026-12-12:
-- "narrow it down to what really matters ... lock it all in and push it live").
--
-- Block 2 (Fast drills block) and every later block:
--   1. Daily "PT HEP (morning)" sessions retired (soft delete); Block 2's
--      Tue/Thu/Sat "Fast drills (morning)" retired. Lifts, plyos and walk-jogs
--      now cover heel slides, one-leg stand, touch step, marches, fast heel
--      raises and drop squats.
--   2. Kept and moved into lifts: band TKE 1 x 15/leg first on every lift day;
--      Monday weekly Extension Check (60 s); Block 2 Monday Snap-Down to Stick
--      2 x 5 (second landing day); Wednesday Forward Step-Down 2 x 8/leg after
--      step-ups; Friday second Single-Leg Calf Raise 3 x 10-15.
--   3. "Scar and patellar mobs (evening)" -> "Patellar mobs (as needed)", optional.
--   4. Warm-up text step 1 no longer points at the PT HEP five.
--   5. Version v2.27 and note.
--
-- Steps 1-3 were applied to live by the Supabase connector on 2026-12-12 before
-- this file was written; every step here is idempotent (soft deletes only where
-- still live, inserts guarded by NOT EXISTS), so re-running it changes nothing.

do $$
declare
  scope uuid[] := array[
    '5d3619b2-65a5-4518-a237-4a05fe331d00', -- Block 2 (fast drills, plyos)
    'da71f83b-ec56-42c0-baa4-671bd73800ab',
    '7f239c35-eb7c-4401-80e9-d5a36e6fa34f',
    'df281d81-c1d7-40df-b4ec-955b797fbca6',
    'f975db41-a26d-42e0-ad3d-ff9183c89781'
  ]::uuid[];
  block2 uuid := '5d3619b2-65a5-4518-a237-4a05fe331d00';
begin
  -- 1. Retire PT HEP and fast drills ------------------------------------------------
  update public.program_exercises e set deleted_at = now()
  from public.program_sessions ps
  where ps.id = e.program_session_id and e.deleted_at is null
    and ps.block_id = any(scope)
    and (ps.name ilike 'PT HEP%' or ps.name ilike 'Fast drills%');

  update public.program_sessions set deleted_at = now()
  where deleted_at is null and block_id = any(scope)
    and (name ilike 'PT HEP%' or name ilike 'Fast drills%');

  -- 3. Mobs ---------------------------------------------------------------------------
  update public.program_sessions
  set name = 'Patellar mobs (as needed)', is_optional = true
  where deleted_at is null and block_id = any(scope)
    and name ilike 'Scar and patellar mobs%';

  update public.program_exercises e
  set exercise_name = 'Patellar Mobs',
      notes = 'As needed when the kneecap feels stiff or sore. Scar work dropped.'
  from public.program_sessions ps
  where ps.id = e.program_session_id and e.deleted_at is null
    and ps.block_id = any(scope) and e.exercise_name = 'Scar and Patellar Mobs';

  -- 2. Kept items into the lifts ------------------------------------------------------
  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, category, measure, side_mode, load_kind, sets_min,
    sets_max, reps_min, reps_max, readiness_requirement, station, counts_as_quad_set,
    left_extra_sets, notes)
  select ps.user_id, ps.id, 6, 'Knee Extension with Band (TKE)', 'legs', 'mobility',
    'reps', 'per_leg', 'band', 1, 1, 15, 15, 'any', 'standing', false, 0,
    'Warm-up: do first. Kept from the PT HEP. Low-load end-range quad (last 30°). Left first.'
  from public.program_sessions ps
  where ps.deleted_at is null and ps.session_type = 'lift' and ps.block_id = any(scope)
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = ps.id and x.exercise_order = 6);

  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, category, measure, side_mode, load_kind, sets_min,
    sets_max, seconds_target, readiness_requirement, station, counts_as_quad_set,
    left_extra_sets, notes)
  select ps.user_id, ps.id, 7, 'Extension Check', 'legs', 'mobility', 'time',
    'bilateral', 'bodyweight', 1, 1, 60, 'any', 'floor', false, 0,
    'Weekly check (was daily HEP). Flag if the left knee loses full extension.'
  from public.program_sessions ps
  where ps.deleted_at is null and ps.session_type = 'lift' and ps.day_of_week = 1
    and ps.block_id = any(scope)
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = ps.id and x.exercise_order = 7);

  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, category, measure, side_mode, load_kind, sets_min,
    sets_max, reps_min, reps_max, readiness_requirement, station, counts_as_quad_set,
    left_extra_sets, notes)
  select ps.user_id, ps.id, 8, 'Snap-Down to Stick', 'legs', 'plyo', 'reps',
    'bilateral', 'bodyweight', 2, 2, 5, 5, 'normal', 'floor', false, 0,
    'Warm-up landing practice (replaces drop squats). Land quiet, knees over toes, hold 2 s.'
  from public.program_sessions ps
  where ps.deleted_at is null and ps.session_type = 'lift' and ps.day_of_week = 1
    and ps.block_id = block2
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = ps.id and x.exercise_order = 8);

  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, category, measure, side_mode, load_kind, sets_min,
    sets_max, reps_min, reps_max, readiness_requirement, station, counts_as_quad_set,
    left_extra_sets, primary_muscle, notes)
  select ps.user_id, ps.id, 112, 'Forward Step-Down', 'legs', 'accessory', 'reps',
    'per_leg', 'bodyweight', 2, 2, 8, 8, 'any', 'floor', false, 1, 'quads',
    'From fast drills. Slow 3 s lower, knee over 2nd toe, no hip drop. Left first.'
  from public.program_sessions ps
  where ps.deleted_at is null and ps.session_type = 'lift' and ps.day_of_week = 3
    and ps.block_id = any(scope)
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = ps.id and x.exercise_order = 112);

  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, category, measure, side_mode, load_kind, sets_min,
    sets_max, reps_min, reps_max, readiness_requirement, station, counts_as_quad_set,
    left_extra_sets, primary_muscle, notes)
  select ps.user_id, ps.id, 240, 'Single-Leg Calf Raise', 'legs', 'accessory', 'reps',
    'per_leg', 'dumbbell', 3, 3, 10, 15, 'any', 'standing', false, 1, 'calves',
    '2nd weekly exposure (moved from Saturday drills). Off a plate, DB in hand. Left first.'
  from public.program_sessions ps
  where ps.deleted_at is null and ps.session_type = 'lift' and ps.day_of_week = 5
    and ps.block_id = any(scope)
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = ps.id and x.exercise_order = 240);

  -- 4. Warm-up text -------------------------------------------------------------------
  update public.training_settings
  set text_value = '1) Knee primers listed first in the session: band TKE 1 x 15 per leg (Mon: extension check and 2 x 5 snap-downs). 2) Rocking hip and ankle mobility (1 min). 3) Glute bridge x10, band side step x1. 4) Bodyweight box squat x10, hip hinge x10. 5) Primer within gates. Then ramp sets on the first lift.'
  where key = 'warm_up' and deleted_at is null and text_value like '1) PT HEP five%';

  -- 5. Version and note ---------------------------------------------------------------
  update public.training_programs
  set version = 'program v2.27, 2026-12-12',
      notes = notes || E'\n\nPlan unlock v2.27 (owner, 2026-12-12): daily PT HEP and Block 2 fast drills retired; band TKE first on lift days, weekly extension check and Block 2 snap-downs on Monday, forward step-down Wednesday, second single-leg calf raise Friday; evening mobs now patellar only, as needed. Plan re-locked.'
  where is_active and deleted_at is null and version like 'program v2.26%';
end $$;
