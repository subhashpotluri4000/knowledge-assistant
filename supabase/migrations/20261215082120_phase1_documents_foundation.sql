-- Applied to project lahxraaasklyloqexktu as migration 20261215082120 (phase1_documents_foundation).
create extension if not exists vector with schema extensions;
create schema if not exists private;

-- Documents: one row per uploaded PDF
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  file_path text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  page_count int not null default 0 check (page_count between 0 and 100),
  status text not null default 'processing' check (status in ('processing','ready','failed')),
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);
create index documents_user_idx on public.documents(user_id, created_at desc);

-- Page text, so every answer can cite an exact page
create table public.doc_pages (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  page_number int not null check (page_number >= 1),
  content text not null default '' check (char_length(content) <= 20000),
  unique (document_id, page_number)
);
create index doc_pages_user_idx on public.doc_pages(user_id);

alter table public.documents enable row level security;
alter table public.doc_pages enable row level security;

-- documents: owner only
create policy "own documents read" on public.documents for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own documents insert" on public.documents for insert to authenticated
  with check (user_id = (select auth.uid()) and file_path like (select auth.uid())::text || '/%');
create policy "own documents update" on public.documents for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own documents delete" on public.documents for delete to authenticated
  using (user_id = (select auth.uid()));

-- doc_pages: owner only, and only into a document they own
create policy "own pages read" on public.doc_pages for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own pages insert" on public.doc_pages for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d where d.id = document_id and d.user_id = (select auth.uid())));
create policy "own pages delete" on public.doc_pages for delete to authenticated
  using (user_id = (select auth.uid()));

-- Users may not change who owns a document or its file path after upload
create or replace function private.lock_document_fields() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.file_path <> old.file_path or new.is_sample <> old.is_sample then
    raise exception 'These document fields cannot be changed.';
  end if;
  return new;
end $$;
create trigger documents_lock_fields before update on public.documents
  for each row execute function private.lock_document_fields();

-- Cost guard: max 15 documents per user; normal users cannot mark files as samples
create or replace function private.document_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.documents where user_id = new.user_id) >= 15 then
    raise exception 'Upload limit reached (15 documents). Delete one to add another.';
  end if;
  new.is_sample := false;
  return new;
end $$;
create trigger documents_limits before insert on public.documents
  for each row execute function private.document_limits();

-- Private file bucket: PDFs only, 10 MB max, each user has their own folder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf']);

create policy "own files read" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
