-- Applied to project lahxraaasklyloqexktu as migration 20261215090523 (phase2_chunks_hybrid_search).
create table public.chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  page_number int not null check (page_number >= 1),
  chunk_index int not null check (chunk_index >= 0),
  content text not null check (char_length(content) between 1 and 2000),
  embedding extensions.vector(384) not null,
  fts tsvector generated always as (to_tsvector('english', content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, page_number, chunk_index)
);
create index chunks_user_idx on public.chunks(user_id);
create index chunks_fts_idx on public.chunks using gin (fts);
create index chunks_embedding_idx on public.chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.chunks enable row level security;
create policy "own chunks read" on public.chunks for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own chunks insert" on public.chunks for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d where d.id = document_id and d.user_id = (select auth.uid())));
create policy "own chunks update" on public.chunks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d where d.id = document_id and d.user_id = (select auth.uid())));
create policy "own chunks delete" on public.chunks for delete to authenticated
  using (user_id = (select auth.uid()));

alter table public.documents
  add column chunk_count int not null default 0 check (chunk_count >= 0),
  add column indexed_at timestamptz;

create or replace function public.hybrid_search(
  query_text text,
  query_embedding extensions.vector(384),
  match_count int default 8,
  rrf_k int default 50
)
returns table (
  chunk_id bigint, document_id uuid, title text, page_number int, chunk_index int,
  content text, keyword_rank int, semantic_rank int, similarity float, score float
)
language sql stable security invoker set search_path = ''
as $$
  with q as (
    select case when words = '' then null else pg_catalog.to_tsquery('english', words) end as tsq,
           greatest(1, least(coalesce(match_count, 8), 20)) as n
    from (
      select array_to_string(array(
        select w from regexp_split_to_table(
          lower(regexp_replace(left(coalesce(query_text, ''), 500), '[^a-zA-Z0-9]+', ' ', 'g')), '\s+') as w
        where w <> '' limit 30), ' | ') as words
    ) s
  ),
  full_text as (
    select c.id,
           row_number() over (order by pg_catalog.ts_rank_cd(c.fts, q.tsq) desc, c.id) as rank_ix
    from public.chunks c, q
    where q.tsq is not null and c.fts @@ q.tsq
    order by rank_ix
    limit (select n * 3 from q)
  ),
  semantic as (
    select c.id,
           row_number() over (order by c.embedding operator(extensions.<=>) query_embedding, c.id) as rank_ix,
           1 - (c.embedding operator(extensions.<=>) query_embedding) as sim
    from public.chunks c
    order by c.embedding operator(extensions.<=>) query_embedding
    limit (select n * 3 from q)
  )
  select c.id, c.document_id, d.title, c.page_number, c.chunk_index, c.content,
         ft.rank_ix::int, se.rank_ix::int,
         coalesce(se.sim, 1 - (c.embedding operator(extensions.<=>) query_embedding))::float,
         (coalesce(1.0 / (rrf_k + ft.rank_ix), 0.0) + coalesce(1.0 / (rrf_k + se.rank_ix), 0.0))::float as score
  from full_text ft
  full outer join semantic se on se.id = ft.id
  join public.chunks c on c.id = coalesce(ft.id, se.id)
  join public.documents d on d.id = c.document_id
  order by score desc, c.id
  limit (select n from q)
$$;

revoke all on function public.hybrid_search(text, extensions.vector, int, int) from public, anon;
grant execute on function public.hybrid_search(text, extensions.vector, int, int) to authenticated;
