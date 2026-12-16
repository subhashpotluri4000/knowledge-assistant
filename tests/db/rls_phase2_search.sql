-- Phase 2 security + ranking test for chunks and hybrid_search.
-- Two temporary users, hand-made 384-number "meaning" vectors, everything rolled back.
-- Expected: every line starts with "ok".
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  da uuid := gen_random_uuid(); db_ uuid := gen_random_uuid();
  r text := ''; n int; top text; cnt int; kw int;
  e1 extensions.vector; e2 extensions.vector; e3 extensions.vector;
begin
  select ('[' || array_to_string(array(select case when g = 1 then 1 else 0 end from generate_series(1,384) g), ',') || ']')::extensions.vector into e1;
  select ('[' || array_to_string(array(select case when g = 2 then 1 else 0 end from generate_series(1,384) g), ',') || ']')::extensions.vector into e2;
  select ('[' || array_to_string(array(select case when g = 3 then 1 else 0 end from generate_series(1,384) g), ',') || ']')::extensions.vector into e3;

  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a_'||a||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b_'||b||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.documents (id, title, file_path, size_bytes, page_count) values (da, 'A Handbook', a||'/'||da||'.pdf', 1000, 3);
  insert into public.chunks (document_id, page_number, chunk_index, content, embedding) values
    (da, 3, 0, 'Every employee receives 24 days of paid annual leave per year.', e1),
    (da, 2, 0, 'Passwords must be at least 14 characters long.', e2),
    (da, 1, 0, 'The daily allowance (per diem) is Rs 2,000 per day.', e3);

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  insert into public.documents (id, title, file_path, size_bytes, page_count) values (db_, 'B Secret', b||'/'||db_||'.pdf', 1000, 1);
  insert into public.chunks (document_id, page_number, chunk_index, content, embedding) values
    (db_, 1, 0, 'B secret: annual leave is 99 days for executives.', e1);
  begin
    insert into public.chunks (document_id, page_number, chunk_index, content, embedding) values (da, 9, 0, 'injected', e1);
    r := r || 'FAIL B injected a chunk into A doc' || E'\n';
  exception when others then r := r || 'ok 1 B cannot add chunks to A doc' || E'\n'; end;
  update public.chunks set content = 'hacked' where document_id = da; get diagnostics n = row_count;
  r := r || case when n = 0 then 'ok' else 'FAIL' end || ' 2 B updates A chunks: ' || n || E'\n';
  select count(*) into cnt from public.hybrid_search('annual leave days', e1, 10);
  select title into top from public.hybrid_search('annual leave days', e1, 10) limit 1;
  r := r || case when cnt = 1 and top = 'B Secret' then 'ok' else 'FAIL' end || ' 3 B search sees only own: ' || cnt || ' top=' || coalesce(top,'none') || E'\n';

  -- back to A
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into cnt from public.hybrid_search('annual leave days', e1, 10) where title = 'B Secret';
  r := r || case when cnt = 0 then 'ok' else 'FAIL' end || ' 4 A never sees B passages: ' || cnt || E'\n';
  select content into top from public.hybrid_search('how many days of annual leave', e1, 5) limit 1;
  r := r || case when top like '%24 days%' then 'ok' else 'FAIL' end || ' 5 keyword+meaning agree, top: ' || left(top, 40) || E'\n';
  -- keyword finds "password" even when the meaning vector points elsewhere (hybrid helps)
  select keyword_rank into kw from public.hybrid_search('password length', e3, 5) where content like 'Passwords%';
  r := r || case when kw = 1 then 'ok' else 'FAIL' end || ' 6 keyword match found by keyword rank: ' || coalesce(kw::text,'missing') || E'\n';
  -- meaning finds the right passage with no shared words
  select content into top from public.hybrid_search('zzz qqq', e3, 5) limit 1;
  r := r || case when top like '%per diem%' then 'ok' else 'FAIL' end || ' 7 meaning-only match works' || E'\n';
  -- hostile text does not break or inject
  select count(*) into cnt from public.hybrid_search(E''');drop table public.chunks;-- & | ! :* <->', e2, 5);
  r := r || case when cnt between 1 and 3 then 'ok' else 'FAIL' end || ' 8 hostile query text handled, results: ' || cnt || E'\n';
  select count(*) into cnt from public.hybrid_search('', e2, 500);
  r := r || case when cnt = 3 then 'ok' else 'FAIL' end || ' 9 empty text + oversized count capped: ' || cnt || E'\n';
  select count(*) into cnt from public.hybrid_search('leave', e1, 5, 99, -5);
  r := r || case when cnt between 1 and 3 then 'ok' else 'FAIL' end || ' 10 silly weights are clamped, results: ' || cnt || E'\n';

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    perform * from public.hybrid_search('leave', e1, 5);
    r := r || 'FAIL 11 anon could run search' || E'\n';
  exception when insufficient_privilege then r := r || 'ok 11 anon cannot run search' || E'\n'; end;
  begin
    select count(*) into cnt from public.chunks;
  exception when insufficient_privilege then cnt := 0; end; -- no table rights at all since the grants fix
  r := r || case when cnt = 0 then 'ok' else 'FAIL' end || ' 12 anon sees chunks: ' || cnt || E'\n';
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin
    truncate public.chunks; r := r || 'FAIL 12b signed-in user could truncate chunks' || E'\n';
  exception when insufficient_privilege then r := r || 'ok 12b signed-in user cannot truncate chunks' || E'\n'; end;

  -- deleting a document removes its passages
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  delete from public.documents where id = da;
  perform set_config('role', 'postgres', true);
  select count(*) into cnt from public.chunks where document_id = da;
  r := r || case when cnt = 0 then 'ok' else 'FAIL' end || ' 13 deleting a document deletes its passages';
  raise exception E'RESULTS (rolled back)\n%', r;
end $$;
