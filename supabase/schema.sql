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

create or replace function portal_private.set_submission_identity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  profile public.student_profiles%rowtype;
begin
  new.user_id := auth.uid();
  if new.user_id is not null then
    new.email := coalesce(auth.jwt()->>'email', new.email);
    select * into profile from public.student_profiles where user_id = new.user_id;
    if found then
      new.full_name := profile.full_name;
      new.class_name := profile.class_name;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function portal_private.set_submission_identity() from public, anon, authenticated;

alter table public.submissions add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists submissions_student_history_idx on public.submissions (user_id, submitted_at desc, id desc)
  where user_id is not null;
drop trigger if exists set_submission_identity on public.submissions;
create trigger set_submission_identity before insert on public.submissions
  for each row execute function portal_private.set_submission_identity();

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
  word_slug, word, prompts, answers, submitted_at) on public.submissions to authenticated;
grant select on public.submissions to authenticated;

-- Only signed-in students can submit a log (guests were an open spam path).
drop policy if exists "anyone can insert submissions" on public.submissions;
drop policy if exists "signed-in students can insert submissions" on public.submissions;
create policy "signed-in students can insert submissions"
  on public.submissions for insert
  to authenticated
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

create table if not exists portal_private.reading_keys (
  lesson_id text primary key,
  title text not null,
  correct_answers integer[] not null check (cardinality(correct_answers) > 0)
);

revoke all on portal_private.reading_keys from public, anon, authenticated;

-- Seed the answer key through an admin session before publishing a lesson.
-- A new edition gets a new ID so prior attempts retain their answer key.

create table if not exists public.reading_submissions (
  id uuid primary key,
  lesson_id text not null references portal_private.reading_keys(lesson_id),
  lesson_title text not null,
  full_name text not null,
  email text not null,
  class_name text not null,
  answers integer[] not null,
  score integer not null,
  total integer not null check (total > 0 and score between 0 and total),
  submitted_at timestamptz not null default statement_timestamp()
);

create index if not exists reading_submissions_lesson_date_idx
  on public.reading_submissions (lesson_id, submitted_at desc, id desc);
alter table public.reading_submissions add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists reading_submissions_student_history_idx on public.reading_submissions (user_id, submitted_at desc, id desc)
  where user_id is not null;
drop trigger if exists set_submission_identity on public.reading_submissions;
create trigger set_submission_identity before insert on public.reading_submissions
  for each row execute function portal_private.set_submission_identity();

alter table public.reading_submissions enable row level security;
revoke all on public.reading_submissions from public, anon, authenticated;
grant select on public.reading_submissions to authenticated;

drop policy if exists "approved teachers can read reading submissions" on public.reading_submissions;
create policy "approved teachers can read reading submissions"
  on public.reading_submissions for select to authenticated
  using (exists (
    select 1 from public.teacher_accounts where user_id = (select auth.uid())
  ));

create or replace function public.submit_reading_attempt(
  p_id uuid, p_lesson_id text, p_full_name text, p_email text, p_class_name text, p_answers integer[]
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  lesson portal_private.reading_keys%rowtype;
  saved public.reading_submissions%rowtype;
  clean_name text := btrim(coalesce(p_full_name, ''));
  clean_email text := btrim(coalesce(p_email, ''));
  clean_class text := btrim(coalesce(p_class_name, ''));
  correct_count integer;
begin
  if p_id is null or char_length(clean_name) not between 1 and 200
     or char_length(clean_email) not between 3 and 200
     or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or char_length(clean_class) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Invalid student information';
  end if;

  select * into lesson from portal_private.reading_keys where lesson_id = p_lesson_id;
  if not found then
    raise exception using errcode = '22023', message = 'Reading lesson not found';
  end if;
  if p_answers is null or cardinality(p_answers) <> cardinality(lesson.correct_answers)
     or array_ndims(p_answers) <> 1 or array_lower(p_answers, 1) <> 1
     or exists (select 1 from unnest(p_answers) as a(choice) where choice not between 1 and 4) then
    raise exception using errcode = '22023', message = 'Invalid answers for this reading lesson';
  end if;

  select count(*)::integer into correct_count
  from unnest(p_answers) with ordinality as a(choice, question_number)
  where choice = lesson.correct_answers[question_number::integer];

  insert into public.reading_submissions (id, lesson_id, lesson_title, full_name, email, class_name, answers, score, total)
  values (p_id, lesson.lesson_id, lesson.title, clean_name, clean_email, clean_class, p_answers,
    correct_count, cardinality(lesson.correct_answers))
  on conflict (id) do nothing;

  -- Retrying the same payload can return its result. An ID alone cannot retrieve another student's result.
  select * into saved from public.reading_submissions
  where id = p_id and lesson_id = p_lesson_id and answers = p_answers
    and user_id is not distinct from auth.uid()
    and (user_id is not null or (full_name = clean_name and email = clean_email and class_name = clean_class));
  if not found then
    raise exception using errcode = '23505', message = 'Reading submission ID already in use';
  end if;
  return jsonb_build_object('score', saved.score, 'total', saved.total, 'correct_answers', lesson.correct_answers);
end;
$$;

revoke all on function public.submit_reading_attempt(uuid, text, text, text, text, integer[]) from public, anon, authenticated;
grant execute on function public.submit_reading_attempt(uuid, text, text, text, text, integer[]) to authenticated;

create table if not exists public.listening_submissions (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 1 and 200),
  email text not null check (char_length(email) between 1 and 200),
  class_name text not null check (char_length(class_name) between 1 and 200),
  exercise_type text not null,
  exercise_slug text not null,
  word text not null,
  answer text not null check (char_length(btrim(answer)) between 1 and 500),
  submitted_at timestamptz not null default statement_timestamp(),
  created_at timestamptz not null default statement_timestamp()
);

alter table public.listening_submissions add column if not exists score smallint check (score between 0 and 1);
alter table public.listening_submissions add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists listening_submissions_submitted_at_idx on public.listening_submissions (submitted_at desc, id desc);
create index if not exists listening_submissions_exercise_slug_idx on public.listening_submissions (exercise_slug, submitted_at desc);
create index if not exists listening_submissions_student_history_idx on public.listening_submissions (user_id, submitted_at desc, id desc)
  where user_id is not null;
drop trigger if exists set_submission_identity on public.listening_submissions;
create trigger set_submission_identity before insert on public.listening_submissions
  for each row execute function portal_private.set_submission_identity();

alter table public.listening_submissions enable row level security;
revoke all on public.listening_submissions from public, anon, authenticated;
revoke insert (id, full_name, email, class_name, exercise_type, exercise_slug, word, answer, submitted_at)
  on public.listening_submissions from anon, authenticated;
grant select on public.listening_submissions to authenticated;

drop policy if exists "anyone can insert listening" on public.listening_submissions;

drop policy if exists "approved teachers can read listening" on public.listening_submissions;
create policy "approved teachers can read listening"
  on public.listening_submissions for select to authenticated
  using (exists (
    select 1 from public.teacher_accounts where user_id = (select auth.uid())
  ));

create table if not exists portal_private.listening_keys (
  exercise_slug text primary key,
  title text not null,
  exercise_type text not null,
  options text[] not null default '{}',
  correct_answer text,
  check (
    (exercise_type = 'multiple-choice' and cardinality(options) >= 2 and correct_answer is not null and correct_answer = any(options))
    or (exercise_type = 'dictation' and correct_answer is not null)
    or (exercise_type = 'writing' and correct_answer is null)
  )
);

revoke all on portal_private.listening_keys from public, anon, authenticated;

create or replace function public.submit_listening_attempt(
  p_id uuid, p_exercise_slug text, p_full_name text, p_email text, p_class_name text, p_answer text
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  exercise portal_private.listening_keys%rowtype;
  saved public.listening_submissions%rowtype;
  clean_name text := btrim(coalesce(p_full_name, ''));
  clean_email text := btrim(coalesce(p_email, ''));
  clean_class text := btrim(coalesce(p_class_name, ''));
  clean_answer text := btrim(coalesce(p_answer, ''));
  awarded_score smallint;
begin
  if p_id is null or char_length(clean_name) not between 1 and 200
     or char_length(clean_email) not between 3 and 200
     or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or char_length(clean_class) not between 1 and 200
     or char_length(clean_answer) not between 1 and 500
     or clean_answer !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Invalid listening submission';
  end if;

  select * into exercise from portal_private.listening_keys where exercise_slug = p_exercise_slug;
  if not found then
    raise exception using errcode = '22023', message = 'Listening exercise not found';
  end if;

  if exercise.exercise_type = 'multiple-choice' then
    if not (clean_answer = any(exercise.options)) then
      raise exception using errcode = '22023', message = 'Invalid answer choice';
    end if;
    awarded_score := (clean_answer = exercise.correct_answer)::integer;
  elsif exercise.exercise_type = 'dictation' then
    awarded_score := (btrim(regexp_replace(lower(clean_answer), '[^[:alnum:]]+', ' ', 'g')) =
      btrim(regexp_replace(lower(exercise.correct_answer), '[^[:alnum:]]+', ' ', 'g')))::integer;
  end if;

  -- The legacy display column holds the title. The answer key stays in the private schema.
  insert into public.listening_submissions (id, full_name, email, class_name, exercise_type, exercise_slug, word, answer, score)
  values (p_id, clean_name, clean_email, clean_class, exercise.exercise_type, exercise.exercise_slug,
    exercise.title, clean_answer, awarded_score)
  on conflict (id) do nothing;

  select * into saved from public.listening_submissions
  where id = p_id and exercise_slug = p_exercise_slug and answer = clean_answer
    and user_id is not distinct from auth.uid()
    and (user_id is not null or (full_name = clean_name and email = clean_email and class_name = clean_class));
  if not found then
    raise exception using errcode = '23505', message = 'Listening submission ID already in use';
  end if;

  return jsonb_build_object('score', saved.score, 'correct_answer', exercise.correct_answer);
end;
$$;

revoke all on function public.submit_listening_attempt(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_listening_attempt(uuid, text, text, text, text, text) to authenticated;

-- Teacher-created exercises keep their content and answer keys in the private schema.
create or replace function portal_private.valid_exercise_content(kind text, content jsonb)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  question jsonb;
begin
  if jsonb_typeof(content) is distinct from 'object' or pg_column_size(content) > 180000 then
    return false;
  end if;

  if kind = 'reading' then
    if jsonb_typeof(content->'paragraphs') is distinct from 'array'
       or jsonb_typeof(content->'questions') is distinct from 'array' then return false; end if;
    if jsonb_array_length(content->'paragraphs') not between 1 and 20
       or jsonb_array_length(content->'questions') not between 1 and 40
       or exists (select 1 from jsonb_array_elements(content->'paragraphs') p(value)
         where jsonb_typeof(value) <> 'string' or char_length(btrim(value #>> '{}')) not between 1 and 5000)
       then return false; end if;
    for question in select value from jsonb_array_elements(content->'questions') loop
      if jsonb_typeof(question->'prompt') is distinct from 'string'
         or char_length(btrim(question->>'prompt')) not between 1 and 500
         or jsonb_typeof(question->'correct') is distinct from 'number'
         or question->>'correct' !~ '^[1-4]$'
         or jsonb_typeof(question->'options') is distinct from 'array' then return false; end if;
      if jsonb_array_length(question->'options') <> 4
         or exists (select 1 from jsonb_array_elements(question->'options') o(value)
           where jsonb_typeof(value) <> 'string' or char_length(btrim(value #>> '{}')) not between 1 and 500)
         or (select count(distinct btrim(value)) from jsonb_array_elements_text(question->'options') o(value)) <> 4
         then return false; end if;
    end loop;
    return true;
  end if;

  if jsonb_typeof(content->'prompt') is distinct from 'string'
     or char_length(btrim(content->>'prompt')) not between 1 and (case when kind = 'writing' then 5000 else 500 end)
     then return false; end if;
  if kind = 'writing' then return true; end if;
  if kind <> 'listening' or jsonb_typeof(content->'audioUrl') is distinct from 'string'
     or char_length(content->>'audioUrl') not between 5 and 1000
     or content->>'audioUrl' !~ '^(https://[^[:space:]]+|[.]/audio/[a-zA-Z0-9/_-]+[.](mp3|wav))$'
     then return false; end if;
  if content->>'mode' = 'writing' then return true; end if;
  if jsonb_typeof(content->'correct') is distinct from 'string'
     or char_length(btrim(content->>'correct')) not between 1 and 500 then return false; end if;
  if content->>'mode' = 'dictation' then return content->>'correct' ~ '[[:alnum:]]'; end if;
  if content->>'mode' is distinct from 'multiple-choice'
     or jsonb_typeof(content->'options') is distinct from 'array' then return false; end if;
  return jsonb_array_length(content->'options') between 2 and 6
    and not exists (select 1 from jsonb_array_elements(content->'options') o(value)
      where jsonb_typeof(value) <> 'string' or char_length(value #>> '{}') not between 1 and 500
        or value #>> '{}' <> btrim(value #>> '{}'))
    and (select count(distinct value) from jsonb_array_elements_text(content->'options') o(value)) =
      jsonb_array_length(content->'options')
    and (content->'options') ? (content->>'correct');
end;
$$;

create table if not exists portal_private.exercises (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 100),
  created_by uuid not null references auth.users(id) on delete restrict,
  kind text not null check (kind in ('reading', 'writing', 'listening')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  content jsonb not null,
  published boolean not null default false,
  revision integer not null default 1,
  deleted_at timestamptz,
  updated_at timestamptz not null default statement_timestamp(),
  check (portal_private.valid_exercise_content(kind, content))
);

create index if not exists exercises_owner_idx on portal_private.exercises (created_by, updated_at desc)
  where deleted_at is null;
revoke all on portal_private.exercises from public, anon, authenticated;
revoke all on function portal_private.valid_exercise_content(text, jsonb) from public, anon, authenticated;

-- Preserve valid rows if the earlier listening-only schema was already applied.
do $$
begin
  if to_regclass('public.listening_exercises') is not null then
    drop policy if exists "anyone can read published exercises" on public.listening_exercises;
    drop policy if exists "teachers can manage own exercises" on public.listening_exercises;
    revoke all on public.listening_exercises from public, anon, authenticated;
    insert into portal_private.exercises (slug, created_by, kind, title, content, published, updated_at)
    select old.slug, old.created_by, 'listening', old.title, exercise.content,
      coalesce(old.published, false), coalesce(old.updated_at, statement_timestamp())
    from public.listening_exercises old
    cross join lateral (select jsonb_build_object('mode', old.exercise_type, 'audioUrl', old.audio_url,
      'prompt', old.prompt, 'options', to_jsonb(old.options), 'correct', old.correct_answer) as content) exercise
    where old.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(old.slug) <= 100
      and portal_private.valid_exercise_content('listening', exercise.content)
      and exists (select 1 from public.teacher_accounts t where t.user_id = old.created_by)
    on conflict (slug) do nothing;
  end if;
end;
$$;

create or replace function portal_private.require_teacher()
returns uuid
language plpgsql stable
set search_path = ''
as $$
declare
  teacher uuid := auth.uid();
begin
  if teacher is null or not exists (select 1 from public.teacher_accounts where user_id = teacher) then
    raise exception using errcode = '42501', message = 'Approved teacher access is required';
  end if;
  return teacher;
end;
$$;
revoke all on function portal_private.require_teacher() from public, anon, authenticated;

create or replace function public.list_teachers()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email) order by u.email)
    from public.teacher_accounts t join auth.users u on u.id = t.user_id where u.deleted_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.grant_teacher(p_email text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  grantor uuid := portal_private.require_teacher();
  clean_email text := lower(btrim(coalesce(p_email, '')));
  candidates uuid[];
begin
  if char_length(clean_email) not between 3 and 254
     or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception using errcode = '22023', message = 'Enter a valid email address';
  end if;
  select array(select id from auth.users where lower(email) = clean_email and email_confirmed_at is not null
    and deleted_at is null and not coalesce(is_sso_user, false) limit 2) into candidates;
  if cardinality(candidates) <> 1 then
    raise exception using errcode = 'P0002', message = 'A unique account with a confirmed email was not found';
  end if;
  insert into public.teacher_accounts (user_id, granted_by)
  values (candidates[1], grantor) on conflict (user_id) do nothing;
  return found;
end;
$$;

create or replace function public.list_teacher_classes()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(to_jsonb(classroom) order by archived, name, id) from (
    select c.id, c.name, c.archived, c.revision, count(u.id) as student_count
    from portal_private.classes c left join public.student_profiles p on p.class_id = c.id
    left join auth.users u on u.id = p.user_id and u.deleted_at is null
    group by c.id
  ) classroom), '[]'::jsonb);
end;
$$;

create or replace function public.save_class(p_id uuid, p_name text, p_archived boolean, p_revision integer)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  classroom portal_private.classes%rowtype;
begin
  perform portal_private.require_teacher();
  if p_id is null or p_archived is null or char_length(clean_name) not between 1 and 200
     or clean_name !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Enter a valid class name';
  end if;
  if p_revision is null then
    insert into portal_private.classes (id, name, archived) values (p_id, clean_name, p_archived)
    on conflict (id) do nothing;
    if found then return 1; end if;
  end if;

  select * into classroom from portal_private.classes where id = p_id for update;
  if found and classroom.name = clean_name and classroom.archived = p_archived
     and classroom.revision in (coalesce(p_revision, 0), coalesce(p_revision, 0) + 1) then
    return classroom.revision;
  end if;
  if not found or classroom.revision is distinct from p_revision then
    raise exception using errcode = '40001', message = 'This class changed. Refresh the list and try again';
  end if;

  update portal_private.classes set name = clean_name, archived = p_archived, revision = revision + 1
  where id = p_id returning revision into classroom.revision;
  if classroom.name <> clean_name then
    update public.student_profiles set class_name = clean_name where class_id = p_id;
  end if;
  return classroom.revision;
end;
$$;

create or replace function public.list_class_students(p_class_id uuid, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('full_name', full_name, 'email', email)
    order by full_name, user_id)
    from (select p.user_id, p.full_name, u.email from public.student_profiles p
      join auth.users u on u.id = p.user_id
      where p.class_id = p_class_id and u.deleted_at is null
      order by p.full_name, p.user_id limit 51 offset greatest(0, coalesce(p_offset, 0))) roster), '[]'::jsonb);
end;
$$;

revoke all on function public.list_teachers() from public, anon, authenticated;
revoke all on function public.grant_teacher(text) from public, anon, authenticated;
revoke all on function public.list_teacher_classes() from public, anon, authenticated;
revoke all on function public.save_class(uuid, text, boolean, integer) from public, anon, authenticated;
revoke all on function public.list_class_students(uuid, integer) from public, anon, authenticated;
grant execute on function public.list_teachers() to authenticated;
grant execute on function public.grant_teacher(text) to authenticated;
grant execute on function public.list_teacher_classes() to authenticated;
grant execute on function public.save_class(uuid, text, boolean, integer) to authenticated;
grant execute on function public.list_class_students(uuid, integer) to authenticated;

create or replace function public.list_my_exercises()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
    'slug', slug, 'title', title, 'kind', kind, 'content', content,
    'published', published, 'revision', revision) order by updated_at desc, slug)
    from portal_private.exercises where created_by = teacher and deleted_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.save_exercise(
  p_slug text, p_kind text, p_title text, p_content jsonb, p_published boolean, p_revision integer
)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
  current_exercise portal_private.exercises%rowtype;
begin
  if p_kind is null or p_kind not in ('reading', 'writing', 'listening') or p_published is null
     or not portal_private.valid_exercise_content(p_kind, p_content) then
    raise exception using errcode = '22023', message = 'Check the exercise content and answer key';
  end if;
  if p_revision is null then
    insert into portal_private.exercises (slug, created_by, kind, title, content, published)
    values (p_slug, teacher, p_kind, btrim(p_title), p_content, p_published)
    on conflict (slug) do nothing;
    if found then return 1; end if;
  end if;

  select * into current_exercise from portal_private.exercises
  where slug = p_slug and created_by = teacher and deleted_at is null for update;
  if not found then
    raise exception using errcode = '23505', message = 'Exercise link is unavailable';
  end if;
  if current_exercise.kind = p_kind and current_exercise.title = btrim(p_title)
      and current_exercise.content = p_content and current_exercise.published = p_published
      and current_exercise.revision in (coalesce(p_revision, 0), coalesce(p_revision, 0) + 1) then
    return current_exercise.revision;
  end if;
  if current_exercise.revision is distinct from p_revision or current_exercise.kind <> p_kind then
    raise exception using errcode = '40001', message = 'This exercise changed. Reopen it before saving';
  end if;
  update portal_private.exercises
  set title = btrim(p_title), content = p_content, published = p_published,
      revision = revision + 1, updated_at = statement_timestamp()
  where slug = p_slug
  returning revision into current_exercise.revision;
  return current_exercise.revision;
end;
$$;

create or replace function public.delete_exercise(p_slug text, p_revision integer)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
begin
  update portal_private.exercises
  set deleted_at = statement_timestamp(), published = false, revision = revision + 1
  where slug = p_slug and created_by = teacher and deleted_at is null and revision = p_revision;
  if not found and not exists (select 1 from portal_private.exercises
    where slug = p_slug and created_by = teacher and deleted_at is not null and revision = p_revision + 1) then
    raise exception using errcode = '40001', message = 'This exercise changed. Refresh the list';
  end if;
end;
$$;

create or replace function public.get_published_exercise(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('slug', slug, 'kind', kind, 'title', title, 'revision', revision,
    'content', case kind
      when 'reading' then jsonb_build_object('paragraphs', content->'paragraphs', 'questions', (
        select jsonb_agg(jsonb_build_object('prompt', q.value->'prompt', 'options', q.value->'options') order by q.number)
        from jsonb_array_elements(content->'questions') with ordinality as q(value, number)))
      when 'listening' then jsonb_build_object('mode', content->'mode', 'prompt', content->'prompt',
        'audioUrl', content->'audioUrl', 'options', content->'options')
      else jsonb_build_object('prompt', content->'prompt')
    end)
  from portal_private.exercises
  where slug = p_slug and published and deleted_at is null;
$$;

create table if not exists public.exercise_submissions (
  id uuid primary key,
  exercise_slug text not null references portal_private.exercises(slug),
  revision integer not null,
  teacher_id uuid not null references auth.users(id) on delete restrict,
  kind text not null,
  exercise_title text not null,
  full_name text not null,
  email text not null,
  class_name text not null,
  submitted_at timestamptz not null default statement_timestamp(),
  score integer,
  total integer,
  responses jsonb not null,
  submitted_answers jsonb not null,
  result jsonb not null
);
create index if not exists exercise_submissions_teacher_date_idx
  on public.exercise_submissions (teacher_id, kind, submitted_at desc, id desc);
alter table public.exercise_submissions add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists exercise_submissions_student_history_idx on public.exercise_submissions (user_id, submitted_at desc, id desc)
  where user_id is not null;
drop trigger if exists set_submission_identity on public.exercise_submissions;
create trigger set_submission_identity before insert on public.exercise_submissions
  for each row execute function portal_private.set_submission_identity();

alter table public.exercise_submissions enable row level security;
revoke all on public.exercise_submissions from public, anon, authenticated;
grant select on public.exercise_submissions to authenticated;
drop policy if exists "approved teachers can read their exercise submissions" on public.exercise_submissions;
create policy "approved teachers can read their exercise submissions"
  on public.exercise_submissions for select to authenticated using (
    teacher_id = (select auth.uid()) and exists (select 1 from public.teacher_accounts where user_id = (select auth.uid()))
  );

create or replace function public.submit_exercise_attempt(
  p_id uuid, p_slug text, p_revision integer, p_full_name text, p_email text, p_class_name text, p_answers jsonb
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  exercise portal_private.exercises%rowtype;
  saved public.exercise_submissions%rowtype;
  clean_name text := btrim(coalesce(p_full_name, ''));
  clean_email text := btrim(coalesce(p_email, ''));
  clean_class text := btrim(coalesce(p_class_name, ''));
  answer text;
  correct text;
  score_value integer;
  total_value integer;
  answer_key jsonb;
  responses jsonb;
  result jsonb;
begin
  if p_id is null or p_revision is null or p_answers is null
     or char_length(clean_name) not between 1 and 200
     or char_length(clean_email) not between 3 and 200
     or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or char_length(clean_class) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'Invalid student information';
  end if;

  -- Confirm successful retries even after the teacher edits or archives the exercise.
  select * into saved from public.exercise_submissions where id = p_id;
  if not found then
    select * into exercise from portal_private.exercises
    where slug = p_slug and revision = p_revision and published and deleted_at is null for share;
    if not found then
      raise exception using errcode = 'P0002', message = 'This exercise was changed or unpublished';
    end if;
    if exercise.kind = 'reading' then
      total_value := jsonb_array_length(exercise.content->'questions');
      if jsonb_typeof(p_answers) <> 'array' then
        raise exception using errcode = '22023', message = 'Invalid Reading answers';
      end if;
      if jsonb_array_length(p_answers) <> total_value or exists (
        select 1 from jsonb_array_elements(p_answers) a(value)
        where value <> 'null'::jsonb and (jsonb_typeof(value) <> 'number' or value::text !~ '^[1-4]$')
      ) then
        raise exception using errcode = '22023', message = 'Invalid Reading answers';
      end if;
      select count(*) filter (where (p_answers->(q.number::integer - 1)) = (q.value->'correct'))::integer,
        jsonb_agg(q.value->'correct' order by q.number),
        jsonb_agg(jsonb_build_object('prompt', q.value->'prompt', 'answer',
          q.value->'options'->(case when p_answers->(q.number::integer - 1) <> 'null'::jsonb
            then (p_answers->>(q.number::integer - 1))::integer - 1 end)) order by q.number)
      into score_value, answer_key, responses
      from jsonb_array_elements(exercise.content->'questions') with ordinality as q(value, number);
      result := jsonb_build_object('score', score_value, 'total', total_value, 'correct_answers', answer_key);
    else
      answer := btrim(p_answers #>> '{}');
      if jsonb_typeof(p_answers) <> 'string' or answer !~ '[^[:space:]]'
         or char_length(answer) not between 1 and (case when exercise.kind = 'writing' then 5000 else 500 end) then
        raise exception using errcode = '22023', message = 'Invalid answer';
      end if;
      if exercise.kind = 'listening' and exercise.content->>'mode' <> 'writing' then
        correct := exercise.content->>'correct';
        total_value := 1;
        if exercise.content->>'mode' = 'multiple-choice' then
          if not ((exercise.content->'options') ? answer) then
            raise exception using errcode = '22023', message = 'Invalid answer choice';
          end if;
          score_value := (answer = correct)::integer;
        else
          score_value := (btrim(regexp_replace(lower(answer), '[^[:alnum:]]+', ' ', 'g')) =
            btrim(regexp_replace(lower(correct), '[^[:alnum:]]+', ' ', 'g')))::integer;
        end if;
      end if;
      responses := jsonb_build_array(jsonb_build_object('prompt', exercise.content->'prompt', 'answer', answer));
      result := jsonb_build_object('score', score_value, 'correct_answer', correct);
    end if;
    insert into public.exercise_submissions (id, exercise_slug, revision, teacher_id, kind, exercise_title,
      full_name, email, class_name, score, total, responses, submitted_answers, result)
    values (p_id, p_slug, p_revision, exercise.created_by, exercise.kind, exercise.title,
      clean_name, clean_email, clean_class, score_value, total_value, responses, p_answers, result)
    on conflict (id) do nothing;
    select * into saved from public.exercise_submissions where id = p_id;
  end if;
  if saved.id is null or saved.exercise_slug is distinct from p_slug or saved.revision is distinct from p_revision
     or saved.user_id is distinct from auth.uid() or saved.submitted_answers is distinct from p_answers
     or (saved.user_id is null and (saved.full_name is distinct from clean_name or saved.email is distinct from clean_email
       or saved.class_name is distinct from clean_class)) then
    raise exception using errcode = '23505', message = 'Submission ID already in use';
  end if;
  return saved.result;
end;
$$;

revoke all on function public.list_my_exercises() from public, anon, authenticated;
revoke all on function public.save_exercise(text, text, text, jsonb, boolean, integer) from public, anon, authenticated;
revoke all on function public.delete_exercise(text, integer) from public, anon, authenticated;
revoke all on function public.get_published_exercise(text) from public, anon, authenticated;
revoke all on function public.submit_exercise_attempt(uuid, text, integer, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.list_my_exercises() to authenticated;
grant execute on function public.save_exercise(text, text, text, jsonb, boolean, integer) to authenticated;
grant execute on function public.delete_exercise(text, integer) to authenticated;
grant execute on function public.get_published_exercise(text) to anon, authenticated;
grant execute on function public.submit_exercise_attempt(uuid, text, integer, text, text, text, jsonb) to authenticated;

-- Public audio files can be streamed from a shared exercise link. Uploads are owner-scoped.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-audio', 'exercise-audio', true, 6291456, array['audio/mpeg'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "approved teachers upload their exercise audio" on storage.objects;
create policy "approved teachers upload their exercise audio"
  on storage.objects for insert to authenticated with check (
    bucket_id = 'exercise-audio'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]mp3$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.teacher_accounts where user_id = (select auth.uid()))
  );

-- Save shared exercises to a student's dashboard after they open a valid link.
create table if not exists portal_private.student_exercises (
  student_id uuid not null references auth.users(id) on delete cascade,
  exercise_slug text not null references portal_private.exercises(slug) on delete cascade,
  opened_at timestamptz not null default statement_timestamp(),
  primary key (student_id, exercise_slug)
);
revoke all on portal_private.student_exercises from public, anon, authenticated;

create or replace function public.open_student_exercise(p_slug text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  student uuid := auth.uid();
  exercise jsonb;
begin
  if student is null then
    raise exception using errcode = '42501', message = 'Sign in to open this exercise';
  end if;
  exercise := public.get_published_exercise(p_slug);
  if exercise is not null then
    insert into portal_private.student_exercises (student_id, exercise_slug)
    values (student, p_slug) on conflict do nothing;
  end if;
  return exercise;
end;
$$;

create or replace function public.list_student_exercises()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', e.slug, 'kind', e.kind, 'title', e.title)
    order by s.opened_at desc, e.slug), '[]'::jsonb)
  from portal_private.student_exercises s join portal_private.exercises e on e.slug = s.exercise_slug
  where s.student_id = (select auth.uid()) and e.published and e.deleted_at is null;
$$;

create or replace function public.list_my_submissions(p_class text default null, p_offset integer default 0)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with student as (select auth.uid() as id),
  logs as (
    select s.id, 'vocabulary' as kind, s.word as title, s.class_name, s.submitted_at,
      null::integer as score, null::integer as total, jsonb_build_object('prompts', s.prompts, 'answers', s.answers) as detail,
      null::numeric as band, null::text as feedback
    from public.submissions s join student on s.user_id = student.id
    union all
    select s.id, 'reading', s.lesson_title, s.class_name, s.submitted_at, s.score, s.total, to_jsonb(s.answers), null, null
    from public.reading_submissions s join student on s.user_id = student.id
    union all
    select s.id, 'listening', s.word, s.class_name, s.submitted_at, s.score,
      case when s.score is not null then 1 end, jsonb_build_array(jsonb_build_object('answer', s.answer)), null, null
    from public.listening_submissions s join student on s.user_id = student.id
    union all
    select s.id, s.kind, s.exercise_title, s.class_name, s.submitted_at, s.score, s.total, s.responses, s.band, s.feedback
    from public.exercise_submissions s join student on s.user_id = student.id
  ),
  page as (
    select * from logs where p_class is null or class_name = p_class
    order by submitted_at desc, id desc, kind
    limit 21 offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'classes', coalesce((select jsonb_agg(distinct class_name order by class_name) from logs), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by submitted_at desc, id desc, kind) from page), '[]'::jsonb)
  );
$$;

revoke all on function public.open_student_exercise(text) from public, anon, authenticated;
revoke all on function public.list_student_exercises() from public, anon, authenticated;
revoke all on function public.list_my_submissions(text, integer) from public, anon, authenticated;
grant execute on function public.open_student_exercise(text) to authenticated;
grant execute on function public.list_student_exercises() to authenticated;
grant execute on function public.list_my_submissions(text, integer) to authenticated;

-- Teacher grading for submissions with no auto score (Writing, Listening writing mode).
alter table public.exercise_submissions
  add column if not exists band numeric(2,1) check (band between 0 and 9 and band * 2 = round(band * 2)),
  add column if not exists feedback text check (char_length(feedback) <= 2000),
  add column if not exists graded_at timestamptz;

create or replace function public.grade_exercise_submission(p_id uuid, p_band numeric, p_feedback text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
  clean_feedback text := nullif(btrim(coalesce(p_feedback, '')), '');
  saved public.exercise_submissions%rowtype;
begin
  -- Band is IELTS 0-9 in half steps; the column check enforces it too.
  if p_band is null or p_band not between 0 and 9 or p_band * 2 <> round(p_band * 2)
     or char_length(clean_feedback) > 2000 then
    raise exception using errcode = '22023', message = 'Invalid band or feedback';
  end if;
  update public.exercise_submissions
  set band = p_band, feedback = clean_feedback, graded_at = statement_timestamp()
  where id = p_id and teacher_id = teacher and score is null
  returning * into saved;
  if not found then
    raise exception using errcode = 'P0002', message = 'Submission not found or auto-scored';
  end if;
  return jsonb_build_object('band', saved.band, 'feedback', saved.feedback, 'graded_at', saved.graded_at);
end;
$$;
revoke all on function public.grade_exercise_submission(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.grade_exercise_submission(uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
commit;
