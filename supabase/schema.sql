-- Run this once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Creates the submissions table + row level security policies used by docs/index.html.
-- You can also open this same database directly from pgAdmin4 afterwards
-- (Supabase -> Project settings -> Database -> Connection info).

create extension if not exists pgcrypto;

create table if not exists public.submissions (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (char_length(full_name) between 1 and 200),
  email         text not null check (char_length(email) between 1 and 200),
  class_name    text not null check (char_length(class_name) between 1 and 200),
  unit_id       text not null,
  unit_number   int  not null,
  unit_theme    text not null,
  word_slug     text not null,
  word          text not null,
  prompts       jsonb not null,
  answers       jsonb not null,
  submitted_at  timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index if not exists submissions_submitted_at_idx on public.submissions (submitted_at desc);
create index if not exists submissions_unit_id_idx on public.submissions (unit_id);

alter table public.submissions enable row level security;

-- Anyone (students, no login) can submit a log.
drop policy if exists "anyone can insert submissions" on public.submissions;
create policy "anyone can insert submissions"
  on public.submissions for insert
  to anon, authenticated
  with check (true);

-- Only a signed-in account (the teacher) can read, edit or delete them.
drop policy if exists "authenticated can read submissions" on public.submissions;
create policy "authenticated can read submissions"
  on public.submissions for select
  to authenticated
  using (true);

drop policy if exists "authenticated can modify submissions" on public.submissions;
create policy "authenticated can modify submissions"
  on public.submissions for update
  to authenticated
  using (true) with check (true);

drop policy if exists "authenticated can delete submissions" on public.submissions;
create policy "authenticated can delete submissions"
  on public.submissions for delete
  to authenticated
  using (true);
