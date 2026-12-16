-- Nutrition tracking retired (owner, 2026-12-16: Cronometer no longer used;
-- owner approved dropping the table). The app stopped reading and writing
-- nutrition_logs in #159. Checked before the drop: no foreign keys, views or
-- functions depend on it; 14 old manual rows, last 2026-11-08.
-- Destructive by design; idempotent.
drop table if exists public.nutrition_logs;
