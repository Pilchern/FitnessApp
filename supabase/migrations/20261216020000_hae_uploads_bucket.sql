-- Private Storage bucket for the Health Auto Export relay
-- (supabase/functions/hae-relay). Vercel refuses function requests over
-- 4.5 MB, so the relay parks a large HAE body here as <userId>/<uuid>.json
-- and the app reads it once and deletes it. No storage.objects policies: only
-- the service role (the relay and the app's server) can read or write it.
-- Additive and idempotent; no table, so no updated_at trigger or soft delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hae-uploads', 'hae-uploads', false, 52428800, array['application/json'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
