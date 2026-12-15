-- Applied to project lahxraaasklyloqexktu as migration 20261215091301 (phase2_hybrid_search_weights).
drop function public.hybrid_search(text, extensions.vector, int, int);
create function public.hybrid_search(
  query_text text,
  query_embedding extensions.vector(384),
  match_count int default 8,
  keyword_weight float default 1.0,
  semantic_weight float default 1.0,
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
         (coalesce(greatest(0, least(keyword_weight, 2)) / (rrf_k + ft.rank_ix), 0.0)
          + coalesce(greatest(0, least(semantic_weight, 2)) / (rrf_k + se.rank_ix), 0.0))::float as score
  from full_text ft
  full outer join semantic se on se.id = ft.id
  join public.chunks c on c.id = coalesce(ft.id, se.id)
  join public.documents d on d.id = c.document_id
  order by score desc, c.id
  limit (select n from q)
$$;
revoke all on function public.hybrid_search(text, extensions.vector, int, float, float, int) from public, anon;
grant execute on function public.hybrid_search(text, extensions.vector, int, float, float, int) to authenticated
;
-- (The applied migration also queued 4 one-off self-test requests; they were
-- temporary measurement steps and are intentionally left out of this file.)
