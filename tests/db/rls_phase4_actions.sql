-- Database security test, Phase 4 (actions, approval, action log).
-- Creates two temporary users, tries every attack, then RAISES the results so EVERYTHING rolls back.
-- Expected: every line says "ok" (or the stated number). Checks 1-25.
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r text := ''; n int;
  t1 uuid; e1 uuid; k1 uuid; k2 uuid; res jsonb; i int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a_'||a||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b_'||b||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- A proposes three actions
  insert into public.actions (kind, title, payload) values ('task', 'Renew insurance', '{"body":"before March"}') returning id into t1;
  insert into public.actions (kind, title, payload) values ('email_draft', 'Leave question', '{"to":"hr@northwind.example","body":"Hi HR"}') returning id into e1;
  insert into public.actions (kind, title, payload) values ('support_ticket', 'VPN down', '{"body":"cannot connect","priority":"high"}') returning id into k1;
  r := r || '1 A proposes 3 actions, all pending (expect 3): ' || (select count(*) from public.actions where status = 'pending') || E'\n';
  r := r || '2 nothing has run yet. tasks/drafts/tickets (expect 0/0/0): ' ||
    (select count(*) from public.tasks) || '/' || (select count(*) from public.email_drafts) || '/' || (select count(*) from public.tickets) || E'\n';
  r := r || '3 database logged the proposals (expect 3): ' || (select count(*) from public.action_log where event = 'proposed') || E'\n';

  begin
    insert into public.actions (kind, title, status) values ('task', 'sneaky', 'approved');
    r := r || '4 FAIL A inserted an already-approved action' || E'\n';
  exception when others then r := r || '4 ok A cannot insert an approved action' || E'\n'; end;
  begin
    update public.actions set status = 'approved' where id = t1;
    r := r || '5 FAIL A approved by direct update' || E'\n';
  exception when others then r := r || '5 ok A cannot approve by direct update' || E'\n'; end;
  begin
    delete from public.actions where id = t1; r := r || '6 FAIL A deleted an action' || E'\n';
  exception when others then r := r || '6 ok A cannot delete actions' || E'\n'; end;
  begin
    insert into public.tasks (user_id, action_id, title) values (a, t1, 'fake'); r := r || '7 FAIL A wrote a task directly' || E'\n';
  exception when others then r := r || '7 ok A cannot write tasks directly' || E'\n'; end;
  begin
    insert into public.action_log (user_id, action_id, event) values (a, t1, 'approved'); r := r || '8 FAIL A forged a log line' || E'\n';
  exception when others then r := r || '8 ok A cannot write the log' || E'\n'; end;
  begin
    insert into public.actions (user_id, kind, title) values (b, 'task', 'as B'); r := r || '9 FAIL A proposed as B' || E'\n';
  exception when others then r := r || '9 ok A cannot propose as B' || E'\n'; end;
  begin
    insert into public.actions (kind, title) values ('delete_everything', 'x'); r := r || '10 FAIL unknown kind accepted' || E'\n';
  exception when others then r := r || '10 ok unknown kind rejected' || E'\n'; end;

  -- B cannot see or decide A's actions
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  r := r || '11 B sees A actions/log (expect 0/0): ' || (select count(*) from public.actions) || '/' || (select count(*) from public.action_log) || E'\n';
  begin
    perform public.decide_action(t1, true); r := r || '12 FAIL B approved A action' || E'\n';
  exception when others then r := r || '12 ok B cannot approve A action (' || sqlerrm || ')' || E'\n'; end;

  -- A approves the task, rejects the ticket, approves the email
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  res := public.decide_action(t1, true);
  r := r || '13 A approves task: ' || (res->>'status') || ' saved in ' || (res->>'saved_in') || E'\n';
  r := r || '14 task now exists (expect 1, title Renew insurance): ' || (select count(*) from public.tasks) || ' ' || (select title from public.tasks limit 1) || E'\n';
  res := public.decide_action(k1, false);
  r := r || '15 A rejects ticket: ' || (res->>'status') || '; tickets created (expect 0): ' || (select count(*) from public.tickets) || E'\n';
  res := public.decide_action(e1, true);
  r := r || '16 email approved = saved as a draft to hr@northwind.example: ' || (select count(*) from public.email_drafts where to_address = 'hr@northwind.example') || E'\n';
  begin
    perform public.decide_action(t1, true); r := r || '17 FAIL approved twice' || E'\n';
  exception when others then r := r || '17 ok second approval refused (' || sqlerrm || ')' || E'\n'; end;
  begin
    perform public.decide_action(k1, true); r := r || '18 FAIL approved after reject' || E'\n';
  exception when others then r := r || '18 ok approve after reject refused' || E'\n'; end;
  r := r || '19 log events (expect proposed 3, approved 2, rejected 1, executed 2): '
    || (select string_agg(event || ' ' || c, ', ' order by event) from (select event, count(*) c from public.action_log group by event) q) || E'\n';
  begin
    update public.action_log set event = 'rejected'; r := r || '20 FAIL A edited the log' || E'\n';
  exception when others then r := r || '20 ok A cannot edit the log' || E'\n'; end;
  begin
    delete from public.action_log; r := r || '21 FAIL A deleted log lines' || E'\n';
  exception when others then r := r || '21 ok A cannot delete log lines' || E'\n'; end;

  -- pending cap (20 waiting actions allowed, the 21st is refused)
  for i in 1..20 loop insert into public.actions (kind, title) values ('task', 'bulk ' || i); end loop;
  begin
    insert into public.actions (kind, title) values ('task', 'one too many'); r := r || '22 FAIL pending cap not enforced' || E'\n';
  exception when others then r := r || '22 ok 21st waiting action refused' || E'\n'; end;

  -- B still sees nothing; anon cannot do anything
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  r := r || '23 B sees A tasks/drafts/tickets (expect 0/0/0): ' || (select count(*) from public.tasks) || '/' || (select count(*) from public.email_drafts) || '/' || (select count(*) from public.tickets) || E'\n';
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    n := (select count(*) from public.actions); r := r || '24 FAIL anon read actions' || E'\n';
  exception when others then r := r || '24 ok anon cannot read actions' || E'\n'; end;
  begin
    perform public.decide_action(e1, true); r := r || '25 FAIL anon decided an action' || E'\n';
  exception when others then r := r || '25 ok anon cannot call decide_action' || E'\n'; end;

  raise exception E'RESULTS (rolled back)\n%', r;
end $$;
