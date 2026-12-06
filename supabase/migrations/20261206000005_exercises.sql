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
