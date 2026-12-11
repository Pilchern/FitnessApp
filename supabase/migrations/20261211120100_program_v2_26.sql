-- Program v2.26 (owner one-time plan-freeze exception, 2026-12-11; owner
-- approved the defaults in session: "Whatever you think is best").
-- Data only. Soft deletes only. No logged history (strength_sessions,
-- strength_exercise_sets, cardio_sessions, recovery_checkins) is touched.
-- Every step checks its row count and the whole block rolls back on a miss.
--
-- Scope: the Mon/Wed/Fri lifts of Block 2 Strength (wk 14-17, the wk 18 deload
-- repeats it) and Block 3 Heavy + Power, Strength A, Power B, Strength A2 (the
-- week 22/27/32 deloads and the taper repeat them).
--
-- 1. Soft deletes (30 rows): Mon Incline Dumbbell Press (at the 52.5 lb
--    dumbbell limit) and Dumbbell Skull Crusher; Wed Dead Hang (folded into
--    the pull-up cue); Block 3+ Wed Dumbbell Row (52.5 lb limit, 6-8 reps);
--    Block 3+ Wed golf prep pair (moved to Thursday Core); Block 2 Fri Squat
--    to Calf Raise, Double-Leg Pogo (low), Drop-Squat Landing (max 4 plyos).
-- 2. Inserts: Mon "Tricep Extension" (standing overhead DB, same name as
--    Friday so loads carry over) 4 x 10-15 in C2; Block 3+ Wed Barbell Row
--    (Pendlay) in the dumbbell row's slot; the golf pair at the end of
--    Thursday "Core (after ride)" in Block 3+.
-- 3. Regroup so no superset shares the bench (leg extension + leg curl on the
--    same attachment excepted): Mon A squat + lateral raise, B bench (4 sets)
--    + calf, C leg extension + triceps, D hip thrust alone (Power B keeps its
--    contrast jumps: A squat + jump squat + lateral raise, D hip thrust +
--    broad jump); Fri A front squat + chin-up, B leg extension + leg curl,
--    C close-grip bench + hammer curl, D single-leg RDL + triceps + lateral
--    raise. Moved rows take orders 200+ (unused, also by soft-deleted rows).
-- 4. Wed: pull-up cue "After the last set, hang 20-30 s."; farmer carry note.
-- 5. Block 3+ get Block 2's daily "PT HEP (morning)" and evening "Scar and
--    patellar mobs" sessions (they ended at week 18), so the lift-day warm-up
--    has a PT HEP row to check off.
-- 6. Station on every live lift row, by name (pairing check).
-- 7. New lift-day warm-up text.
-- 8. Version v2.26 and the exception note in training_programs.notes.

do $$
declare
  later text[] := array['Block 3 Heavy + Power', 'Strength A', 'Power B', 'Strength A2'];
  n int;
begin
  -- Idempotent: a second run (version already v2.26) changes nothing.
  if exists (
    select 1 from public.training_programs
    where deleted_at is null and version like 'program v2.26%'
  ) then
    raise notice 'v2.26 already applied; nothing to do';
    return;
  end if;

  create temp table s226 on commit drop as
    select s.id, b.name as blk, s.day_of_week as dow
    from public.program_sessions s
    join public.program_blocks b on b.id = s.block_id
    where s.deleted_at is null and b.deleted_at is null and s.session_type = 'lift'
      and s.day_of_week in (1, 3, 5)
      and b.name = any (array['Block 2 Strength'] || later);
  if (select count(*) from s226) <> 15 then
    raise exception 'v2.26: expected 15 Mon/Wed/Fri lift sessions';
  end if;

  -- 1. Soft deletes -------------------------------------------------------------
  update public.program_exercises e set deleted_at = now()
  from s226 s
  where e.program_session_id = s.id and e.deleted_at is null and (
       (s.dow = 1 and e.exercise_name in ('Incline Dumbbell Press', 'Dumbbell Skull Crusher'))
    or (s.dow = 3 and e.exercise_name = 'Dead Hang')
    or (s.dow = 3 and s.blk = any (later) and e.exercise_name in
        ('Dumbbell Row', 'Lead-Leg Posting Drill', 'Standing Dumbbell Woodchop'))
    or (s.dow = 5 and s.blk = 'Block 2 Strength' and e.exercise_name in
        ('Squat to Calf Raise', 'Double-Leg Pogo (low)', 'Drop-Squat Landing')));
  get diagnostics n = row_count;
  if n <> 30 then raise exception 'v2.26: soft-deleted % rows, expected 30', n; end if;

  -- 2. Inserts (copied from the rows just retired: deleted_at = now()) -------------
  insert into public.program_exercises (
    user_id, program_session_id, exercise_order, exercise_name, block_part, category,
    counts_as_quad_set, cue, from_week, until_week, primary_muscle, readiness_requirement,
    measure, side_mode, load_kind, sets_min, sets_max, left_extra_sets, reps_min, reps_max,
    rir_target, superset_group, superset_order, station, notes)
  select e.user_id, e.program_session_id, 221, 'Tricep Extension', e.block_part, e.category,
    false, 'Standing, one DB in both hands, elbows forward; lower behind the head to a full stretch.',
    null, null, e.primary_muscle, e.readiness_requirement, e.measure, e.side_mode, 'dumbbell',
    4, 4, 0, 10, 15, 2, 'C', 2, 'standing', 'Overhead DB, standing.'
  from public.program_exercises e
  join s226 s on s.id = e.program_session_id
  where s.dow = 1 and e.exercise_name = 'Dumbbell Skull Crusher' and e.deleted_at = now();
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'v2.26: inserted % triceps rows, expected 5', n; end if;

  insert into public.program_exercises (
    user_id, program_session_id, exercise_order, exercise_name, block_part, category,
    counts_as_quad_set, cue, from_week, until_week, primary_muscle, readiness_requirement,
    measure, side_mode, load_kind, sets_min, sets_max, left_extra_sets, reps_min, reps_max,
    rir_target, superset_group, superset_order, rest_seconds_min, station, notes)
  select e.user_id, e.program_session_id, 115, 'Barbell Row', e.block_part, e.category,
    false, 'Pendlay: bar from the floor each rep, flat back, pull to the lower ribs.',
    e.from_week, e.until_week, e.primary_muscle, e.readiness_requirement, e.measure,
    e.side_mode, 'barbell', e.sets_min, e.sets_max, 0, e.reps_min, e.reps_max, e.rir_target,
    e.superset_group, e.superset_order, e.rest_seconds_min, 'floor',
    'Replaces the dumbbell row (52.5 lb dumbbell limit), v2.26.'
  from public.program_exercises e
  join s226 s on s.id = e.program_session_id
  where s.dow = 3 and e.exercise_name = 'Dumbbell Row' and e.deleted_at = now();
  get diagnostics n = row_count;
  if n <> 4 then raise exception 'v2.26: inserted % barbell rows, expected 4', n; end if;

  -- Golf prep pair -> Thursday "Core (after ride)", same block.
  insert into public.program_exercises (
    user_id, program_session_id, exercise_order, exercise_name, block_part, category,
    counts_as_quad_set, cue, from_week, until_week, primary_muscle, readiness_requirement,
    measure, side_mode, load_kind, sets_min, sets_max, left_extra_sets, reps_min, reps_max,
    rir_target, seconds_target, tempo, gate_key, extra_gate_key, substitute_name,
    substitute_load_kind, notes, station)
  select e.user_id, core.id,
    case e.exercise_name when 'Lead-Leg Posting Drill' then 120 else 121 end,
    e.exercise_name, e.block_part, e.category, e.counts_as_quad_set, e.cue, e.from_week,
    e.until_week, e.primary_muscle, e.readiness_requirement, e.measure, e.side_mode,
    e.load_kind, e.sets_min, e.sets_max, e.left_extra_sets, e.reps_min, e.reps_max,
    e.rir_target, e.seconds_target, e.tempo, e.gate_key, e.extra_gate_key, e.substitute_name,
    e.substitute_load_kind,
    concat_ws(' ', nullif(e.notes, ''), 'Moved from Wednesday (v2.26) to keep the lift near 85 min.'),
    case e.exercise_name when 'Lead-Leg Posting Drill' then 'floor' else 'standing' end
  from public.program_exercises e
  join s226 s on s.id = e.program_session_id
  join public.program_sessions wed on wed.id = s.id
  join public.program_sessions core
    on core.block_id = wed.block_id and core.day_of_week = 4
   and core.name = 'Core (after ride)' and core.deleted_at is null
  where s.dow = 3 and e.deleted_at = now()
    and e.exercise_name in ('Lead-Leg Posting Drill', 'Standing Dumbbell Woodchop');
  get diagnostics n = row_count;
  if n <> 8 then raise exception 'v2.26: moved % golf rows, expected 8', n; end if;

  update public.program_sessions core set minutes_min = 15, minutes_max = 15
  from public.program_blocks b
  where b.id = core.block_id and b.name = any (later) and core.day_of_week = 4
    and core.name = 'Core (after ride)' and core.deleted_at is null;
  get diagnostics n = row_count;
  if n <> 4 then raise exception 'v2.26: Thursday core minutes % rows, expected 4', n; end if;

  -- 3. Regroup Mon and Fri ---------------------------------------------------------
  -- scope: 'all' = every session, 'pb' = Power B only, 'npb' = all but Power B.
  update public.program_exercises e
  set exercise_order = v.o, superset_group = v.g, superset_order = v.so,
      sets_min = coalesce(v.sets, e.sets_min), sets_max = coalesce(v.sets, e.sets_max)
  from s226 s, (values
    ('npb', 1, 'Barbell Back Squat (to parallel)', 200, 'A', 1, null::smallint),
    ('npb', 1, 'Lateral Raise', 201, 'A', 2, null),
    ('npb', 1, 'Barbell Bench Press', 210, 'B', 1, 4),
    ('npb', 1, 'Single-Leg Calf Raise', 211, 'B', 2, null),
    ('npb', 1, 'Seated Leg Extension (full range)', 220, 'C', 1, null),
    ('npb', 1, 'Barbell Hip Thrust', 230, null, null, null),
    ('pb', 1, 'Barbell Back Squat (to parallel)', 200, 'A', 1, null),
    ('pb', 1, 'Jump Squat', 201, 'A', 2, null),
    ('pb', 1, 'Lateral Raise', 202, 'A', 3, null),
    ('pb', 1, 'Barbell Bench Press', 210, 'B', 1, 4),
    ('pb', 1, 'Single-Leg Calf Raise', 211, 'B', 2, null),
    ('pb', 1, 'Seated Leg Extension (full range)', 220, 'C', 1, null),
    ('pb', 1, 'Barbell Hip Thrust', 230, 'D', 1, null),
    ('pb', 1, 'Broad Jump to Stick', 231, 'D', 2, null),
    ('all', 5, 'Front Squat', 200, 'A', 1, null),
    ('all', 5, 'Chin-Up', 201, 'A', 2, null),
    ('all', 5, 'Seated Leg Extension (full range)', 210, 'B', 1, null),
    ('all', 5, 'Prone Leg Curl (single-leg)', 211, 'B', 2, null),
    ('all', 5, 'Close-Grip Bench Press', 220, 'C', 1, null),
    ('all', 5, 'Hammer Curl', 221, 'C', 2, null),
    ('all', 5, 'DB Single-Leg RDL', 230, 'D', 1, null),
    ('all', 5, 'Tricep Extension', 231, 'D', 2, null),
    ('all', 5, 'Lateral Raise', 232, 'D', 3, null)
  ) as v(scope, dow, name, o, g, so, sets)
  where e.program_session_id = s.id and e.deleted_at is null
    and s.dow = v.dow and e.exercise_name = v.name
    and (v.scope = 'all' or (v.scope = 'pb') = (s.blk = 'Power B'));
  get diagnostics n = row_count;
  if n <> 77 then raise exception 'v2.26: regrouped % rows, expected 77', n; end if;

  -- 4. Wednesday cue and note --------------------------------------------------------
  update public.program_exercises e
  set cue = concat_ws(' ', nullif(e.cue, ''), 'After the last set, hang 20-30 s.')
  from s226 s
  where e.program_session_id = s.id and s.dow = 3 and e.deleted_at is null
    and e.exercise_name = 'Pull-Up' and coalesce(e.cue, '') not like '%hang 20-30 s%';
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'v2.26: pull-up cue % rows, expected 5', n; end if;

  update public.program_exercises e
  set notes = concat_ws(' ', nullif(e.notes, ''), 'If short on time, move it to Sunday after the walk-jog.')
  from s226 s
  where e.program_session_id = s.id and s.dow = 3 and e.deleted_at is null
    and e.exercise_name = 'Farmer Carry' and coalesce(e.notes, '') not like '%move it to Sunday%';
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'v2.26: farmer note % rows, expected 5', n; end if;

  -- 5. PT HEP (morning) and evening mobs into Block 3+ -------------------------------
  insert into public.program_sessions (
    user_id, block_id, day_of_week, sort_order, session_type, name, upper_template_id,
    ride_kind, minutes_min, minutes_max, structure, gate_key, notes, is_optional)
  select src.user_id, tb.id, src.day_of_week, src.sort_order, src.session_type, src.name,
    src.upper_template_id, src.ride_kind, src.minutes_min, src.minutes_max, src.structure,
    src.gate_key, src.notes, src.is_optional
  from public.program_sessions src
  join public.program_blocks sb on sb.id = src.block_id and sb.name = 'Block 2 Strength'
  join public.program_blocks tb on tb.name = any (later) and tb.deleted_at is null
  where src.deleted_at is null
    and src.name in ('PT HEP (morning)', 'Scar and patellar mobs (evening)')
    and not exists (
      select 1 from public.program_sessions x
      where x.block_id = tb.id and x.day_of_week = src.day_of_week
        and x.sort_order = src.sort_order);
  get diagnostics n = row_count;
  if n <> 56 then raise exception 'v2.26: copied % sessions, expected 56', n; end if;

  insert into public.program_exercises (
    user_id, program_session_id, exercise_order, exercise_name, block_part, category,
    counts_as_quad_set, cue, from_week, until_week, primary_muscle, readiness_requirement,
    measure, side_mode, load_kind, sets_min, sets_max, left_extra_sets, reps_min, reps_max,
    rir_target, seconds_target, tempo, gate_key, extra_gate_key, substitute_name,
    substitute_load_kind, substitute_reps_min, substitute_reps_max, distance_meters_target,
    superset_group, superset_order, rest_seconds_min, notes)
  select e.user_id, dst.id, e.exercise_order, e.exercise_name, e.block_part, e.category,
    e.counts_as_quad_set, e.cue, e.from_week, e.until_week, e.primary_muscle,
    e.readiness_requirement, e.measure, e.side_mode, e.load_kind, e.sets_min, e.sets_max,
    e.left_extra_sets, e.reps_min, e.reps_max, e.rir_target, e.seconds_target, e.tempo,
    e.gate_key, e.extra_gate_key, e.substitute_name, e.substitute_load_kind,
    e.substitute_reps_min, e.substitute_reps_max, e.distance_meters_target,
    e.superset_group, e.superset_order, e.rest_seconds_min, e.notes
  from public.program_exercises e
  join public.program_sessions src on src.id = e.program_session_id and src.deleted_at is null
  join public.program_blocks sb on sb.id = src.block_id and sb.name = 'Block 2 Strength'
  join public.program_sessions dst
    on dst.name = src.name and dst.day_of_week = src.day_of_week and dst.deleted_at is null
  join public.program_blocks tb on tb.id = dst.block_id and tb.name = any (later)
  where e.deleted_at is null
    and src.name in ('PT HEP (morning)', 'Scar and patellar mobs (evening)');
  get diagnostics n = row_count;
  if n <> 168 then raise exception 'v2.26: copied % session exercises, expected 168', n; end if;

  -- 6. Stations, by name, on every live lift row ------------------------------------
  update public.program_exercises e set station = v.st
  from public.program_sessions ps, (values
    ('Barbell Bench Press', 'bench'), ('Close-Grip Bench Press', 'bench'),
    ('Incline Dumbbell Press', 'bench'), ('Dumbbell Skull Crusher', 'bench'),
    ('Barbell Hip Thrust', 'bench'), ('Dumbbell Row', 'bench'),
    ('Chest-Supported Rear Delt Fly', 'bench'),
    ('Rear-Foot-Elevated Split Squat (to 90°)', 'bench'),
    ('Seated Leg Extension (full range)', 'leg_attachment'),
    ('Seated Leg Extension (90→45°)', 'leg_attachment'),
    ('Prone Leg Curl (single-leg)', 'leg_attachment'),
    ('Barbell Back Squat (to parallel)', 'rack'), ('Barbell Pin Squat (to 90°)', 'rack'),
    ('Front Squat', 'rack'), ('Good Morning', 'rack'), ('Pull-Up', 'rack'),
    ('Chin-Up', 'rack'), ('Dead Hang', 'rack'),
    ('Lateral Raise', 'standing'), ('Dumbbell Curl', 'standing'), ('Hammer Curl', 'standing'),
    ('Tricep Extension', 'standing'), ('Single-Leg Calf Raise', 'standing'),
    ('Standing Dumbbell Woodchop', 'standing'), ('Farmer Carry', 'standing'),
    ('DB Step-Up (12")', 'floor'), ('DB Single-Leg RDL', 'floor'),
    ('Lead-Leg Posting Drill', 'floor'), ('Barbell Row', 'floor')
  ) as v(name, st)
  where ps.id = e.program_session_id and ps.session_type = 'lift' and ps.deleted_at is null
    and e.deleted_at is null and e.exercise_name = v.name
    and e.station is distinct from v.st;

  update public.program_exercises e set station = 'floor'
  from public.program_sessions ps
  where ps.id = e.program_session_id and ps.session_type = 'lift' and ps.deleted_at is null
    and e.deleted_at is null and e.category = 'plyo' and e.station is null;

  -- 7. Lift-day warm-up --------------------------------------------------------------
  update public.training_settings
  set text_value = '1) PT HEP five here if not done this morning (extension check, heel slides, one-leg stand, touch step, band TKE). 2) Rocking hip and ankle mobility (1 min). 3) Glute bridge x10, band side step x1. 4) Bodyweight box squat x10, hip hinge x10. 5) Primer within gates. Then ramp sets on the first lift.'
  where key = 'warm_up' and deleted_at is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v2.26: warm-up % rows, expected 1', n; end if;

  -- 8. Version and exception note ----------------------------------------------------
  update public.training_programs
  set version = 'program v2.26, 2026-12-11',
      notes = notes || E'\n\nPlan exception v2.26 (owner, one-time, 2026-12-11): no superset shares the bench (leg extension + leg curl on the same attachment excepted); Mon incline DB press out (52.5 lb limit), bench 4 sets, skull crusher -> standing overhead DB triceps extension; Wed dead hang folded into the pull-up (hang 20-30 s after the last set), farmer carry may move to Sunday; Block 2 Fri plyos cut to 4; Block 3+ dumbbell row -> barbell row (52.5 lb limit), golf prep pair moved to Thursday core, daily PT HEP and evening mobs carried into Block 3+; new lift-day warm-up. Plan re-locked.'
  where is_active and deleted_at is null and version like 'program v2.25%';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v2.26: program version % rows, expected 1', n; end if;
end $$;
