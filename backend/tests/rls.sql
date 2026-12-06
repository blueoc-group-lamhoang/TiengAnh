-- Access-control and grading tests. Run by run.sh after the migrations; any failure aborts.
-- Everything runs in one transaction that is rolled back, so the database stays clean.
begin;
create function pg_temp.fails(q text, code text) returns void language plpgsql as $$
declare failed boolean := false;
begin
  begin execute q;
  exception when others then
    failed := true;
    if sqlstate <> code then raise exception 'expected % got % (%): %', code, sqlstate, sqlerrm, q; end if;
  end;
  if not failed then raise exception 'expected % but it succeeded: %', code, q; end if;
end $$;
create function pg_temp.login(u uuid) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', u::text, true) $$;

-- Fixtures: two approved teachers and two students.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 't1@example.com'),
  ('22222222-2222-2222-2222-222222222222', 't2@example.com'),
  ('33333333-3333-3333-3333-333333333333', 's1@example.com'),
  ('44444444-4444-4444-4444-444444444444', 's2@example.com'),
  ('55555555-5555-5555-5555-555555555555', 's3@example.com');
insert into public.teacher_accounts (user_id) values
  ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');

-- Guests cannot write anything.
reset role;
do $$ begin
  set local role anon;
  perform pg_temp.fails($q$insert into public.submissions (full_name, email, class_name, unit_id, unit_number,
    unit_theme, word_slug, word, prompts, answers) values ('A', 'a@b.co', 'C', 'u7', 7, 't', 'w', 'w',
    '["p"]', '["an answer long enough"]')$q$, '42501');
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'x', 1, 'A', 'a@b.co', 'C', '"hi"')$q$, '42501');
  perform pg_temp.fails($q$select public.submit_reading_attempt(gen_random_uuid(), 'x', 'A', 'a@b.co', 'C', '{1}')$q$, '42501');
  perform pg_temp.fails($q$select public.submit_listening_attempt(gen_random_uuid(), 'x', 'A', 'a@b.co', 'C', 'hi')$q$, '42501');
end $$;

-- A signed-in student can log a Word to Sentence submission, tied to their account.
reset role;
do $$ declare owner uuid; begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  insert into public.submissions (full_name, email, class_name, unit_id, unit_number, unit_theme, word_slug, word, prompts, answers)
  values ('S One', 's1@example.com', 'C1', 'u7', 7, 'Business', 'merger', 'merger', '["p"]', '["an answer long enough"]');
  reset role;
  select user_id into owner from public.submissions where word_slug = 'merger';
  assert owner = '33333333-3333-3333-3333-333333333333', 'submission is not tied to the student';
end $$;

-- Only approved teachers manage exercises; content is validated.
reset role;
do $$ begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  perform pg_temp.fails($q$select public.save_exercise('nope', 'writing', 'T', '{"prompt":"p"}', true, null)$q$, '42501');
  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  assert public.save_exercise('essay-1', 'writing', 'Essay', '{"prompt":"Discuss both views."}', true, null) = 1;
  assert public.save_exercise('vocab-1', 'vocabulary', 'Merger',
    '{"word":"merger","definition":"two companies becoming one","prompts":["Use merger once.","Use merger again."]}', true, null) = 1;
  assert public.save_exercise('read-1', 'reading', 'Reading', jsonb_build_object('paragraphs', jsonb_build_array('Text.'),
    'questions', jsonb_build_array(
      jsonb_build_object('prompt', 'Q1', 'options', jsonb_build_array('a','b','c','d'), 'correct', 1),
      jsonb_build_object('prompt', 'Q2', 'options', jsonb_build_array('a','b','c','d'), 'correct', 3))), true, null) = 1;
  perform pg_temp.fails($q$select public.save_exercise('v-empty', 'vocabulary', 'T',
    '{"word":"w","definition":"d","prompts":[]}', false, null)$q$, '22023');
  perform pg_temp.fails($q$select public.save_exercise('v-many', 'vocabulary', 'T',
    '{"word":"w","definition":"d","prompts":["1","2","3","4","5","6"]}', false, null)$q$, '22023');
  perform pg_temp.fails($q$select public.save_exercise('v-nodef', 'vocabulary', 'T',
    '{"word":"w","prompts":["1"]}', false, null)$q$, '22023');
end $$;

-- Students never see answer keys.
reset role;
do $$ declare shown jsonb; begin
  set local role anon;
  shown := public.get_published_exercise('read-1');
  assert not (shown::text like '%correct%'), 'reading answer key leaked';
  shown := public.get_published_exercise('vocab-1');
  assert jsonb_array_length(shown->'content'->'prompts') = 2, 'vocabulary prompts missing';
end $$;

-- Writing: submit, then grade.
reset role;
do $$ declare id uuid := gen_random_uuid(); mine jsonb; begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  assert (public.submit_exercise_attempt(id, 'essay-1', 1, 'S One', 's1@example.com', 'C1', '"My essay text."')->>'score') is null;
  mine := public.list_my_submissions();
  assert mine->'rows'->0->>'band' is null, 'band should be empty before grading';

  perform pg_temp.fails(format($q$select public.grade_exercise_submission(%L, 6, 'x')$q$, id), '42501');
  perform pg_temp.login('22222222-2222-2222-2222-222222222222');
  perform pg_temp.fails(format($q$select public.grade_exercise_submission(%L, 6, 'x')$q$, id), 'P0002');
  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  perform pg_temp.fails(format($q$select public.grade_exercise_submission(%L, 6.3, 'x')$q$, id), '22023');
  perform pg_temp.fails(format($q$select public.grade_exercise_submission(%L, 9.5, 'x')$q$, id), '22023');
  perform public.grade_exercise_submission(id, 6.5, 'Good structure.');

  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  mine := public.list_my_submissions();
  assert (mine->'rows'->0->>'band')::numeric = 6.5, 'student does not see the band';
  assert mine->'rows'->0->>'feedback' = 'Good structure.', 'student does not see the feedback';
  perform pg_temp.login('44444444-4444-4444-4444-444444444444');
  assert jsonb_array_length(public.list_my_submissions()->'rows') = 0, 'another student sees this submission';
end $$;

-- Vocabulary: answers must match the prompts; it is never graded with a band.
reset role;
do $$ declare sid uuid := gen_random_uuid(); begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  assert (public.submit_exercise_attempt(sid, 'vocab-1', 1, 'S One', 's1@example.com', 'C1',
    '["The merger changed everything.","A merger was announced today."]')->>'score') is null;
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'vocab-1', 1, 'S One', 's1@example.com', 'C1',
    '["Only one sentence is here."]')$q$, '22023');
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'vocab-1', 1, 'S One', 's1@example.com', 'C1',
    '["short","also short"]')$q$, '22023');
  perform pg_temp.fails(format($q$select public.submit_exercise_attempt(%L, 'vocab-1', 1, 'S One', 's1@example.com', 'C1',
    '["Different text entirely here.","And more different text."]')$q$, sid), '23505');
  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  perform pg_temp.fails(format($q$select public.grade_exercise_submission(%L, 6, 'x')$q$, sid), 'P0002');
  reset role;
  assert (select responses->0->>'prompt' from public.exercise_submissions where id = sid) = 'Use merger once.';
end $$;

-- Reading is scored on the server.
reset role;
do $$ declare r jsonb; begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  r := public.submit_exercise_attempt(gen_random_uuid(), 'read-1', 1, 'S One', 's1@example.com', 'C1', '[1,3]');
  assert (r->>'score')::int = 2 and (r->>'total')::int = 2, 'full marks expected';
  r := public.submit_exercise_attempt(gen_random_uuid(), 'read-1', 1, 'S One', 's1@example.com', 'C1', '[1,1]');
  assert (r->>'score')::int = 1, 'one point expected';
end $$;

-- One account cannot flood submissions; other accounts are unaffected.
reset role;
do $$ declare n integer; begin
  set local role authenticated;
  perform pg_temp.login('44444444-4444-4444-4444-444444444444');
  for n in 1..10 loop
    perform public.submit_exercise_attempt(gen_random_uuid(), 'essay-1', 1, 'S Two', 's2@example.com', 'C1', to_jsonb('Essay ' || n));
  end loop;
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'essay-1', 1, 'S Two',
    's2@example.com', 'C1', '"One too many"')$q$, '53400');
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  perform public.submit_exercise_attempt(gen_random_uuid(), 'essay-1', 1, 'S One', 's1@example.com', 'C1', '"Still fine"');
end $$;

-- Students can tell which grades are new.
reset role;
do $$ begin
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  assert public.count_new_grades(null) = 1, 'expected one graded submission';
  assert public.count_new_grades(statement_timestamp() + interval '1 hour') = 0, 'nothing is newer than the future';
  assert (select count(*) from jsonb_array_elements(public.list_my_submissions()->'rows') r
          where r->>'graded_at' is not null) = 1, 'history should carry graded_at for the graded row';
  perform pg_temp.login('44444444-4444-4444-4444-444444444444');
  assert public.count_new_grades(null) = 0, 'another student has no grades';
end $$;


-- Attempt limit: the third try is refused. Retrying the same submission id is still safe.
reset role;
do $$ declare first_id uuid := gen_random_uuid(); begin
  set local role authenticated;
  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  assert public.save_exercise('limited-1', 'writing', 'Limited', '{"prompt":"Write."}', true, null, 2, null) = 1;
  perform pg_temp.fails($q$select public.save_exercise('bad-limit', 'writing', 'T', '{"prompt":"p"}', false, null, 0, null)$q$, '22023');
  perform pg_temp.fails($q$select public.save_exercise('bad-limit', 'writing', 'T', '{"prompt":"p"}', false, null, 11, null)$q$, '22023');
  perform pg_temp.fails($q$select public.save_exercise('bad-time', 'writing', 'T', '{"prompt":"p"}', false, null, null, 181)$q$, '22023');
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  assert (public.open_student_exercise('limited-1')->>'attempts_used')::int = 0;
  perform public.submit_exercise_attempt(first_id, 'limited-1', 1, 'S One', 's1@example.com', 'C1', '"First try"');
  perform public.submit_exercise_attempt(first_id, 'limited-1', 1, 'S One', 's1@example.com', 'C1', '"First try"');
  perform public.submit_exercise_attempt(gen_random_uuid(), 'limited-1', 1, 'S One', 's1@example.com', 'C1', '"Second try"');
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'limited-1', 1, 'S One',
    's1@example.com', 'C1', '"Third try"')$q$, '54000');
  assert (public.open_student_exercise('limited-1')->>'attempts_used')::int = 2;
  perform pg_temp.login('55555555-5555-5555-5555-555555555555');
  perform public.submit_exercise_attempt(gen_random_uuid(), 'limited-1', 1, 'S Three', 's3@example.com', 'C1', '"Own attempts"');
end $$;

-- Time limit: the clock starts on open, late answers are refused, and a new attempt gets a new clock.
reset role;
do $$ declare left_s integer; begin
  set local role authenticated;
  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  assert public.save_exercise('timed-1', 'writing', 'Timed', '{"prompt":"Write fast."}', true, null, null, 30) = 1;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'timed-1', 1, 'S One',
    's1@example.com', 'C1', '"Never opened"')$q$, '54001');
  left_s := (public.open_student_exercise('timed-1')->>'seconds_left')::int;
  assert left_s between 1790 and 1800, 'a 30 minute clock should start at about 1800 seconds';
  assert (public.open_student_exercise('timed-1')->>'seconds_left')::int <= left_s, 'reopening must not reset the clock';
  reset role;
  update portal_private.exercise_starts set started_at = statement_timestamp() - interval '2 hours';
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  perform pg_temp.fails($q$select public.submit_exercise_attempt(gen_random_uuid(), 'timed-1', 1, 'S One',
    's1@example.com', 'C1', '"Too late"')$q$, '54001');
  assert (public.open_student_exercise('timed-1')->>'seconds_left')::int > 1700, 'an expired clock restarts on reopen';
  perform public.submit_exercise_attempt(gen_random_uuid(), 'timed-1', 1, 'S One', 's1@example.com', 'C1', '"In time"');
end $$;

-- Results: one row per exercise with the latest attempt, and whether it can be redone.
reset role;
do $$ declare mine jsonb; r jsonb; begin
  -- Both reading attempts were made in one statement, so they share a timestamp. Make the 2/2 one older.
  update public.exercise_submissions set submitted_at = submitted_at - interval '1 minute'
  where exercise_slug = 'read-1' and score = 2;
  set local role anon;
  perform pg_temp.fails('select public.list_my_results()', '42501');
  perform pg_temp.fails('select public.list_my_notifications()', '42501');
  reset role;
  set local role authenticated;
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  mine := public.list_my_results();
  select x into r from jsonb_array_elements(mine) x where x->>'slug' = 'read-1';
  assert (r->>'attempts')::int = 2 and (r->>'score')::int = 1, 'reading should show the latest of two attempts';
  assert (r->>'can_redo')::boolean, 'an unlimited exercise can be redone';
  select x into r from jsonb_array_elements(mine) x where x->>'slug' = 'essay-1';
  assert r->>'band' is null, 'the latest essay attempt is not graded yet, so its band is empty';
  select x into r from jsonb_array_elements(mine) x where x->>'slug' = 'limited-1';
  assert not (r->>'can_redo')::boolean, 'no redo once the attempt limit is used up';
  select x into r from jsonb_array_elements(mine) x where x->>'source' = 'word';
  assert r->>'slug' = 'u7-merger' and (r->>'can_redo')::boolean, 'built-in word practice links back to its page';
  assert (select count(*) from jsonb_array_elements(mine) x where x->>'slug' = 'essay-1') = 1, 'one row per exercise';

  perform pg_temp.login('11111111-1111-1111-1111-111111111111');
  perform public.delete_exercise('vocab-1', 1);
  perform pg_temp.login('33333333-3333-3333-3333-333333333333');
  select x into r from jsonb_array_elements(public.list_my_results()) x where x->>'slug' = 'vocab-1';
  assert not (r->>'can_redo')::boolean, 'a deleted exercise cannot be redone';

  mine := public.list_my_notifications();
  assert jsonb_array_length(mine) = 1, 'one graded submission means one notification';
  assert (mine->0->>'band')::numeric = 6.5 and (mine->0->>'has_feedback')::boolean, 'notification carries band and feedback flag';
  perform pg_temp.login('44444444-4444-4444-4444-444444444444');
  assert jsonb_array_length(public.list_my_notifications()) = 0, 'another student sees no notifications';
  assert not exists (select 1 from jsonb_array_elements(public.list_my_results()) x where x->>'source' = 'word'),
    'another student does not see this word practice';
end $$;

reset role;
rollback;
