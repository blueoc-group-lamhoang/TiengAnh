-- Word to Sentence ("vocabulary") becomes a teacher-created exercise kind, so new
-- vocabulary exercises no longer need a code change. The functions below replace
-- the earlier versions with a vocabulary branch.
alter table portal_private.exercises drop constraint if exists exercises_kind_check;
alter table portal_private.exercises add constraint exercises_kind_check
  check (kind in ('reading', 'writing', 'listening', 'vocabulary'));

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

  if kind = 'vocabulary' then
    -- Word to Sentence: a headword, its definition and 1-5 sentence prompts.
    if jsonb_typeof(content->'word') is distinct from 'string'
       or char_length(btrim(content->>'word')) not between 1 and 120
       or jsonb_typeof(content->'definition') is distinct from 'string'
       or char_length(btrim(content->>'definition')) not between 1 and 500
       or jsonb_typeof(content->'prompts') is distinct from 'array' then return false; end if;
    return jsonb_array_length(content->'prompts') between 1 and 5
      and not exists (select 1 from jsonb_array_elements(content->'prompts') p(value)
        where jsonb_typeof(value) <> 'string' or char_length(btrim(value #>> '{}')) not between 1 and 1000);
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
  if p_kind is null or p_kind not in ('reading', 'writing', 'listening', 'vocabulary') or p_published is null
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
      when 'vocabulary' then jsonb_build_object('word', content->'word', 'definition', content->'definition',
        'prompts', content->'prompts')
      else jsonb_build_object('prompt', content->'prompt')
    end)
  from portal_private.exercises
  where slug = p_slug and published and deleted_at is null;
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
  where id = p_id and teacher_id = teacher and score is null and kind in ('writing', 'listening')
  returning * into saved;
  if not found then
    raise exception using errcode = 'P0002', message = 'Submission not found or auto-scored';
  end if;
  return jsonb_build_object('band', saved.band, 'feedback', saved.feedback, 'graded_at', saved.graded_at);
end;
$$;

notify pgrst, 'reload schema';
