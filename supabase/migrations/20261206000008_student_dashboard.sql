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

-- Teacher grading columns; list_my_submissions below reads them.
alter table public.exercise_submissions
  add column if not exists band numeric(2,1) check (band between 0 and 9 and band * 2 = round(band * 2)),
  add column if not exists feedback text check (char_length(feedback) <= 2000),
  add column if not exists graded_at timestamptz;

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
