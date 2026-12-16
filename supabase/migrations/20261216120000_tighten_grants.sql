-- ECC review (final phase): the Phase 1/2 tables still had Supabase's default broad grants.
-- Row-level security already blocked every row operation for signed-out users, but TRUNCATE,
-- TRIGGER and REFERENCES are not covered by RLS. Remove everything signed-out users don't need
-- (all of it) and the three extra privileges signed-in users never need. Adds protection only.
revoke all on table public.documents, public.doc_pages, public.chunks from anon;
revoke truncate, trigger, references on table public.documents, public.doc_pages, public.chunks from authenticated;
