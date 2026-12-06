-- Student Results tab and notification list.
-- list_my_results: one row per exercise the student has done, with the latest attempt's result,
-- the attempt count and whether it can be done again. `source` and `slug` name the page to reopen.
-- list_my_notifications: the student's most recent graded submissions, newest grade first.

create or replace function public.list_my_results()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with student as (select auth.uid() as id),
  attempts as (
    select s.id, 'word' as source, s.unit_id || '-' || s.word_slug as slug, 'vocabulary' as kind, s.word as title,
      s.submitted_at, null::integer as score, null::integer as total, null::numeric as band, null::timestamptz as graded_at
    from public.submissions s join student on s.user_id = student.id
    union all
    select s.id, 'reading', s.lesson_id, 'reading', s.lesson_title, s.submitted_at, s.score, s.total, null, null
    from public.reading_submissions s join student on s.user_id = student.id
    union all
    select s.id, 'listening', s.exercise_slug, 'listening', s.word, s.submitted_at, s.score,
      case when s.score is not null then 1 end, null, null
    from public.listening_submissions s join student on s.user_id = student.id
    union all
    select s.id, 'exercise', s.exercise_slug, s.kind, s.exercise_title, s.submitted_at, s.score, s.total, s.band, s.graded_at
    from public.exercise_submissions s join student on s.user_id = student.id
  ),
  latest as (
    select distinct on (source, slug) *, count(*) over (partition by source, slug)::integer as attempts
    from attempts
    order by source, slug, submitted_at desc, id desc -- id only breaks exact ties, so the pick is stable
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'source', l.source, 'slug', l.slug, 'kind', l.kind, 'title', coalesce(e.title, l.title),
      'submitted_at', l.submitted_at, 'score', l.score, 'total', l.total, 'band', l.band, 'graded_at', l.graded_at,
      'attempts', l.attempts, 'max_attempts', e.max_attempts,
      -- Built-in exercises can always be redone; a teacher's one only while published, kept and under its limit.
      'can_redo', l.source <> 'exercise' or coalesce(e.published and e.deleted_at is null
        and (e.max_attempts is null or l.attempts < e.max_attempts), false)
    ) order by l.submitted_at desc), '[]'::jsonb)
  from latest l
  left join portal_private.exercises e on l.source = 'exercise' and e.slug = l.slug;
$$;

create or replace function public.list_my_notifications()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(n) order by n.graded_at desc), '[]'::jsonb)
  from (
    select s.id, s.exercise_slug as slug, s.kind, s.exercise_title as title, s.band, s.score, s.total,
      s.feedback is not null as has_feedback, s.graded_at
    from public.exercise_submissions s
    where s.user_id = (select auth.uid()) and s.graded_at is not null
    order by s.graded_at desc
    limit 20
  ) n;
$$;

revoke all on function public.list_my_results() from public, anon, authenticated;
revoke all on function public.list_my_notifications() from public, anon, authenticated;
grant execute on function public.list_my_results() to authenticated;
grant execute on function public.list_my_notifications() to authenticated;

notify pgrst, 'reload schema';
