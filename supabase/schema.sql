-- Run this in Supabase SQL Editor for a new or existing portal database.
-- Creates the submissions table + row level security policies used by docs/index.html.
-- You can also open this same database directly from pgAdmin4 afterwards
-- (Supabase -> Project settings -> Database -> Connection info).

begin;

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

create index if not exists submissions_date_id_idx on public.submissions (submitted_at desc, id desc);
create index if not exists submissions_unit_date_id_idx on public.submissions (unit_id, submitted_at desc, id desc);

create table if not exists public.teacher_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.teacher_accounts enable row level security;
revoke all on public.teacher_accounts from public, anon, authenticated;
grant select on public.teacher_accounts to authenticated;

drop policy if exists "teachers can check own access" on public.teacher_accounts;
create policy "teachers can check own access"
  on public.teacher_accounts for select to authenticated
  using (user_id = (select auth.uid()));

create schema if not exists portal_private;
revoke all on schema portal_private from public, anon, authenticated;
grant usage on schema portal_private to anon, authenticated;

create or replace function portal_private.valid_submission_lines(lines jsonb, min_length int, max_length int)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select case
    when jsonb_typeof(lines) <> 'array' then false
    else jsonb_array_length(lines) between 1 and 5
      and not exists (
        select 1 from jsonb_array_elements(lines) as items(value)
        where jsonb_typeof(value) <> 'string'
          or char_length(btrim(value #>> '{}')) not between min_length and max_length
      )
  end;
$$;
revoke execute on function portal_private.valid_submission_lines(jsonb, int, int) from public;
grant execute on function portal_private.valid_submission_lines(jsonb, int, int) to anon, authenticated;

create or replace function portal_private.set_submission_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.submitted_at := statement_timestamp();
  new.created_at := new.submitted_at;
  return new;
end;
$$;

drop trigger if exists set_submission_time on public.submissions;
create trigger set_submission_time before insert on public.submissions
  for each row execute function portal_private.set_submission_time();

alter table public.submissions enable row level security;
revoke all on public.submissions from public, anon, authenticated;
-- Keep submitted_at writable for previously cached clients. The trigger assigns the actual time.
grant insert (id, full_name, email, class_name, unit_id, unit_number, unit_theme,
  word_slug, word, prompts, answers, submitted_at) on public.submissions to anon, authenticated;
grant select on public.submissions to authenticated;

-- Anyone (students, no login) can submit a log.
drop policy if exists "anyone can insert submissions" on public.submissions;
create policy "anyone can insert submissions"
  on public.submissions for insert
  to anon, authenticated
  with check (
    char_length(btrim(full_name)) between 1 and 200
    and char_length(email) between 3 and 200
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    and char_length(btrim(class_name)) between 1 and 200
    and unit_id ~ '^u[1-9][0-9]{0,2}$'
    and unit_id = 'u' || unit_number::text
    and char_length(btrim(unit_theme)) between 1 and 120
    and word_slug ~ '^[a-z0-9-]{1,100}$'
    and char_length(btrim(word)) between 1 and 120
    and case when portal_private.valid_submission_lines(prompts, 1, 1000)
                  and portal_private.valid_submission_lines(answers, 10, 2000)
             then jsonb_array_length(prompts) = jsonb_array_length(answers)
             else false
        end
  );

-- The dashboard can only read, and only for explicitly approved teacher accounts.
drop policy if exists "authenticated can read submissions" on public.submissions;
drop policy if exists "authenticated can modify submissions" on public.submissions;
drop policy if exists "authenticated can delete submissions" on public.submissions;
drop policy if exists "approved teachers can read submissions" on public.submissions;
create policy "approved teachers can read submissions"
  on public.submissions for select to authenticated
  using (exists (
    select 1 from public.teacher_accounts where user_id = (select auth.uid())
  ));

notify pgrst, 'reload schema';
commit;
