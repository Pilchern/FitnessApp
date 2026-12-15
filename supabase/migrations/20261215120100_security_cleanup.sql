-- Security and data cleanup from the 2026-12-15 review (owner approved).
--
-- 1. PT Tracker is frozen (absorbed 2026-11-03): its two SECURITY DEFINER RPCs
--    no longer need to be callable by signed-in users (Supabase advisor
--    0029). The functions stay; only EXECUTE for authenticated is revoked.
-- 2. Strava connection retired: it has errored since 2026-10-12 and the app
--    does not use Strava. Soft delete so sync sweeps skip it.
--
-- seed_staging.run is still left alone (see 20261020170300).
-- Old sync_job_runs rows (over 30 days) are deleted once, outside migrations,
-- because a time-relative delete does not belong in a replayable file.
--
-- Idempotent.

revoke execute on function public.pt_tracker_pull() from authenticated, anon, public;
revoke execute on function public.pt_tracker_push(integer, jsonb, jsonb)
  from authenticated, anon, public;

do $$
begin
  update public.integration_connections
  set deleted_at = now(), status = 'disconnected', disconnected_at = coalesce(disconnected_at, now())
  where provider = 'strava' and deleted_at is null;
end $$;
