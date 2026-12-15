-- Program v2.28: pre-Block-1 review (owner unlock in session, 2026-12-15:
-- 48 answered review questions, then "yeah" to apply all of it).
--
-- Block 2 (current) and every later strength block:
--   1. Seated leg extension: reps_max 15 -> 20 (20 clean reps before load goes up;
--      the weekly +2.5 lb cap lives in code).
--   2. Core moves into the lifts: 2 exercises at the end of Mon/Wed/Fri
--      (Mon dead bug + side plank, Wed Copenhagen + woodchop, Fri posting drill
--      at half speed + plank pull-through). Tue/Thu "Core (after ride)" retired.
--      Foundation Founder moves to the daily Foundation + mobility habit (from
--      2027-01-04); push-up and neck isometrics dropped.
--   3. Thursday walk-jog optional (Sunday stays; Thursday added back once the
--      kneecap settles).
-- Block 3 onward:
--   4. Wednesday Good Morning -> Barbell RDL 3 x 6-8 (heavier hinge; the Friday
--      single-leg RDL stays).
-- Block 3 only:
--   5. Plyos at half sets in weeks 19-20 (rows with until_week 20), full from
--      week 21.
-- Gates, settings, habits, supplements, version:
--   6. plyo_double, plyo_single, ke_full_range recorded as PT-cleared (PT
--      programmed the hops). Cutting gate: earliest 2027-08-17 (12 months),
--      quad 90%+ of the right's best, hops 90%+, ACL-RSI 65+, PT and surgeon OK.
--   7. Settings: barbell leg step 10 -> 5 lb; Zone 2 130-145; DEXA Jan target
--      23%; DEXA dates on demand; weight rise flag 0.25 lb/wk; waist every 14
--      days; bike/fitness test weeks 2027-01-18, 2027-03-29, 2027-06-21;
--      program rules rewritten for the above.
--   8. Habits: exercise snacks and sheet washing retired; Foundation and
--      Mobility merged into one 10-min habit, inactive until 2027-01-04.
--      Supplements: Huel Black and Brazil nuts added (reference list).
--   9. Version v2.28 and note.
--
-- Idempotent: soft deletes only where still live, inserts guarded by NOT
-- EXISTS, updates guarded by the old value.

do $$
declare
  scope uuid[] := array[
    '5d3619b2-65a5-4518-a237-4a05fe331d00', -- Block 2 Strength
    'da71f83b-ec56-42c0-baa4-671bd73800ab', -- Block 3 Heavy + Power
    '7f239c35-eb7c-4401-80e9-d5a36e6fa34f', -- Strength A
    'f975db41-a26d-42e0-ad3d-ff9183c89781', -- Power B
    'df281d81-c1d7-40df-b4ec-955b797fbca6'  -- Strength A2
  ]::uuid[];
  later uuid[] := array[
    'da71f83b-ec56-42c0-baa4-671bd73800ab',
    '7f239c35-eb7c-4401-80e9-d5a36e6fa34f',
    'f975db41-a26d-42e0-ad3d-ff9183c89781',
    'df281d81-c1d7-40df-b4ec-955b797fbca6'
  ]::uuid[];
  block3 uuid := 'da71f83b-ec56-42c0-baa4-671bd73800ab';
  owner uuid;
  m record;
begin
  select user_id into owner from public.training_programs
  where is_active and deleted_at is null limit 1;

  -- 1. Leg extension to 20 reps -----------------------------------------------------
  update public.program_exercises e set reps_max = 20
  from public.program_sessions ps
  where ps.id = e.program_session_id and e.deleted_at is null and ps.deleted_at is null
    and ps.block_id = any(scope) and e.exercise_name ilike 'Seated Leg Extension%'
    and e.reps_max = 15;

  -- 2. Core into the lifts ------------------------------------------------------------
  for m in
    select * from (values
      (2, 'Dead Bug', 1, 300, null::text),
      (2, 'Side Plank', 1, 301, null),
      (2, 'Copenhagen Side Plank (short lever)', 3, 300, null),
      (4, 'Standing Dumbbell Woodchop', 3, 301, null),
      (4, 'Lead-Leg Posting Drill', 5, 300,
        'Half speed until PT clears full-speed posting. Left knee is the lead knee: soft, stacked, no snap back.'),
      (2, 'Dumbbell Plank Pull-Through', 5, 301, null)
    ) as v(src_dow, ex_name, dst_dow, dst_order, new_note)
  loop
    insert into public.program_exercises (user_id, program_session_id, exercise_order,
      exercise_name, block_part, from_week, until_week, primary_muscle,
      readiness_requirement, measure, side_mode, load_kind, sets_min, sets_max,
      reps_min, reps_max, rir_target, seconds_target, tempo, gate_key,
      substitute_name, substitute_load_kind, notes, category, counts_as_quad_set, cue,
      extra_gate_key, distance_meters_target, substitute_reps_min, substitute_reps_max,
      left_extra_sets, rest_seconds_min, station)
    select src.user_id, dst.id, m.dst_order,
      src.exercise_name, src.block_part, src.from_week, src.until_week, src.primary_muscle,
      src.readiness_requirement, src.measure, src.side_mode, src.load_kind, src.sets_min,
      src.sets_max, src.reps_min, src.reps_max, src.rir_target, src.seconds_target,
      src.tempo, src.gate_key, src.substitute_name, src.substitute_load_kind,
      coalesce(m.new_note, src.notes), src.category, src.counts_as_quad_set, src.cue,
      src.extra_gate_key, src.distance_meters_target, src.substitute_reps_min,
      src.substitute_reps_max, src.left_extra_sets, src.rest_seconds_min, src.station
    from public.program_sessions core
    join public.program_exercises src
      on src.program_session_id = core.id and src.deleted_at is null
     and src.exercise_name = m.ex_name
    join public.program_sessions dst
      on dst.block_id = core.block_id and dst.deleted_at is null
     and dst.session_type = 'lift' and dst.day_of_week = m.dst_dow
    where core.block_id = any(scope) and core.day_of_week = m.src_dow
      and core.name ilike 'Core (after ride)%' and core.deleted_at is null
      and not exists (select 1 from public.program_exercises x
        where x.program_session_id = dst.id and x.exercise_order = m.dst_order);
  end loop;

  update public.program_exercises e set deleted_at = now()
  from public.program_sessions ps
  where ps.id = e.program_session_id and e.deleted_at is null
    and ps.block_id = any(scope) and ps.name ilike 'Core (after ride)%';

  update public.program_sessions set deleted_at = now()
  where deleted_at is null and block_id = any(scope) and name ilike 'Core (after ride)%';

  -- 3. Thursday walk-jog optional -----------------------------------------------------
  update public.program_sessions set is_optional = true
  where deleted_at is null and block_id = any(scope) and session_type = 'walk_jog'
    and day_of_week = 4 and not is_optional;

  -- 4. Good Morning -> Barbell RDL ---------------------------------------------------
  update public.program_exercises e
  set exercise_name = 'Barbell RDL', sets_min = 3, sets_max = 3, reps_min = 6, reps_max = 8,
      notes = 'Heavier hinge (v2.28). Start about 95 lb, +10 lb a week while every set is RIR 2 or better. Bar close, soft knees, stop at mid-shin or when the back starts to round.'
  from public.program_sessions ps
  where ps.id = e.program_session_id and e.deleted_at is null and ps.deleted_at is null
    and ps.block_id = any(later) and ps.day_of_week = 3 and e.exercise_name = 'Good Morning';

  -- 5. Block 3 plyos: half sets in weeks 19-20 ---------------------------------------
  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, from_week, until_week, primary_muscle,
    readiness_requirement, measure, side_mode, load_kind, sets_min, sets_max,
    reps_min, reps_max, rir_target, seconds_target, tempo, gate_key,
    substitute_name, substitute_load_kind, notes, category, counts_as_quad_set, cue,
    extra_gate_key, distance_meters_target, substitute_reps_min, substitute_reps_max,
    left_extra_sets, rest_seconds_min, station, superset_group, superset_order)
  select e.user_id, e.program_session_id, e.exercise_order + 40,
    e.exercise_name, e.block_part, null, 20, e.primary_muscle,
    e.readiness_requirement, e.measure, e.side_mode, e.load_kind,
    greatest(1, ceil(e.sets_min / 2.0)::int), greatest(1, ceil(e.sets_max / 2.0)::int),
    e.reps_min, e.reps_max, e.rir_target, e.seconds_target, e.tempo, e.gate_key,
    e.substitute_name, e.substitute_load_kind,
    'Weeks 19-20: half sets while the kneecap settles. Full volume from week 21 if knee pain stays 3/10 or less and is back to baseline the next morning.',
    e.category, e.counts_as_quad_set, e.cue, e.extra_gate_key, e.distance_meters_target,
    e.substitute_reps_min, e.substitute_reps_max, e.left_extra_sets, e.rest_seconds_min,
    e.station, e.superset_group, e.superset_order
  from public.program_exercises e
  join public.program_sessions ps on ps.id = e.program_session_id
  where ps.block_id = block3 and ps.deleted_at is null and e.deleted_at is null
    and e.category = 'plyo' and e.exercise_order < 40 and e.from_week is null
    and e.until_week is null
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = e.program_session_id
        and x.exercise_order = e.exercise_order + 40);

  -- Orders +40 are taken by soft-deleted rows in some sessions (the unique key
  -- counts them): fall back to +60 for any plyo still without a half-set copy.
  insert into public.program_exercises (user_id, program_session_id, exercise_order,
    exercise_name, block_part, from_week, until_week, primary_muscle,
    readiness_requirement, measure, side_mode, load_kind, sets_min, sets_max,
    reps_min, reps_max, rir_target, seconds_target, tempo, gate_key,
    substitute_name, substitute_load_kind, notes, category, counts_as_quad_set, cue,
    extra_gate_key, distance_meters_target, substitute_reps_min, substitute_reps_max,
    left_extra_sets, rest_seconds_min, station, superset_group, superset_order)
  select e.user_id, e.program_session_id, e.exercise_order + 60,
    e.exercise_name, e.block_part, null, 20, e.primary_muscle,
    e.readiness_requirement, e.measure, e.side_mode, e.load_kind,
    greatest(1, ceil(e.sets_min / 2.0)::int), greatest(1, ceil(e.sets_max / 2.0)::int),
    e.reps_min, e.reps_max, e.rir_target, e.seconds_target, e.tempo, e.gate_key,
    e.substitute_name, e.substitute_load_kind,
    'Weeks 19-20: half sets while the kneecap settles. Full volume from week 21 if knee pain stays 3/10 or less and is back to baseline the next morning.',
    e.category, e.counts_as_quad_set, e.cue, e.extra_gate_key, e.distance_meters_target,
    e.substitute_reps_min, e.substitute_reps_max, e.left_extra_sets, e.rest_seconds_min,
    e.station, e.superset_group, e.superset_order
  from public.program_exercises e
  join public.program_sessions ps on ps.id = e.program_session_id
  where ps.block_id = block3 and ps.deleted_at is null and e.deleted_at is null
    and e.category = 'plyo' and e.exercise_order < 40
    and (e.from_week is null or e.from_week = 21) and e.until_week is null
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = e.program_session_id and x.deleted_at is null
        and x.exercise_name = e.exercise_name and x.until_week = 20)
    and not exists (select 1 from public.program_exercises x
      where x.program_session_id = e.program_session_id
        and x.exercise_order = e.exercise_order + 60);

  update public.program_exercises e set from_week = 21
  from public.program_sessions ps
  where ps.id = e.program_session_id and ps.block_id = block3 and ps.deleted_at is null
    and e.deleted_at is null and e.category = 'plyo' and e.exercise_order < 40
    and e.from_week is null and e.until_week is null;

  -- 6. Gates ------------------------------------------------------------------------
  update public.program_gates set cleared_by = 'pt'
  where deleted_at is null and gate_key in ('plyo_double', 'plyo_single', 'ke_full_range')
    and cleared_by = 'self_criteria';

  update public.program_gates
  set earliest_on = '2027-08-17',
      criteria = 'Cutting and pivoting sports. Earliest 12 months post-op (2027-08-17). Left quad 90%+ of the right''s best crane force (not same-day), plus force per kg logged; hop battery (single, triple, crossover, 6 m timed) LSI 90%+; ACL-RSI 65+; PT and surgeon OK. Injury-prevention warm-up 2x a week from then on.'
  where deleted_at is null and gate_key = 'cutting'
    and (earliest_on is null or earliest_on < '2027-08-17');

  update public.program_gates
  set criteria = replace(criteria,
    'Quad symmetry: 90% for golf and running; 100% before cutting sports (cutting gate).',
    'Quad symmetry is left vs the right''s best: 90% for golf and running. Cutting sports: see the cutting gate (earliest 2027-08-17).')
  where deleted_at is null and gate_key = 'rts' and criteria like '%100% before cutting sports%';

  -- 7. Settings -------------------------------------------------------------------
  update public.training_settings set value = 5
  where deleted_at is null and key = 'leg_barbell_fast_step_lb' and value = 10;
  update public.training_settings set value = 130
  where deleted_at is null and key = 'zone2_hr_low' and value = 125;
  update public.training_settings set value = 145
  where deleted_at is null and key = 'zone2_hr_high' and value = 135;
  update public.training_settings set value = 23
  where deleted_at is null and key = 'dexa_bf_target_jan27' and value = 21.5;
  update public.training_settings set text_value = 'On demand: scan when progress is clear, and once before the cut'
  where deleted_at is null and key = 'dexa_next_dates' and text_value like '2027-01-16%';
  update public.training_settings set value = 0.25
  where deleted_at is null and key = 'weight_rise_lb_per_week' and value = 0.5;
  update public.training_settings set value = 14
  where deleted_at is null and key = 'waist_every_days' and value = 30;
  update public.training_settings set text_value = '2027-01-18, 2027-03-29, 2027-06-21'
  where deleted_at is null and key = 'fitness_test_weeks' and text_value like '2026-12-21%';

  update public.training_settings
  set text_value = $rules$Order: readiness check, warm-up, gait drill, plyos/power, main pairs, accessories, core (last 6 min).
Supersets: alternate A1 and A2, rest after the pair. Per-leg work: left then right, no rest between. Never superset two barbell lifts (one bar, one bench).
Lift days: target 85 min, hard stop at 90. Arm volume stays at 4 sets. Isolation work 10-15 reps in every block (leg extension 10-20).
Main lifts never to failure. Accessories may go to RIR 1.
Double progression: every set at the top of the range at the target RIR or better, then +5 lb barbell / next DB / +5 s holds. Otherwise repeat.
Dumbbells max at 52.5 lb: past that, slow the tempo or move the lift to the barbell.
Per-leg lifts: left first; its reps set the target; the right matches at the same load. Progress off the left only.
No load increase unless the knee check is normal, outside deloads, and 3-night sleep is 6.5 h or more.
Kneecap pain (v2.28, PT: healing pain): up to 3/10 during a set and back to baseline the next morning is fine. Log knee pain on every leg exercise. Leg extension: 20 reps on every set before +2.5 lb, and at most +2.5 lb a week. If the left misses its reps on a leg lift in two sessions running, hold that lift one week.
Deload: one set off everything, no load increases, plyo volume halved.
Block 3 weeks 19-20: plyo sets halved; full volume from week 21 if knee pain stays 3/10 or less and settles by the next morning.
New block: last block's top working load x 1.1 per step down in reps (suggested, editable).
Hard quad sets: 18-26 a week. Hamstrings twice a week (left H:Q is an RTS gate).
Hinge: Wednesday barbell RDL 3 x 6-8 from Block 3, start about 95 lb, +10 lb a week while RIR 2+. Friday single-leg RDL stays.
Core: two exercises at the end of each lift, about 6 min. Mon dead bug + side plank; Wed Copenhagen (short lever) + DB woodchop; Fri lead-leg posting drill (half speed until PT clears it) + plank pull-through.
Rides: Tue VO2 intervals, Thu tempo 35-40, Sat long Zone 2; Sunday off. Zone 2 band and cap in Settings › Cardio (130-145 until the February lab test). Saturday long ride is protected.
Walk-jog: treadmill, Sundays from 2026-12-20 at stage 1 (1 min jog / 1 min walk x 6). Same pain rule as lifting. Thursday walk-jog is optional until the kneecap settles.
Daily: 8,000 steps (two 15-min walks: after lunch and after dinner) and the 7-min ROM check.
Pull-ups: at 30 total reps across sets, add load (belt or DB between the feet).
No conventional deadlifts. No kneeling on the left knee (half-kneel on the right only); Nordics only once kneel_pain_free is set, on a thick pad.
Pull-ups: step down onto the bench with the right leg, never drop off the bar, until the plyo_single gate is on.
Leg barbell lifts under 135 lb: +5 lb per session while the knee check is normal and every set hits RIR 2 or better.
RIR is honest reps left with clean form. Never log a default.
Lift days: 2 scoops collagen + ~50 mg vitamin C 30-45 min before the session. From 2027-01-04 (6:30 AM lifts): 6:00 water, coffee with the collagen + C and ~8 oz coconut water; lift; Huel + creatine shake and supplements right after.
Cold plunge (optional, 2-3x a week, 3-5 min): Tue/Thu/Sat/Sun mornings only, never on a lift day (cold water blunts muscle growth from that day's lift). Cold showers any day.
Knee tests: monthly battery on a Sunday, due at 30+ days (crane both legs, single-leg leg extension reps, thigh girth, single-leg sit-to-stand, ACL-RSI). First one in the 2026-12-21 test week. Gates use left vs the right's best (plus force per kg); same-day % is for reference.
Fitness battery adds eyes-closed single-leg balance (each leg, best of 2) and max dead hang. Sit-to-rise once kneel_pain_free is set.
Equipment: barbell, rack, bench with leg developer (extension and prone curl), DBs to 52.5 lb, bands, Peloton, treadmill, crane scale. No cables.
Left leg first priority: extra left sets go last, so every single-leg exercise finishes on the left.
New or returning leg movement: assisted, bodyweight, loaded slow eccentric, bottom hold, controlled concentric, speed, then fatigue. No loaded sets to fatigue until the first six are solid.
Golf: after the surgeon's OK (not before 2026-12-22) and PT approval: putting and chipping, then half swings (lead foot flared 20-30°, soft lead knee) for 2-3 weeks, then 3/4, then full.
Body comp: weight flat (±0.25 lb a week) until the cut. Cut starts only when the left quad is 90%+ of the right's best; max 0.75 lb a week; pause if left crane force drops more than 5%. DEXA on demand, one before the cut. Target October 2027: 17.5% DEXA body fat, ALMI 8.70.
Return to sport: no events planned for 2027. Cutting and pivoting sports no earlier than 2027-08-17 and only with every cutting-gate criterion. Injury-prevention warm-up 15 min twice a week from the RTS phase, permanently.
Plan edits only at test-week reviews (2027-01-18, 2027-02-22, 2027-03-29, 2027-05-03), batched into one version. PT or surgeon instructions, safety holds and bug fixes any time.
Trying to conceive: no sauna or hot tub; no curcumin, tongkat, fadogia or ashwagandha without a test-based reason.$rules$
  where deleted_at is null and key = 'program_rules' and text_value like '%Core Tue and Thu after the ride%';

  -- 8. Habits and supplements ------------------------------------------------------
  update public.supplements set deleted_at = now(), is_active = false
  where deleted_at is null and kind = 'habit'
    and name in ('Exercise snacks 4-5 min (office days)', 'Wash sheets (weekly)',
                 'Foundation Training (8-10 min)', 'Mobility (15 min)');

  insert into public.supplements (user_id, name, kind, is_active)
  select owner, v.name, v.kind, v.active
  from (values
    ('Foundation + mobility 10 min (non-lift mornings)', 'habit', false),
    ('Huel Black (with creatine)', 'supplement', true),
    ('Brazil nuts', 'supplement', true)
  ) as v(name, kind, active)
  where owner is not null
    and not exists (select 1 from public.supplements s
      where s.user_id = owner and s.name = v.name and s.deleted_at is null);

  -- 9. Version and note -----------------------------------------------------------
  update public.training_programs
  set version = 'program v2.28, 2026-12-15',
      notes = notes || E'\n\nPlan unlock v2.28 (owner, 2026-12-15 pre-Block-1 review): slower leg ramp (leg extension to 20 reps, +2.5 lb a week max; barbell legs +5 lb), knee pain logged per leg exercise; Block 3 plyos half sets weeks 19-20; Wednesday barbell RDL replaces the good morning; core moved into the lifts; Thursday walk-jog optional, Sunday walk-jog from 12/20; Zone 2 130-145; plyo and full-range extension gates recorded as PT-cleared; cutting gate 12 months + 90% of right''s best, hops 90%, ACL-RSI 65; body comp flat until a knee-gated cut, 17.5% by Oct 2027; DEXA on demand; monthly knee battery; habits and supplements trimmed to a reference list; plan edits only at test-week reviews. Plan re-locked.'
  where is_active and deleted_at is null and version like 'program v2.27%';
end $$;
