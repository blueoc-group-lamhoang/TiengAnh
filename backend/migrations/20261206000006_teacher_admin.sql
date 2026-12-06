create or replace function public.list_teachers()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email) order by u.email)
    from public.teacher_accounts t join auth.users u on u.id = t.user_id where u.deleted_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.grant_teacher(p_email text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  grantor uuid := portal_private.require_teacher();
  clean_email text := lower(btrim(coalesce(p_email, '')));
  candidates uuid[];
begin
  if char_length(clean_email) not between 3 and 254
     or clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception using errcode = '22023', message = 'Enter a valid email address';
  end if;
  select array(select id from auth.users where lower(email) = clean_email and email_confirmed_at is not null
    and deleted_at is null and not coalesce(is_sso_user, false) limit 2) into candidates;
  if cardinality(candidates) <> 1 then
    raise exception using errcode = 'P0002', message = 'A unique account with a confirmed email was not found';
  end if;
  insert into public.teacher_accounts (user_id, granted_by)
  values (candidates[1], grantor) on conflict (user_id) do nothing;
  return found;
end;
$$;

create or replace function public.list_teacher_classes()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(to_jsonb(classroom) order by archived, name, id) from (
    select c.id, c.name, c.archived, c.revision, count(u.id) as student_count
    from portal_private.classes c left join public.student_profiles p on p.class_id = c.id
    left join auth.users u on u.id = p.user_id and u.deleted_at is null
    group by c.id
  ) classroom), '[]'::jsonb);
end;
$$;

create or replace function public.save_class(p_id uuid, p_name text, p_archived boolean, p_revision integer)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  classroom portal_private.classes%rowtype;
begin
  perform portal_private.require_teacher();
  if p_id is null or p_archived is null or char_length(clean_name) not between 1 and 200
     or clean_name !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Enter a valid class name';
  end if;
  if p_revision is null then
    insert into portal_private.classes (id, name, archived) values (p_id, clean_name, p_archived)
    on conflict (id) do nothing;
    if found then return 1; end if;
  end if;

  select * into classroom from portal_private.classes where id = p_id for update;
  if found and classroom.name = clean_name and classroom.archived = p_archived
     and classroom.revision in (coalesce(p_revision, 0), coalesce(p_revision, 0) + 1) then
    return classroom.revision;
  end if;
  if not found or classroom.revision is distinct from p_revision then
    raise exception using errcode = '40001', message = 'This class changed. Refresh the list and try again';
  end if;

  update portal_private.classes set name = clean_name, archived = p_archived, revision = revision + 1
  where id = p_id returning revision into classroom.revision;
  if classroom.name <> clean_name then
    update public.student_profiles set class_name = clean_name where class_id = p_id;
  end if;
  return classroom.revision;
end;
$$;

create or replace function public.list_class_students(p_class_id uuid, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  perform portal_private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('full_name', full_name, 'email', email)
    order by full_name, user_id)
    from (select p.user_id, p.full_name, u.email from public.student_profiles p
      join auth.users u on u.id = p.user_id
      where p.class_id = p_class_id and u.deleted_at is null
      order by p.full_name, p.user_id limit 51 offset greatest(0, coalesce(p_offset, 0))) roster), '[]'::jsonb);
end;
$$;

revoke all on function public.list_teachers() from public, anon, authenticated;
revoke all on function public.grant_teacher(text) from public, anon, authenticated;
revoke all on function public.list_teacher_classes() from public, anon, authenticated;
revoke all on function public.save_class(uuid, text, boolean, integer) from public, anon, authenticated;
revoke all on function public.list_class_students(uuid, integer) from public, anon, authenticated;
grant execute on function public.list_teachers() to authenticated;
grant execute on function public.grant_teacher(text) to authenticated;
grant execute on function public.list_teacher_classes() to authenticated;
grant execute on function public.save_class(uuid, text, boolean, integer) to authenticated;
grant execute on function public.list_class_students(uuid, integer) to authenticated;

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
    'published', published, 'revision', revision) order by updated_at desc, slug)
    from portal_private.exercises where created_by = teacher and deleted_at is null), '[]'::jsonb);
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
  if p_kind is null or p_kind not in ('reading', 'writing', 'listening') or p_published is null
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

create or replace function public.delete_exercise(p_slug text, p_revision integer)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  teacher uuid := portal_private.require_teacher();
begin
  update portal_private.exercises
  set deleted_at = statement_timestamp(), published = false, revision = revision + 1
  where slug = p_slug and created_by = teacher and deleted_at is null and revision = p_revision;
  if not found and not exists (select 1 from portal_private.exercises
    where slug = p_slug and created_by = teacher and deleted_at is not null and revision = p_revision + 1) then
    raise exception using errcode = '40001', message = 'This exercise changed. Refresh the list';
  end if;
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
      else jsonb_build_object('prompt', content->'prompt')
    end)
  from portal_private.exercises
  where slug = p_slug and published and deleted_at is null;
$$;
