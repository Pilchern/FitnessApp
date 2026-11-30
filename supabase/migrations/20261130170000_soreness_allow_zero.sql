-- Soreness 0 = none (owner report 2026-11-30: tapping 0 on the Today card's
-- soreness row failed on recovery_checkins_soreness_level_check, which only
-- allowed 1-10). Widen to 0-10; every existing value still passes.
-- Idempotent. Down: re-add the 1-10 check after clearing any 0s.

alter table public.recovery_checkins
  drop constraint if exists recovery_checkins_soreness_level_check,
  add constraint recovery_checkins_soreness_level_check
    check (soreness_level is null or (soreness_level >= 0 and soreness_level <= 10));
