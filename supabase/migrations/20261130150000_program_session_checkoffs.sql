-- Check-offs (owner request 2026-11-30): "every lift, workout, core, neck,
-- all of it has a way to check it off as complete or log it".
--
-- Lifts are logged in the strength logger and rides are logged or synced;
-- the other program sessions (PT HEP, fast drills, core + push-ups + neck,
-- evening mobs, walk-jog) had no way to be marked done. One row = that
-- session done on that date. Kept apart from program_session_outcomes
-- (skip / red-flag stop) so their rules and the week's lift/ride counts are
-- untouched.
--
-- Additive only. Idempotent. Down: drop table public.program_session_checkoffs;

create table if not exists public.program_session_checkoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  program_session_id uuid not null,
  done_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint program_session_checkoffs_session_fk
    foreign key (program_session_id, user_id)
    references public.program_sessions (id, user_id) on delete cascade
);

create unique index if not exists program_session_checkoffs_live_key
  on public.program_session_checkoffs (user_id, program_session_id, done_date)
  where deleted_at is null;

create index if not exists program_session_checkoffs_user_date_idx
  on public.program_session_checkoffs (user_id, done_date)
  where deleted_at is null;

drop trigger if exists set_program_session_checkoffs_updated_at on public.program_session_checkoffs;
create trigger set_program_session_checkoffs_updated_at before update on public.program_session_checkoffs
  for each row execute function public.set_updated_at();

alter table public.program_session_checkoffs enable row level security;
drop policy if exists "program_session_checkoffs_select_own" on public.program_session_checkoffs;
create policy "program_session_checkoffs_select_own" on public.program_session_checkoffs for select to authenticated using (public.owns_row(user_id));
drop policy if exists "program_session_checkoffs_insert_own" on public.program_session_checkoffs;
create policy "program_session_checkoffs_insert_own" on public.program_session_checkoffs for insert to authenticated with check (public.owns_row(user_id));
drop policy if exists "program_session_checkoffs_update_own" on public.program_session_checkoffs;
create policy "program_session_checkoffs_update_own" on public.program_session_checkoffs for update to authenticated using (public.owns_row(user_id)) with check (public.owns_row(user_id));

-- The app reads and writes with the service role (as for fitness_tests).
revoke all on public.program_session_checkoffs from anon, authenticated;
