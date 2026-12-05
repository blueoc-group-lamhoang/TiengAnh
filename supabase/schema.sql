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
  where id = p_id and lesson_id = p_lesson_id and full_name = clean_name and email = clean_email
    and class_name = clean_class and answers = p_answers;
  if not found then
    raise exception using errcode = '23505', message = 'Reading submission ID already in use';
  end if;
  return jsonb_build_object('score', saved.score, 'total', saved.total, 'correct_answers', lesson.correct_answers);
end;
$$;

revoke all on function public.submit_reading_attempt(uuid, text, text, text, text, integer[]) from public, anon, authenticated;
grant execute on function public.submit_reading_attempt(uuid, text, text, text, text, integer[]) to anon, authenticated;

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

create index if not exists listening_submissions_submitted_at_idx on public.listening_submissions (submitted_at desc, id desc);
create index if not exists listening_submissions_exercise_slug_idx on public.listening_submissions (exercise_slug, submitted_at desc);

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
  where id = p_id and exercise_slug = p_exercise_slug and full_name = clean_name
    and email = clean_email and class_name = clean_class and answer = clean_answer;
  if not found then
    raise exception using errcode = '23505', message = 'Listening submission ID already in use';
  end if;

  return jsonb_build_object('score', saved.score, 'correct_answer', exercise.correct_answer);
end;
$$;

revoke all on function public.submit_listening_attempt(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_listening_attempt(uuid, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
