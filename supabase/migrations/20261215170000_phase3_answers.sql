-- Applied to project lahxraaasklyloqexktu as migration phase3_answers.
-- Phase 3: every question and answer is saved per user. The same table counts each
-- user's questions per day (the daily limit), so users can read and add their own rows
-- but can never edit or delete them (otherwise they could erase their count).
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question text not null check (char_length(question) between 2 and 500),
  answer text check (answer is null or char_length(answer) <= 8000),
  status text not null check (status in ('answered', 'not_found', 'error')),
  citations jsonb not null default '[]'::jsonb,
  provider text,
  model text,
  input_tokens int check (input_tokens is null or input_tokens >= 0),
  output_tokens int check (output_tokens is null or output_tokens >= 0),
  latency_ms int check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now()
);
create index answers_user_created_idx on public.answers (user_id, created_at desc);

alter table public.answers enable row level security;

create policy "answers: read own" on public.answers
  for select to authenticated using (user_id = (select auth.uid()));
create policy "answers: add own" on public.answers
  for insert to authenticated with check (user_id = (select auth.uid()));

revoke all on public.answers from anon, authenticated;
grant select, insert on public.answers to authenticated;
