-- Anti-cheating limits a teacher can set per exercise: a maximum number of attempts and a
-- time limit. Both are enforced here, not in the browser.
alter table portal_private.exercises
  add column if not exists max_attempts smallint check (max_attempts between 1 and 10),
  add column if not exists time_limit_minutes smallint check (time_limit_minutes between 1 and 180);

create table if not exists portal_private.exercise_starts (
  student_id uuid not null references auth.users(id) on delete cascade,
  exercise_slug text not null references portal_private.exercises(slug) on delete cascade,
  started_at timestamptz not null default statement_timestamp(),
  primary key (student_id, exercise_slug)
);
revoke all on portal_private.exercise_starts from public, anon, authenticated;

-- The old six-argument save_exercise is replaced by one with two optional limits.
drop function if exists public.save_exercise(text, text, text, jsonb, boolean, integer);

create or replace function public.save_exercise(
  p_slug text, p_kind text, p_title text, p_content jsonb, p_published boolean, p_revision integer,
  p_max_attempts integer default null, p_time_limit_minutes integer default null
)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
  current_exercise portal_private.exercises%rowtype;
begin
  if p_kind is null or p_kind not in ('reading', 'writing', 'listening', 'vocabulary') or p_published is null
     or not portal_private.valid_exercise_content(p_kind, p_content)
     or p_max_attempts not between 1 and 10 or p_time_limit_minutes not between 1 and 180 then
    raise exception using errcode = '22023', message = 'Check the exercise content and answer key';
  end if;
  if p_revision is null then
    insert into portal_private.exercises (slug, created_by, kind, title, content, published, max_attempts, time_limit_minutes)
    values (p_slug, teacher, p_kind, btrim(p_title), p_content, p_published, p_max_attempts, p_time_limit_minutes)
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
      and current_exercise.max_attempts is not distinct from p_max_attempts
      and current_exercise.time_limit_minutes is not distinct from p_time_limit_minutes
      and current_exercise.revision in (coalesce(p_revision, 0), coalesce(p_revision, 0) + 1) then
    return current_exercise.revision;
  end if;
  if current_exercise.revision is distinct from p_revision or current_exercise.kind <> p_kind then
    raise exception using errcode = '40001', message = 'This exercise changed. Reopen it before saving';
  end if;
  update portal_private.exercises
  set title = btrim(p_title), content = p_content, published = p_published,
      max_attempts = p_max_attempts, time_limit_minutes = p_time_limit_minutes,
      revision = revision + 1, updated_at = statement_timestamp()
  where slug = p_slug
  returning revision into current_exercise.revision;
  return current_exercise.revision;
end;
$$;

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
    'published', published, 'revision', revision,
    'max_attempts', max_attempts, 'time_limit_minutes', time_limit_minutes) order by updated_at desc, slug)
    from portal_private.exercises where created_by = teacher and deleted_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.open_student_exercise(p_slug text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  student uuid := auth.uid();
  exercise jsonb;
  limits portal_private.exercises%rowtype;
  used integer;
  started timestamptz;
begin
  if student is null then
    raise exception using errcode = '42501', message = 'Sign in to open this exercise';
  end if;
  exercise := public.get_published_exercise(p_slug);
  if exercise is not null then
    insert into portal_private.student_exercises (student_id, exercise_slug)
    values (student, p_slug) on conflict do nothing;
    select * into limits from portal_private.exercises where slug = p_slug;
    select count(*)::integer into used from public.exercise_submissions
    where user_id = student and exercise_slug = p_slug;
    exercise := exercise || jsonb_build_object('max_attempts', limits.max_attempts,
      'time_limit_minutes', limits.time_limit_minutes, 'attempts_used', used);
    if limits.time_limit_minutes is not null then
      -- The clock starts on the first open and survives reloads. A new one starts only after a
      -- submission or once the old one has run out.
      insert into portal_private.exercise_starts as es (student_id, exercise_slug)
      values (student, p_slug)
      on conflict (student_id, exercise_slug) do update set started_at = statement_timestamp()
      where exists (select 1 from public.exercise_submissions s
          where s.user_id = es.student_id and s.exercise_slug = es.exercise_slug and s.submitted_at >= es.started_at)
        or statement_timestamp() > es.started_at + make_interval(mins => limits.time_limit_minutes) + interval '60 seconds'
      returning started_at into started;
      if started is null then
        select started_at into started from portal_private.exercise_starts
        where student_id = student and exercise_slug = p_slug;
      end if;
      exercise := exercise || jsonb_build_object('seconds_left', greatest(0, floor(extract(epoch from
        started + make_interval(mins => limits.time_limit_minutes) - statement_timestamp()))::integer));
    end if;
  end if;
  return exercise;
end;
$$;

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
  started timestamptz;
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
    if exercise.max_attempts is not null and (select count(*) from public.exercise_submissions
         where user_id = auth.uid() and exercise_slug = p_slug) >= exercise.max_attempts then
      raise exception using errcode = '54000', message = 'No attempts left for this exercise';
    end if;
    if exercise.time_limit_minutes is not null then
      select started_at into started from portal_private.exercise_starts
      where student_id = auth.uid() and exercise_slug = p_slug;
      if started is null or statement_timestamp() >
          started + make_interval(mins => exercise.time_limit_minutes) + interval '60 seconds' then
        raise exception using errcode = '54001', message = 'Time is up for this exercise';
      end if;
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
    elsif exercise.kind = 'vocabulary' then
      if jsonb_typeof(p_answers) <> 'array'
         or jsonb_array_length(p_answers) <> jsonb_array_length(exercise.content->'prompts')
         or exists (select 1 from jsonb_array_elements(p_answers) a(value)
           where jsonb_typeof(value) <> 'string' or char_length(btrim(value #>> '{}')) not between 10 and 2000) then
        raise exception using errcode = '22023', message = 'Invalid answers';
      end if;
      select jsonb_agg(jsonb_build_object('prompt', q.value, 'answer', btrim(a.value #>> '{}')) order by q.number)
      into responses
      from jsonb_array_elements(exercise.content->'prompts') with ordinality as q(value, number)
      join jsonb_array_elements(p_answers) with ordinality as a(value, number) using (number);
      result := jsonb_build_object('score', null::integer);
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

revoke all on function public.save_exercise(text, text, text, jsonb, boolean, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.list_my_exercises() from public, anon, authenticated;
revoke all on function public.open_student_exercise(text) from public, anon, authenticated;
revoke all on function public.submit_exercise_attempt(uuid, text, integer, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_exercise(text, text, text, jsonb, boolean, integer, integer, integer) to authenticated;
grant execute on function public.list_my_exercises() to authenticated;
grant execute on function public.open_student_exercise(text) to authenticated;
grant execute on function public.submit_exercise_attempt(uuid, text, integer, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
