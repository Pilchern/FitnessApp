-- Per-ride sample series from Health Auto Export (heart rate, power,
-- cadence), so VO2 interval outputs and heart rate recovery can be
-- recomputed later instead of living only as the summary the importer
-- derived on the day. One row per session and metric; a resend of the same
-- ride replaces it.
--
-- points is a compact array of [offset_seconds, value] pairs from
-- started_at. bucket_seconds is the export's grouping (60 for HAE "Minutes";
-- null when the samples are irregular). sources lists the Apple Health
-- sources the points came from (e.g. the Watch, Peloton).
--
-- Additive only. Idempotent. Apply BEFORE the code merges.
--
-- Down (manual): drop table if exists public.cardio_session_series;

create table if not exists public.cardio_session_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  cardio_session_id uuid not null references public.cardio_sessions (id) on delete cascade,
  metric text not null,
  started_at timestamptz not null,
  bucket_seconds integer,
  points jsonb not null,
  sources text[] not null default '{}',
  source_provider text not null default 'apple_health',
  source_external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint cardio_session_series_metric_check
    check (metric in ('heart_rate', 'power', 'cadence')),
  constraint cardio_session_series_bucket_check
    check (bucket_seconds is null or bucket_seconds between 1 and 3600),
  constraint cardio_session_series_points_check
    check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) <= 20000),
  constraint cardio_session_series_unique unique (cardio_session_id, metric)
);

drop trigger if exists set_cardio_session_series_updated_at
  on public.cardio_session_series;
create trigger set_cardio_session_series_updated_at
before update on public.cardio_session_series
for each row execute function public.set_updated_at();

create index if not exists cardio_session_series_user_idx
  on public.cardio_session_series (user_id, started_at desc)
  where deleted_at is null;

alter table public.cardio_session_series enable row level security;

drop policy if exists "cardio_session_series_select_own" on public.cardio_session_series;
create policy "cardio_session_series_select_own" on public.cardio_session_series
  for select to authenticated using (public.owns_row(user_id));

-- The app reads and writes with the service role (same posture as
-- blood_pressure_readings).
revoke all on public.cardio_session_series from anon, authenticated;
