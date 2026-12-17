-- Program v2.29: lift efficiency audit (owner unlock in session, 2026-12-17:
-- "Yeah go ahead and push it all live" after the efficiency audit).
--
-- Why: Block 2 lift days ran a median 92 min (75-106), 4 of 9 finished the next
-- morning. Rest between per-leg and isolation sets ran 2-3x the plan's own
-- assumptions and changeovers cost ~18 min a session. Target is 60 min, hard
-- stop 65. Left-leg volume is unchanged; the cuts are low-priority sets and the
-- right leg only.
--
-- Block 3 Heavy + Power (weeks 19-21) only. Later blocks are left for the
-- 2027-01-18 test-week review.
--   Mon: squat and bench rest floor 180 -> 150 s; bench 4 -> 3 sets; leg
--        extension 4 -> 3 sets with 2 extra left (L stays 5, R 4 -> 3);
--        triceps 4 -> 3; hip thrust 3 -> 2, rest 180 -> 90; side plank inside
--        the squat pair (A3); dead bug 3 -> 2 inside the bench pair (B3).
--   Wed: step-up rest 180 -> 90 and paired with the forward step-down (same
--        box) and the barbell row (B1-B3); row 4 -> 3, rest 120; RDL rest 120;
--        rear delt fly 3 -> 2; DB curl 4 -> 2 at RIR 1; farmer carry 3 -> 2
--        paired with the Copenhagen (E); woodchop removed.
--   Fri: front squat and chin-up rest 180 -> 150; plank pull-through inside
--        the front squat pair (A3); leg extension 4 -> 3 with 2 extra left
--        (L 5, R 3); leg curl 3 -> 2 with 2 extra left (L 4, R 2); close-grip
--        bench rest 180 -> 120; hammer curl 4 -> 2 at RIR 1; triceps removed;
--        lateral raise 3 -> 2 and posting drill inside the close-grip pair
--        (C3, C4); calf raise 3 -> 2 with 2 extra left (L 4, R 2) paired with
--        the single-leg RDL (D).
-- Settings: lift day target 85 -> 60 min, hard stop 90 -> 65; program rules
-- rewritten for station blocks, alternating per-leg work and core in rests.
-- Version v2.29 and note.
--
-- Idempotent: every update is guarded by the old value; the soft deletes only
-- touch live rows.

do $$
declare
  mon constant uuid := 'b400c04a-306a-48b1-9e45-861d1ff237ca';
  wed constant uuid := '966febd1-593c-4921-a4ef-aaf67e85a0f0';
  fri constant uuid := '44d5e10a-77e1-476b-a8d7-a446bc379172';
begin
  -- Monday ---------------------------------------------------------------------
  update public.program_exercises set rest_seconds_min = 150
  where program_session_id = mon and deleted_at is null and exercise_order = 200
    and exercise_name = 'Barbell Back Squat (to parallel)' and rest_seconds_min = 180;

  update public.program_exercises set sets_min = 3, sets_max = 3, rest_seconds_min = 150
  where program_session_id = mon and deleted_at is null and exercise_order = 210
    and exercise_name = 'Barbell Bench Press' and sets_max = 4;

  update public.program_exercises set sets_min = 3, sets_max = 3, left_extra_sets = 2
  where program_session_id = mon and deleted_at is null and exercise_order = 220
    and exercise_name = 'Seated Leg Extension (full range)' and sets_max = 4;

  update public.program_exercises set sets_min = 3, sets_max = 3
  where program_session_id = mon and deleted_at is null and exercise_order = 221
    and exercise_name = 'Tricep Extension' and sets_max = 4;

  update public.program_exercises set sets_min = 2, sets_max = 2, rest_seconds_min = 90
  where program_session_id = mon and deleted_at is null and exercise_order = 230
    and exercise_name = 'Barbell Hip Thrust' and sets_max = 3;

  update public.program_exercises set sets_min = 2, sets_max = 2, superset_group = 'B', superset_order = 3
  where program_session_id = mon and deleted_at is null and exercise_order = 300
    and exercise_name = 'Dead Bug' and superset_group is null;

  update public.program_exercises set superset_group = 'A', superset_order = 3
  where program_session_id = mon and deleted_at is null and exercise_order = 301
    and exercise_name = 'Side Plank' and superset_group is null;

  -- Wednesday ------------------------------------------------------------------
  update public.program_exercises set rest_seconds_min = 90, superset_group = 'B', superset_order = 1
  where program_session_id = wed and deleted_at is null and exercise_order = 110
    and exercise_name = 'DB Step-Up (12")' and rest_seconds_min = 180;

  update public.program_exercises set superset_group = 'B', superset_order = 2
  where program_session_id = wed and deleted_at is null and exercise_order = 112
    and exercise_name = 'Forward Step-Down' and superset_group is null;

  update public.program_exercises set sets_min = 3, sets_max = 3, rest_seconds_min = 120,
    superset_group = 'B', superset_order = 3
  where program_session_id = wed and deleted_at is null and exercise_order = 115
    and exercise_name = 'Barbell Row' and sets_max = 4;

  update public.program_exercises set rest_seconds_min = 120
  where program_session_id = wed and deleted_at is null and exercise_order = 120
    and exercise_name = 'Barbell RDL' and rest_seconds_min is null;

  update public.program_exercises set sets_min = 2, sets_max = 2
  where program_session_id = wed and deleted_at is null and exercise_order = 121
    and exercise_name = 'Chest-Supported Rear Delt Fly' and sets_max = 3;

  update public.program_exercises set sets_min = 2, sets_max = 2, rir_target = 1
  where program_session_id = wed and deleted_at is null and exercise_order = 131
    and exercise_name = 'Dumbbell Curl' and sets_max = 4;

  update public.program_exercises set sets_min = 2, sets_max = 2, superset_group = 'E', superset_order = 1
  where program_session_id = wed and deleted_at is null and exercise_order = 160
    and exercise_name = 'Farmer Carry' and sets_max = 3;

  update public.program_exercises set superset_group = 'E', superset_order = 2
  where program_session_id = wed and deleted_at is null and exercise_order = 300
    and exercise_name = 'Copenhagen Side Plank (short lever)' and superset_group is null;

  update public.program_exercises set deleted_at = now()
  where program_session_id = wed and deleted_at is null and exercise_order = 301
    and exercise_name = 'Standing Dumbbell Woodchop';

  -- Friday ---------------------------------------------------------------------
  update public.program_exercises set rest_seconds_min = 150
  where program_session_id = fri and deleted_at is null and exercise_order in (200, 201)
    and exercise_name in ('Front Squat', 'Chin-Up') and rest_seconds_min = 180;

  update public.program_exercises set superset_group = 'A', superset_order = 3
  where program_session_id = fri and deleted_at is null and exercise_order = 301
    and exercise_name = 'Dumbbell Plank Pull-Through' and superset_group is null;

  update public.program_exercises set sets_min = 3, sets_max = 3, left_extra_sets = 2
  where program_session_id = fri and deleted_at is null and exercise_order = 210
    and exercise_name = 'Seated Leg Extension (full range)' and sets_max = 4;

  update public.program_exercises set sets_min = 2, sets_max = 2, left_extra_sets = 2
  where program_session_id = fri and deleted_at is null and exercise_order = 211
    and exercise_name = 'Prone Leg Curl (single-leg)' and sets_max = 3;

  update public.program_exercises set rest_seconds_min = 120
  where program_session_id = fri and deleted_at is null and exercise_order = 220
    and exercise_name = 'Close-Grip Bench Press' and rest_seconds_min = 180;

  update public.program_exercises set sets_min = 2, sets_max = 2, rir_target = 1
  where program_session_id = fri and deleted_at is null and exercise_order = 221
    and exercise_name = 'Hammer Curl' and sets_max = 4;

  update public.program_exercises set deleted_at = now()
  where program_session_id = fri and deleted_at is null and exercise_order = 231
    and exercise_name = 'Tricep Extension';

  update public.program_exercises set sets_min = 2, sets_max = 2, superset_group = 'C', superset_order = 3
  where program_session_id = fri and deleted_at is null and exercise_order = 232
    and exercise_name = 'Lateral Raise' and sets_max = 3;

  update public.program_exercises set superset_group = 'C', superset_order = 4
  where program_session_id = fri and deleted_at is null and exercise_order = 300
    and exercise_name = 'Lead-Leg Posting Drill' and superset_group is null;

  update public.program_exercises set sets_min = 2, sets_max = 2, left_extra_sets = 2,
    superset_group = 'D', superset_order = 2
  where program_session_id = fri and deleted_at is null and exercise_order = 240
    and exercise_name = 'Single-Leg Calf Raise' and sets_max = 3;

  -- Settings -------------------------------------------------------------------
  update public.training_settings set value = 60
  where deleted_at is null and key = 'lift_session_target_minutes' and value = 85;

  update public.training_settings set value = 65
  where deleted_at is null and key = 'lift_session_max_minutes' and value = 90;

  update public.training_settings
  set text_value = replace(replace(replace(replace(text_value,
    'Order: readiness check, warm-up, gait drill, plyos/power, main pairs, accessories, core (last 6 min).',
    'Order: readiness check, warm-up (8 min, ramp sets on the first lift), plyos/power, station blocks. Core and light fillers go inside the heavy-lift rests, not at the end.'),
    'Supersets: alternate A1 and A2, rest after the pair. Per-leg work: left then right, no rest between.',
    'Supersets: one station per block; stage the next bar or dumbbells during the last rest. Per-leg work alternates left and right: the other leg''s set is the rest (about 60 s), left first and last. On the leg attachment run all extension sets, then all curl sets.'),
    'Lift days: target 85 min, hard stop at 90. Arm volume stays at 4 sets.',
    'Lift days: target 60 min, hard stop at 65 (v2.29). Arm isolation 2-3 sets, last set RIR 0-1.'),
    'Core: two exercises at the end of each lift, about 6 min. Mon dead bug + side plank; Wed Copenhagen (short lever) + DB woodchop; Fri lead-leg posting drill (half speed until PT clears it) + plank pull-through.',
    'Core inside rests: Mon side plank in the squat rests, dead bug in the bench rests; Wed Copenhagen with the farmer carry; Fri plank pull-through in the front squat rests, lead-leg posting drill (half speed until PT clears it) in the close-grip bench rests.')
  where deleted_at is null and key = 'program_rules'
    and text_value like '%Lift days: target 85 min, hard stop at 90.%';

  -- Version and note -----------------------------------------------------------
  update public.training_programs
  set version = 'program v2.29, 2026-12-17',
      notes = notes || E'\n\nPlan unlock v2.29 (owner, 2026-12-17 lift efficiency audit): lift days target 60 min, hard stop 65. Block 3: squat, bench, front squat, chin-up rest 150 s, close-grip bench 120 s; bench, row, rear delt fly, triceps, curls, hip thrust, carry trimmed; woodchop and Friday triceps removed; right leg extension, Friday leg curl and Friday calf cut by one set each, left unchanged; core and light work inside heavy-lift rests; per-leg work alternates legs. Plan re-locked.'
  where is_active and deleted_at is null and version like 'program v2.28%';
end $$;
