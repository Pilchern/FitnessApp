-- Program v2.24 (owner request 2026-12-01, plan unlocked for this change):
-- walk-jog moves to Sunday only, so Tuesday VO2 intervals run as planned.
-- A walk-jog day turns that day's interval ride into a short Zone 2 ride,
-- so a Tuesday walk-jog cost the only VO2 session of the week (and the
-- monthly bike test). The owner expects to walk-jog at PT as well.
--
--  1. Tuesday walk-jog rows, Block 2 on (start week 14+; deloads borrow
--     them): soft-deleted. Earlier blocks keep theirs so past weeks read
--     as they were planned.
--  2. Program rules: "walk-jog goes Tue and Sun" -> "walk-jog goes Sun".
--  3. Program version.
--
-- Data only. Idempotent. Reversible: see "Down" at the end.

-- 1. Tuesday walk-jog -------------------------------------------------------
update public.program_sessions s
set deleted_at = now(), updated_at = now()
from public.program_blocks b
join public.training_programs p
  on p.id = b.program_id and p.is_active and p.deleted_at is null
where s.block_id = b.id
  and b.deleted_at is null
  and b.start_week >= 14
  and s.session_type = 'walk_jog'
  and s.day_of_week = 2
  and s.deleted_at is null;

-- 2. Program rules ----------------------------------------------------------
update public.training_settings
set text_value = replace(text_value,
      'walk-jog goes Tue and Sun.',
      'walk-jog goes Sun (PT days add more).'),
    updated_at = now()
where deleted_at is null and key = 'program_rules'
  and text_value like '%walk-jog goes Tue and Sun.%';

-- 3. Version ----------------------------------------------------------------
update public.training_programs
set version = 'program v2.24, 2026-12-01', updated_at = now()
where is_active and deleted_at is null
  and version is distinct from 'program v2.24, 2026-12-01';

-- Down (manual):
--   update program_sessions s set deleted_at = null from program_blocks b
--     where s.block_id = b.id and b.start_week >= 14 and s.session_type = 'walk_jog'
--     and s.day_of_week = 2 and s.deleted_at::date = '2026-12-01';
--   reverse the replace() in 2;
--   update training_programs set version = 'program v2.23, 2026-12-01' where is_active;
