create or replace function portal_private.set_submission_identity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  profile public.student_profiles%rowtype;
begin
  new.user_id := auth.uid();
  if new.user_id is not null then
    new.email := coalesce(auth.jwt()->>'email', new.email);
    select * into profile from public.student_profiles where user_id = new.user_id;
    if found then
      new.full_name := profile.full_name;
      new.class_name := profile.class_name;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function portal_private.set_submission_identity() from public, anon, authenticated;

alter table public.submissions add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists submissions_student_history_idx on public.submissions (user_id, submitted_at desc, id desc)
  where user_id is not null;
drop trigger if exists set_submission_identity on public.submissions;
create trigger set_submission_identity before insert on public.submissions
  for each row execute function portal_private.set_submission_identity();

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
  word_slug, word, prompts, answers, submitted_at) on public.submissions to authenticated;
grant select on public.submissions to authenticated;

-- Only signed-in students can submit a log (guests were an open spam path).
drop policy if exists "anyone can insert submissions" on public.submissions;
drop policy if exists "signed-in students can insert submissions" on public.submissions;
create policy "signed-in students can insert submissions"
  on public.submissions for insert
  to authenticated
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
