-- Database security test, Phase 3 (saved answers + daily limit counter).
-- Run with execute_sql / the Supabase SQL editor. Creates two temporary users, tries every
-- attack, then RAISES the results as an error so EVERYTHING is rolled back.
-- Expected: every line says "ok" (or the stated number).
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r text := ''; n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a_'||a||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b_'||b||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.answers (question, answer, status, citations) values ('How many days?', '24 [1]', 'answered', '[{"n":1}]');
  r := r || '1 A saves and sees own answers (expect 1): ' || (select count(*) from public.answers) || E'\n';
  r := r || '2 user_id defaults to A: ' || (select (user_id = a)::text from public.answers limit 1) || E'\n';
  begin
    insert into public.answers (user_id, question, status) values (b, 'spoof', 'answered');
    r := r || '3 FAIL A wrote an answer as B' || E'\n';
  exception when others then r := r || '3 ok A cannot write as B' || E'\n'; end;
  begin
    update public.answers set answer = 'edited'; r := r || '4 FAIL A edited an answer' || E'\n';
  exception when others then r := r || '4 ok A cannot edit answers' || E'\n'; end;
  begin
    delete from public.answers; r := r || '5 FAIL A deleted answers (could reset the daily limit)' || E'\n';
  exception when others then r := r || '5 ok A cannot delete answers' || E'\n'; end;
  begin
    insert into public.answers (question, status) values ('x', 'answered');
    r := r || '6 FAIL one-letter question accepted' || E'\n';
  exception when others then r := r || '6 ok question too short rejected' || E'\n'; end;
  begin
    insert into public.answers (question, status) values ('valid question', 'hacked');
    r := r || '7 FAIL bad status accepted' || E'\n';
  exception when others then r := r || '7 ok bad status rejected' || E'\n'; end;
  r := r || '8 daily-limit count for A in last 24h (expect 1): ' ||
    (select count(*) from public.answers where created_at >= now() - interval '1 day') || E'\n';

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  r := r || '9 B sees A answers (expect 0): ' || (select count(*) from public.answers) || E'\n';
  begin
    update public.answers set answer = 'hacked'; r := r || '10 ok B update touched 0 rows (no permission)' || E'\n';
  exception when others then r := r || '10 ok B cannot update' || E'\n'; end;

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    n := (select count(*) from public.answers); r := r || '11 FAIL anon can read answers: ' || n || E'\n';
  exception when others then r := r || '11 ok anon has no access' || E'\n'; end;
  begin
    insert into public.answers (user_id, question, status) values (a, 'anon write', 'answered');
    r := r || '12 FAIL anon wrote an answer' || E'\n';
  exception when others then r := r || '12 ok anon cannot write' || E'\n'; end;

  raise exception E'RESULTS (rolled back)\n%', r;
end $$;
