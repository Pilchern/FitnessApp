-- Program v2.30: slant board in the lift-day warm-up (owner unlock in session,
-- 2026-12-18: "Look at the current plan and incorporate where it makes sense
-- when you think is best", after a slant board arrived).
--
-- Only change: warm-up step 2 does its ankle rocks standing toes-up on the
-- slant board. Same 1 minute, no sets, loads or order change. Why there: the
-- heel-elevated goblet squat it would have replaced ended with Block 1 (week
-- 12), and the board's other uses (decline / Spanish squat, decline
-- step-down) load the patellar tendon and wait on PT sign-off.
--
-- Data only, idempotent: each update matches only the pre-v2.30 text.

do $$
begin
  update public.training_settings
  set text_value = replace(
        text_value,
        '2) Rocking hip and ankle mobility (1 min).',
        '2) Rocking hip mobility, then ankle rocks standing toes-up on the slant board, knees forward over the toes (1 min).')
  where key = 'warm_up' and deleted_at is null
    and text_value like '%2) Rocking hip and ankle mobility (1 min).%';

  update public.training_programs
  set version = 'program v2.30, 2026-12-18',
      notes = notes || E'\n\nPlan unlock v2.30 (owner, 2026-12-18): slant board in warm-up step 2 (ankle rocks toes-up on the board, same 1 min). Decline squat / decline step-down on the board only after PT clears them. Plan re-locked.'
  where is_active and deleted_at is null and version like 'program v2.29%';
end $$;
