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
