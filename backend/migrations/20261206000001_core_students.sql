-- Run this in Supabase SQL Editor for a new or existing portal database.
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

create index if not exists submissions_date_id_idx on public.submissions (submitted_at desc, id desc);
create index if not exists submissions_unit_date_id_idx on public.submissions (unit_id, submitted_at desc, id desc);

create table if not exists public.teacher_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.teacher_accounts add column if not exists granted_by uuid references auth.users(id) on delete set null;
alter table public.teacher_accounts add column if not exists granted_at timestamptz not null default statement_timestamp();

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

create table if not exists portal_private.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200 and name ~ '[^[:space:]]'),
  archived boolean not null default false,
  revision integer not null default 1
);
create unique index if not exists classes_name_idx on portal_private.classes (lower(name));
revoke all on portal_private.classes from public, anon, authenticated;

-- Stable IDs keep renamed or archived starter classes from being recreated when reapplying the schema.
insert into portal_private.classes (id, name) values
  ('85fec801-a500-4f05-b396-24676b06c3a1', 'IELTS Foundation – Mon/Wed'),
  ('85fec801-a500-4f05-b396-24676b06c3a2', 'IELTS Intermediate – Tue/Thu'),
  ('85fec801-a500-4f05-b396-24676b06c3a3', 'IELTS Advanced – Weekend'),
  ('85fec801-a500-4f05-b396-24676b06c3a4', 'Business English Club')
on conflict do nothing;

create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 200),
  class_name text not null check (char_length(btrim(class_name)) between 1 and 200),
  created_at timestamptz default statement_timestamp()
);
alter table public.student_profiles add column if not exists class_id uuid references portal_private.classes(id);
create index if not exists student_profiles_class_idx on public.student_profiles (class_id, full_name, user_id);

-- Preserve existing enrollments, including class names entered on older versions.
insert into portal_private.classes (name)
select distinct on (lower(btrim(class_name))) btrim(class_name)
from public.student_profiles
where class_id is null and class_name ~ '[^[:space:]]'
order by lower(btrim(class_name)), btrim(class_name)
on conflict do nothing;

update public.student_profiles p set class_id = c.id, class_name = c.name
from portal_private.classes c
where p.class_id is null and lower(btrim(p.class_name)) = lower(c.name);

alter table public.student_profiles enable row level security;
revoke all on public.student_profiles from public, anon, authenticated;
grant select on public.student_profiles to authenticated;

drop policy if exists "students can read own profile" on public.student_profiles;
create policy "students can read own profile"
  on public.student_profiles for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "students can update own profile" on public.student_profiles;

create or replace function public.list_active_classes()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name, id), '[]'::jsonb)
  from portal_private.classes where not archived;
$$;
revoke all on function public.list_active_classes() from public, anon, authenticated;
grant execute on function public.list_active_classes() to anon, authenticated;

create or replace function public.save_my_student_class_profile(p_user_id uuid, p_full_name text, p_class_id uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  student uuid := auth.uid();
  clean_name text := btrim(coalesce(p_full_name, ''));
  classroom portal_private.classes%rowtype;
begin
  if student is null or student is distinct from p_user_id then
    raise exception using errcode = '42501', message = 'Sign in to save your profile';
  end if;
  if char_length(clean_name) not between 1 and 200 or clean_name !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Enter a valid name';
  end if;
  select * into classroom from portal_private.classes where id = p_class_id for share;
  if not found or (classroom.archived and not exists (
      select 1 from public.student_profiles where user_id = student and class_id = classroom.id)) then
    raise exception using errcode = 'P0002', message = 'This class is unavailable. Choose an active class';
  end if;
  insert into public.student_profiles (user_id, full_name, class_id, class_name)
  values (student, clean_name, classroom.id, classroom.name)
  on conflict (user_id) do update set full_name = excluded.full_name,
    class_id = excluded.class_id, class_name = excluded.class_name;
  return jsonb_build_object('full_name', clean_name, 'class_id', classroom.id, 'class_name', classroom.name);
end;
$$;
revoke all on function public.save_my_student_class_profile(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.save_my_student_class_profile(uuid, text, uuid) to authenticated;

-- Cached student clients still submit a class name. Resolve it to the same catalog.
create or replace function public.save_my_student_profile(p_user_id uuid, p_full_name text, p_class_name text)
returns jsonb
language sql security definer
set search_path = ''
as $$
  select public.save_my_student_class_profile(p_user_id, p_full_name, (
    select id from portal_private.classes where lower(name) = lower(btrim(p_class_name))
  ));
$$;
revoke all on function public.save_my_student_profile(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_my_student_profile(uuid, text, text) to authenticated;
