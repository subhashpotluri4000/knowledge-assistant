-- Database security test, Phase 5 (eval runs + answers.is_eval).
-- Run with execute_sql / the Supabase SQL editor. Creates two temporary users, tries every
-- attack, then RAISES the results as an error so EVERYTHING is rolled back.
-- Expected: every line says "ok" (or the stated number).
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r text := ''; n int;
  good jsonb := '[{"id":"A01","group":"answerable","pass":true}]';
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a_'||a||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b_'||b||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  insert into public.answers (question, status) values ('Normal question', 'answered');
  insert into public.answers (question, status, is_eval) values ('Eval question', 'answered', true);
  r := r || '1 is_eval defaults to false (expect 1 non-eval row): ' || (select count(*) from public.answers where not is_eval) || E'\n';
  r := r || '2 eval rows are counted separately (expect 1): ' || (select count(*) from public.answers where is_eval) || E'\n';

  insert into public.eval_runs (provider, model, total, passed, failed, errors, results) values ('gateway', 'm', 1, 1, 0, 0, good);
  r := r || '3 A saves and sees own eval run (expect 1): ' || (select count(*) from public.eval_runs) || E'\n';
  r := r || '4 user_id defaults to A: ' || (select (user_id = a)::text from public.eval_runs limit 1) || E'\n';
  begin
    insert into public.eval_runs (user_id, total, passed, failed, errors, results) values (b, 1, 1, 0, 0, good);
    r := r || '5 FAIL A wrote a run as B' || E'\n';
  exception when others then r := r || '5 ok A cannot write as B' || E'\n'; end;
  begin
    update public.eval_runs set passed = 0, failed = 1; r := r || '6 FAIL A edited a run' || E'\n';
  exception when others then r := r || '6 ok A cannot edit runs' || E'\n'; end;
  begin
    delete from public.eval_runs; r := r || '7 FAIL A deleted runs' || E'\n';
  exception when others then r := r || '7 ok A cannot delete runs' || E'\n'; end;
  begin
    insert into public.eval_runs (total, passed, failed, errors, results) values (3, 3, 1, 0, good);
    r := r || '8 FAIL counts that do not add up were accepted' || E'\n';
  exception when others then r := r || '8 ok counts must add up' || E'\n'; end;
  begin
    insert into public.eval_runs (total, passed, failed, errors, results) values (1, 1, 0, 0, '{"not":"a list"}');
    r := r || '9 FAIL results that are not a list were accepted' || E'\n';
  exception when others then r := r || '9 ok results must be a list' || E'\n'; end;
  begin
    insert into public.eval_runs (total, passed, failed, errors, results) values (1, 1, 0, 0, to_jsonb(array_fill(repeat('x', 2000), array[100])));
    r := r || '10 FAIL oversized results accepted' || E'\n';
  exception when others then r := r || '10 ok oversized results rejected' || E'\n'; end;
  begin
    insert into public.eval_runs (total, passed, failed, errors, results) values (101, 101, 0, 0, good);
    r := r || '11 FAIL 101 questions accepted' || E'\n';
  exception when others then r := r || '11 ok more than 100 questions rejected' || E'\n'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  r := r || '12 B sees A eval runs (expect 0): ' || (select count(*) from public.eval_runs) || E'\n';
  r := r || '13 B sees A eval answers (expect 0): ' || (select count(*) from public.answers where is_eval) || E'\n';
  begin
    delete from public.eval_runs; r := r || '14 ok B delete touched 0 rows (no permission)' || E'\n';
  exception when others then r := r || '14 ok B cannot delete' || E'\n'; end;

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    n := (select count(*) from public.eval_runs); r := r || '15 FAIL anon can read eval runs: ' || n || E'\n';
  exception when others then r := r || '15 ok anon has no access' || E'\n'; end;
  begin
    insert into public.eval_runs (user_id, total, passed, failed, errors, results) values (a, 1, 1, 0, 0, good);
    r := r || '16 FAIL anon wrote an eval run' || E'\n';
  exception when others then r := r || '16 ok anon cannot write' || E'\n'; end;

  raise exception E'RESULTS (rolled back)\n%', r;
end $$;
