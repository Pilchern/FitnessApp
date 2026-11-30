-- PT 11/25 (visit 34): clinic progressed single-leg hops to mini hops
-- forward/back and side to side, 2 x 10 each. Owner asked for the one-leg
-- jumps to match. Block 2 Friday "Single-Leg Hop in Place" (2 x 10 per leg,
-- plyo_single gate, normal knee check only) becomes that drill in the same
-- slot: 4 sets of 10 per leg, sets 1-2 forward/back, 3-4 side to side. The
-- deload still halves it. HEP rows are unchanged (PT's last HEP sheet is 11/6).
--
-- Idempotent. Down:
--   update program_exercises set exercise_name = 'Single-Leg Hop in Place',
--     sets_min = 2, sets_max = 2, cue = 'Quiet landings, knee over the toes.'
--   where exercise_name = 'Single-Leg Mini Hop (forward/back + side to side)';

update public.program_exercises e
set exercise_name = 'Single-Leg Mini Hop (forward/back + side to side)',
    sets_min = 4,
    sets_max = 4,
    cue = 'PT 11/25. Sets 1-2 forward/back, sets 3-4 side to side; 10 hops per leg, left first. Small quick hops, quiet landing, knee over the toes. Stop with pain beneath the kneecap.',
    updated_at = now()
from public.program_sessions s
join public.program_blocks b on b.id = s.block_id and b.deleted_at is null
join public.training_programs p on p.id = b.program_id and p.is_active and p.deleted_at is null
where s.id = e.program_session_id and s.deleted_at is null
  and e.deleted_at is null
  and b.name = 'Block 2 Strength'
  and e.exercise_name = 'Single-Leg Hop in Place';
