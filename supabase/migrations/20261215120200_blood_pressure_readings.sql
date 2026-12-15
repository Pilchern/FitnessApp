-- Home blood pressure from Apple Health (owner decision 2026-12-15): readings
-- entered in the Health app arrive through Health Auto Export and are shown as
-- a 7-day average, morning vs evening, flagged at 130/80 or higher. The old
-- browser-only BP tracker stays as an archive; nothing is imported from it.
--
-- measured_local is the phone's wall-clock time (same convention as
-- overnight_samples). Upserted on (user_id, measured_local, source), so a
-- resend of the same reading replaces it.
--
-- Additive only. Idempotent. Apply BEFORE the code merges.
--
-- Down (manual): drop table if exists public.blood_pressure_readings;

create table if not exists public.blood_pressure_readings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  measured_local timestamp not null,
  systolic smallint not null,
  diastolic smallint not null,
  pulse smallint,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint blood_pressure_readings_systolic_check check (systolic between 60 and 260),
  constraint blood_pressure_readings_diastolic_check check (diastolic between 30 and 160),
  constraint blood_pressure_readings_order_check check (systolic > diastolic),
  constraint blood_pressure_readings_pulse_check check (pulse is null or pulse between 25 and 230),
  constraint blood_pressure_readings_source_check check (source ~ '^[a-z0-9_]{1,40}$'),
  constraint blood_pressure_readings_unique unique (user_id, measured_local, source)
);

drop trigger if exists set_blood_pressure_readings_updated_at
  on public.blood_pressure_readings;
create trigger set_blood_pressure_readings_updated_at
before update on public.blood_pressure_readings
for each row execute function public.set_updated_at();

create index if not exists blood_pressure_readings_user_time_idx
  on public.blood_pressure_readings (user_id, measured_local desc)
  where deleted_at is null;

alter table public.blood_pressure_readings enable row level security;

drop policy if exists "blood_pressure_readings_select_own" on public.blood_pressure_readings;
create policy "blood_pressure_readings_select_own" on public.blood_pressure_readings
  for select to authenticated using (public.owns_row(user_id));
drop policy if exists "blood_pressure_readings_insert_own" on public.blood_pressure_readings;
create policy "blood_pressure_readings_insert_own" on public.blood_pressure_readings
  for insert to authenticated with check (public.owns_row(user_id));
drop policy if exists "blood_pressure_readings_update_own" on public.blood_pressure_readings;
create policy "blood_pressure_readings_update_own" on public.blood_pressure_readings
  for update to authenticated using (public.owns_row(user_id)) with check (public.owns_row(user_id));

-- The app reads and writes with the service role (same posture as fitness_tests).
revoke all on public.blood_pressure_readings from anon, authenticated;
