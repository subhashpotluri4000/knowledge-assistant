-- Phase 5: evaluation runs.
-- 1) answers.is_eval marks questions asked by the eval runner. They have their own daily limit
--    and do not show up in the chat history or use up the user's normal daily questions.
-- 2) eval_runs stores each finished run (score, cost, time, one line per question) per user.
--    Users can read and add their own runs; they can never edit or delete them.
alter table public.answers add column is_eval boolean not null default false;
create index answers_user_eval_created_idx on public.answers (user_id, is_eval, created_at desc);

create table public.eval_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  provider text check (provider is null or char_length(provider) <= 40),
  model text check (model is null or char_length(model) <= 120),
  total int not null check (total between 1 and 100),
  passed int not null check (passed >= 0),
  failed int not null check (failed >= 0),
  errors int not null check (errors >= 0),
  avg_ms int check (avg_ms is null or avg_ms >= 0),
  total_cost_usd numeric(12,6) check (total_cost_usd is null or total_cost_usd >= 0),
  results jsonb not null check (
    jsonb_typeof(results) = 'array' and jsonb_array_length(results) <= 100 and octet_length(results::text) <= 150000),
  constraint eval_runs_counts_add_up check (passed + failed + errors = total)
);
create index eval_runs_user_created_idx on public.eval_runs (user_id, created_at desc);

alter table public.eval_runs enable row level security;
create policy "eval_runs: read own" on public.eval_runs
  for select to authenticated using (user_id = (select auth.uid()));
create policy "eval_runs: add own" on public.eval_runs
  for insert to authenticated with check (user_id = (select auth.uid()));

revoke all on public.eval_runs from anon, authenticated;
grant select, insert on public.eval_runs to authenticated;
