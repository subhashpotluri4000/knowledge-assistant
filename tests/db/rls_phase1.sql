-- Database security test, Phase 1 (documents, pages, files).
-- Paste into the Supabase SQL editor (or run with execute_sql) and run.
-- It creates two temporary users, tries every cross-user attack, then RAISES the
-- results as an error so EVERYTHING is rolled back: nothing is left behind.
-- Expected: lines 2,3,7,8,10 say "ok", 4 and 9 show 0, 5 and 6 show 0 rows, 11 "A secret".
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  da uuid := gen_random_uuid(); r text := ''; n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'a_'||a||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'b_'||b||'@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into storage.objects (bucket_id, name, owner_id) values ('documents', a||'/'||da||'.pdf', a::text);

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.documents (id, title, file_path, size_bytes, page_count) values (da, 'A secret', a||'/'||da||'.pdf', 1000, 2);
  insert into public.doc_pages (document_id, page_number, content) values (da, 1, 'secret page one');
  r := r || '1 A sees own doc: ' || (select count(*) from public.documents) || E'\n';
  begin
    update public.documents set is_sample = true where id = da; r := r || '2 FAIL A set sample' || E'\n';
  exception when others then r := r || '2 ok A cannot mark sample' || E'\n'; end;
  begin
    insert into public.documents (title, file_path, size_bytes) values ('bad path', b||'/x.pdf', 10);
    r := r || '3 FAIL A wrote into B folder' || E'\n';
  exception when others then r := r || '3 ok A cannot use B folder path' || E'\n'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  r := r || '4 B sees docs: ' || (select count(*) from public.documents) || ' pages: ' || (select count(*) from public.doc_pages) || ' files: ' || (select count(*) from storage.objects where bucket_id='documents') || E'\n';
  update public.documents set title = 'hacked' where id = da; get diagnostics n = row_count;
  r := r || '5 B updates A doc rows: ' || n || E'\n';
  delete from public.documents where id = da; get diagnostics n = row_count;
  r := r || '6 B deletes A doc rows: ' || n || E'\n';
  begin
    insert into public.doc_pages (document_id, page_number, content) values (da, 2, 'injected');
    r := r || '7 FAIL B injected page into A doc' || E'\n';
  exception when others then r := r || '7 ok B cannot add pages to A doc' || E'\n'; end;
  begin
    insert into public.documents (user_id, title, file_path, size_bytes) values (a, 'spoof', a||'/y.pdf', 10);
    r := r || '8 FAIL B created doc as A' || E'\n';
  exception when others then r := r || '8 ok B cannot create doc as A' || E'\n'; end;

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  -- since the final-phase grants fix, anon has no table rights at all: "permission denied" is the strongest pass
  begin
    r := r || '9 anon sees docs: ' || (select count(*) from public.documents) || ' pages: ' || (select count(*) from public.doc_pages) || E'\n';
  exception when insufficient_privilege then r := r || '9 anon sees docs: 0 pages: 0 (blocked: no table rights)' || E'\n'; end;
  begin
    truncate public.documents; r := r || '9b FAIL anon could truncate' || E'\n';
  exception when insufficient_privilege then r := r || '9b ok anon cannot truncate' || E'\n'; end;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin
    for i in 1..15 loop
      insert into public.documents (title, file_path, size_bytes) values ('d'||i, a||'/'||gen_random_uuid()||'.pdf', 10);
    end loop;
    r := r || '10 FAIL limit not enforced' || E'\n';
  exception when others then r := r || '10 ok limit: ' || sqlerrm || E'\n'; end;
  r := r || '11 A doc title still: ' || coalesce((select title from public.documents where id = da), 'MISSING');
  raise exception E'RESULTS (rolled back)\n%', r;
end $$;
