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
