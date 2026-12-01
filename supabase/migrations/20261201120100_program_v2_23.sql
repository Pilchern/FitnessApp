-- Program v2.23 (owner request 2026-12-01): training research integration.
-- Requires part A (20261201120000: 'tempo' ride kind). Apply AFTER the v2.23
-- code is deployed: older code rejects a 'tempo' program session on read.
--
--  1. Thursday ride, Block 2 on (weeks 14-36; deloads borrow it): Zone 2 45
--     min + 6 x 20 s sprints -> tempo, 35-40 min, HR band in Settings. The
--     sprints follow Zone 2 rides only, so they drop with the change; the
--     sprint setting is switched off to match.
--  2. Settings, Cardio: tempo_hr_low/high 140/155 bpm [inferred from the
--     manual Watch zones, Z3 146-157, under the 125-135 Zone 2 band].
--  3. Wednesday lift, Block 2 on: Farmer Carry 3 x 40 s, dumbbells, last.
--  4. Warm-up: six steps, 10 min (session budget 5 -> 10 min).
--  5. Program rules: cold plunge Tue/Thu/Sat/Sun only (never a lift day),
--     Thursday tempo, extra left sets last, the progression ladder for new
--     or returning leg movements, fertility guardrails.
--  6. Cardio rules: Thursday tempo falls back to Zone 2 on a knee day off.
--  7. Gates: new hop_battery (PT clears max-effort hop tests); cutting gate
--     criteria add the hop battery (its 100% quad symmetry line stays).
--  8. Fitness test battery weeks: 2027-01-11 (baseline, week 22 deload),
--     2027-03-22 (week 32), 2027-06-21.
--  9. Nutrition: net carbs 220 -> 255 g, fat 85 -> 70 g, fiber 38 -> 35 g
--     (13-15 g per 1,000 kcal at 2,450 kcal = 32-37 g).
-- 10. Habit: Exercise snacks 4-5 min (office days).
-- 11. Program version.
--
-- Idempotent. No deletes. Reversible: see "Down" at the end.

create temp view v223_blocks as
select b.id, b.name, b.start_week
from public.program_blocks b
join public.training_programs p on p.id = b.program_id and p.is_active and p.deleted_at is null
where b.deleted_at is null and b.start_week between 14 and 36;

-- 1. Thursday tempo -------------------------------------------------------------
update public.program_sessions s
set ride_kind = 'tempo',
    name = 'Peloton tempo',
    minutes_min = 35,
    minutes_max = 40,
    structure = 'Seated, cadence 85 to 95. 8 min easy, then 25-30 min steady tempo in the Settings tempo band (talking is hard), then the nasal cool-down. Add 5 W when the last tempo ride sat under the band.',
    updated_at = now()
where s.block_id in (select id from v223_blocks)
  and s.deleted_at is null
  and s.session_type = 'peloton'
  and s.day_of_week = 4
  and s.ride_kind = 'zone2';

update public.training_settings
set value = 0,
    label = 'Zone 2 ride sprints on (1 = 6 x 20 s all-out / 40 s easy after ~37 min; off since v2.23, Thursday is tempo)',
    updated_at = now()
where deleted_at is null and key = 'sprint_finisher_cleared' and value is distinct from 0;

-- 2. Tempo heart rate band --------------------------------------------------------
insert into public.training_settings
  (user_id, key, value, text_value, label, unit, group_name, sort_order)
select u.user_id, v.key, v.value, null, v.label, 'bpm', 'Cardio', v.sort
from (select distinct user_id from public.training_settings where deleted_at is null) u
cross join (values
  ('tempo_hr_low', 140::numeric, 'Tempo ride heart rate, low end', 32::smallint),
  ('tempo_hr_high', 155::numeric, 'Tempo ride heart rate, high end', 34::smallint)
) as v(key, value, label, sort)
where not exists (
  select 1 from public.training_settings x
  where x.user_id = u.user_id and x.key = v.key and x.deleted_at is null
);

-- 3. Wednesday farmer carry ---------------------------------------------------------
insert into public.program_exercises
  (user_id, program_session_id, exercise_order, exercise_name, block_part,
   primary_muscle, readiness_requirement, measure, side_mode, load_kind,
   sets_min, sets_max, reps_min, reps_max, seconds_target, category,
   counts_as_quad_set, cue)
select s.user_id, s.id, 160, 'Farmer Carry', 'upper', null, 'normal', 'time',
       'bilateral', 'dumbbell', 3, 3, null, null, 40, 'accessory', false,
       'Heaviest pair you can walk tall with (52.5 lb max). Short, even steps; ribs down. Add 5 s a set each week; at 60 s, add a pause at each turn.'
from public.program_sessions s
where s.block_id in (select id from v223_blocks)
  and s.deleted_at is null
  and s.session_type = 'lift'
  and s.day_of_week = 3
  and not exists (
    select 1 from public.program_exercises x
    where x.program_session_id = s.id and x.exercise_name = 'Farmer Carry'
      and x.deleted_at is null
  );

-- 4. Warm-up --------------------------------------------------------------------------
update public.training_settings
set text_value = '10 min, in order. 1) Foam roll quads, glutes, upper back (2 min). 2) Rocking hip and ankle mobility (1 min). 3) Correctives: band TKE 15/leg, open book x6/side. 4) Activation: glute bridge x10, band side step 1 set. 5) Pattern: bodyweight box squat x10, hip hinge x10. 6) Primer: speed skaters or low pogos x5 (within gates). No static stretching before power work.',
    updated_at = now()
where deleted_at is null and key = 'warm_up'
  and text_value is distinct from '10 min, in order. 1) Foam roll quads, glutes, upper back (2 min). 2) Rocking hip and ankle mobility (1 min). 3) Correctives: band TKE 15/leg, open book x6/side. 4) Activation: glute bridge x10, band side step 1 set. 5) Pattern: bodyweight box squat x10, hip hinge x10. 6) Primer: speed skaters or low pogos x5 (within gates). No static stretching before power work.';

update public.training_settings
set value = 10, updated_at = now()
where deleted_at is null and key = 'session_warm_up_minutes' and value is distinct from 10;

-- 5. Program rules (line edits; each is a no-op once applied) ---------------------------
update public.training_settings
set text_value = replace(text_value,
      'Cold plunge: never within 6 h after a lift.',
      'Cold plunge: Tue/Thu/Sat/Sun mornings only, never on a lift day (cold water blunts muscle growth from that day''s lift). Cold showers any day.'),
    updated_at = now()
where deleted_at is null and key = 'program_rules'
  and text_value like '%Cold plunge: never within 6 h after a lift.%';

update public.training_settings
set text_value = replace(text_value,
      'Rides: Tue VO2 intervals, Thu Zone 2 45, Sat long Zone 2;',
      'Rides: Tue VO2 intervals, Thu tempo 35-40, Sat long Zone 2;'),
    updated_at = now()
where deleted_at is null and key = 'program_rules'
  and text_value like '%Rides: Tue VO2 intervals, Thu Zone 2 45, Sat long Zone 2;%';

update public.training_settings
set text_value = text_value || E'\n' ||
      'Left leg first priority: extra left sets go last, so every single-leg exercise finishes on the left.' || E'\n' ||
      'New or returning leg movement: assisted, bodyweight, loaded slow eccentric, bottom hold, controlled concentric, speed, then fatigue. No loaded sets to fatigue until the first six are solid.' || E'\n' ||
      'Trying to conceive: no sauna or hot tub; no curcumin, tongkat, fadogia or ashwagandha without a test-based reason.',
    updated_at = now()
where deleted_at is null and key = 'program_rules'
  and text_value not like '%Left leg first priority:%';

-- 6. Cardio rules --------------------------------------------------------------------------
update public.training_settings
set text_value = replace(text_value,
      'Knee flare-up: Tue intervals become Zone 2 for the same minutes (automatic on a knee day off).',
      'Knee flare-up: Tue intervals and Thu tempo become Zone 2 for the same minutes (automatic on a knee day off).'),
    updated_at = now()
where deleted_at is null and key = 'cardio_rules'
  and text_value like '%Knee flare-up: Tue intervals become Zone 2 for the same minutes (automatic on a knee day off).%';

-- 7. Gates ------------------------------------------------------------------------------------
insert into public.program_gates (user_id, gate_key, label, criteria, notes)
select u.user_id, 'hop_battery', 'Hop test battery (max effort)',
       'PT OK for max-effort single-leg hop tests (single, triple, crossover, 6 m timed). Until then hop entry stays hidden on the knee screen.',
       'Added 2026-12-01 (v2.23). Owner: PT clears it.'
from (select distinct user_id from public.training_programs where is_active and deleted_at is null) u
where not exists (
  select 1 from public.program_gates x
  where x.user_id = u.user_id and x.gate_key = 'hop_battery'
);

update public.program_gates
set criteria = criteria || ' Hop battery (single, triple, crossover, 6 m timed) LSI 90%+.',
    updated_at = now()
where deleted_at is null and gate_key = 'cutting'
  and criteria not like '%Hop battery%';

-- 8. Fitness test battery weeks ----------------------------------------------------------------
update public.training_settings
set text_value = '2027-01-11, 2027-03-22, 2027-06-21', updated_at = now()
where deleted_at is null and key = 'fitness_test_weeks'
  and text_value is distinct from '2027-01-11, 2027-03-22, 2027-06-21';

-- 9. Nutrition targets -----------------------------------------------------------------------------
update public.training_settings set value = 255, updated_at = now()
where deleted_at is null and key = 'net_carbs_target_g' and value is distinct from 255;
update public.training_settings set value = 70, updated_at = now()
where deleted_at is null and key = 'fat_target_g' and value is distinct from 70;
update public.profiles set daily_fiber_grams_target = 35, updated_at = now()
where daily_fiber_grams_target is distinct from 35;

-- 10. Habit ------------------------------------------------------------------------------------------
insert into public.supplements (user_id, name, kind, is_active)
select u.user_id, 'Exercise snacks 4-5 min (office days)', 'habit', true
from (select distinct user_id from public.training_programs where is_active and deleted_at is null) u
where not exists (
  select 1 from public.supplements x
  where x.user_id = u.user_id and x.name = 'Exercise snacks 4-5 min (office days)'
    and x.deleted_at is null
);

-- 11. Version -------------------------------------------------------------------------------------------
update public.training_programs
set version = 'program v2.23, 2026-12-01', updated_at = now()
where is_active and deleted_at is null and version is distinct from 'program v2.23, 2026-12-01';

-- Down (manual, in this order):
--   update supplements set deleted_at = now() where name = 'Exercise snacks 4-5 min (office days)' and deleted_at is null;
--   update profiles set daily_fiber_grams_target = 38;
--   update training_settings set value = 220 where key = 'net_carbs_target_g';
--   update training_settings set value = 85 where key = 'fat_target_g';
--   update training_settings set text_value = '2026-12-21, 2027-06-21' where key = 'fitness_test_weeks';
--   update program_gates set criteria = replace(criteria, ' Hop battery (single, triple, crossover, 6 m timed) LSI 90%+.', '') where gate_key = 'cutting';
--   update program_gates set deleted_at = now() where gate_key = 'hop_battery';
--   reverse the replace() calls in 5 and 6; strip the three appended program_rules lines;
--   update training_settings set value = 5 where key = 'session_warm_up_minutes';
--   restore the warm_up text (v2.22 value in this file's header history / git);
--   update program_exercises set deleted_at = now() where exercise_name = 'Farmer Carry' and deleted_at is null;
--   update training_settings set deleted_at = now() where key in ('tempo_hr_low', 'tempo_hr_high') and deleted_at is null;
--   update training_settings set value = 1 where key = 'sprint_finisher_cleared';
--   Thursday rows: ride_kind 'zone2', name 'Peloton Zone 2', minutes 45/45, structure back to the v2.22 text;
--   update training_programs set version = 'program v2.22, 2026-11-30' where is_active;
