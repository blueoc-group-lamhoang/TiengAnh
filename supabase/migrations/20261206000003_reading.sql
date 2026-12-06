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
