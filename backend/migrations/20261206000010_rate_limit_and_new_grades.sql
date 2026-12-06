-- 1. Per-account submission rate limit. Guests can no longer write, so a spammer needs an
--    account; this caps what one account can send.
create or replace function portal_private.limit_submission_rate()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  recent integer;
begin
  -- Uses auth.uid() directly so it does not depend on trigger order.
  execute format('select count(*) from %s where user_id = $1 and submitted_at > statement_timestamp() - interval ''1 minute''',
    tg_relid::regclass) into recent using auth.uid();
  if auth.uid() is not null and recent >= 10 then
    raise exception using errcode = '53400', message = 'Too many submissions. Wait a minute and try again.';
  end if;
  return new;
end;
$$;
revoke all on function portal_private.limit_submission_rate() from public, anon, authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['submissions', 'reading_submissions', 'listening_submissions', 'exercise_submissions'] loop
    execute format('drop trigger if exists limit_submission_rate on public.%I', target);
    execute format('create trigger limit_submission_rate before insert on public.%I
      for each row execute function portal_private.limit_submission_rate()', target);
  end loop;
end;
$$;

-- 3. Let students see which grades are new: graded_at in the history rows, plus a cheap count.
create or replace function public.list_my_submissions(p_class text default null, p_offset integer default 0)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with student as (select auth.uid() as id),
  logs as (
    select s.id, 'vocabulary' as kind, s.word as title, s.class_name, s.submitted_at,
      null::integer as score, null::integer as total, jsonb_build_object('prompts', s.prompts, 'answers', s.answers) as detail,
      null::numeric as band, null::text as feedback, null::timestamptz as graded_at
    from public.submissions s join student on s.user_id = student.id
    union all
    select s.id, 'reading', s.lesson_title, s.class_name, s.submitted_at, s.score, s.total, to_jsonb(s.answers), null, null, null
    from public.reading_submissions s join student on s.user_id = student.id
    union all
    select s.id, 'listening', s.word, s.class_name, s.submitted_at, s.score,
      case when s.score is not null then 1 end, jsonb_build_array(jsonb_build_object('answer', s.answer)), null, null, null
    from public.listening_submissions s join student on s.user_id = student.id
    union all
    select s.id, s.kind, s.exercise_title, s.class_name, s.submitted_at, s.score, s.total, s.responses, s.band, s.feedback, s.graded_at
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

create or replace function public.count_new_grades(p_since timestamptz)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select count(*)::integer from public.exercise_submissions
  where user_id = (select auth.uid()) and graded_at > coalesce(p_since, '-infinity'::timestamptz);
$$;

revoke all on function public.list_my_submissions(text, integer) from public, anon, authenticated;
revoke all on function public.count_new_grades(timestamptz) from public, anon, authenticated;
grant execute on function public.list_my_submissions(text, integer) to authenticated;
grant execute on function public.count_new_grades(timestamptz) to authenticated;

notify pgrst, 'reload schema';
