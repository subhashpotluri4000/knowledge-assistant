-- Phase 4: business actions that wait for human approval, plus an action log.
-- Design rules:
--  * The AI can only PROPOSE (a row in "actions" with status 'pending'). Nothing exists in
--    tasks / email_drafts / tickets until the user approves, through decide_action().
--  * Users cannot UPDATE or DELETE actions, and cannot write to the log or the saved-item
--    tables at all. Only decide_action() (which checks auth.uid() itself) does that.
--  * Every step is written to action_log by the database, so the log cannot be forged.
--  * Email drafts are only SAVED. Nothing in this project can send an email.

alter table public.answers drop constraint answers_status_check;
alter table public.answers add constraint answers_status_check
  check (status in ('answered', 'not_found', 'action', 'error'));

create table public.actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  answer_id uuid references public.answers(id) on delete set null,
  kind text not null check (kind in ('task', 'email_draft', 'support_ticket')),
  title text not null check (char_length(title) between 1 and 120),
  payload jsonb not null default '{}'::jsonb check (char_length(payload::text) <= 4000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index actions_user_created_idx on public.actions (user_id, created_at desc);
create index actions_answer_idx on public.actions (answer_id);

create table public.action_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null references public.actions(id) on delete cascade,
  event text not null check (event in ('proposed', 'approved', 'rejected', 'executed')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index action_log_user_created_idx on public.action_log (user_id, created_at desc);
create index action_log_action_idx on public.action_log (action_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null unique references public.actions(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  details text not null default '' check (char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);
create table public.email_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null unique references public.actions(id) on delete cascade,
  to_address text not null default '' check (char_length(to_address) <= 200),
  subject text not null check (char_length(subject) between 1 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  created_at timestamptz not null default now()
);
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null unique references public.actions(id) on delete cascade,
  summary text not null check (char_length(summary) between 1 and 120),
  details text not null default '' check (char_length(details) <= 2000),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

alter table public.actions enable row level security;
alter table public.action_log enable row level security;
alter table public.tasks enable row level security;
alter table public.email_drafts enable row level security;
alter table public.tickets enable row level security;

create policy "actions: read own" on public.actions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "actions: propose own" on public.actions
  for insert to authenticated with check (
    user_id = (select auth.uid()) and status = 'pending' and decided_at is null
    and (answer_id is null or exists (select 1 from public.answers a where a.id = answer_id and a.user_id = (select auth.uid()))));
create policy "action_log: read own" on public.action_log
  for select to authenticated using (user_id = (select auth.uid()));
create policy "tasks: read own" on public.tasks
  for select to authenticated using (user_id = (select auth.uid()));
create policy "email_drafts: read own" on public.email_drafts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "tickets: read own" on public.tickets
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.actions, public.action_log, public.tasks, public.email_drafts, public.tickets from anon, authenticated;
grant select on public.actions, public.action_log, public.tasks, public.email_drafts, public.tickets to authenticated;
grant insert on public.actions to authenticated;

-- At most 20 waiting proposals per user (protects against floods).
create or replace function private.action_limits() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.actions where user_id = new.user_id and status = 'pending') >= 20 then
    raise exception 'Too many actions are waiting for approval. Approve or reject some first.';
  end if;
  return new;
end $$;
create trigger actions_limits before insert on public.actions
  for each row execute function private.action_limits();

-- The database itself records every proposal.
create or replace function private.log_proposed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.action_log (user_id, action_id, event, detail)
  values (new.user_id, new.id, 'proposed', jsonb_build_object('kind', new.kind, 'title', new.title));
  return new;
end $$;
create trigger actions_log_proposed after insert on public.actions
  for each row execute function private.log_proposed();
revoke all on function private.log_proposed(), private.action_limits() from public, anon, authenticated;

-- Approve or reject. The ONLY way an action changes state or runs.
create or replace function public.decide_action(p_action_id uuid, p_approve boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  a public.actions%rowtype;
  made_table text;
  made_id uuid;
  prio text;
begin
  if uid is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if p_approve is null then raise exception 'Choose approve or reject.' using errcode = '22023'; end if;
  select * into a from public.actions where id = p_action_id and user_id = uid for update;
  if not found then raise exception 'Action not found.' using errcode = 'P0002'; end if;
  if a.status <> 'pending' then raise exception 'This action was already decided.' using errcode = 'P0001'; end if;

  if p_approve then
    update public.actions set status = 'approved', decided_at = now() where id = a.id;
    insert into public.action_log (user_id, action_id, event, detail)
      values (uid, a.id, 'approved', jsonb_build_object('kind', a.kind, 'title', a.title));
    if a.kind = 'task' then
      insert into public.tasks (user_id, action_id, title, details)
        values (uid, a.id, a.title, coalesce(a.payload->>'body', '')) returning id into made_id;
      made_table := 'tasks';
    elsif a.kind = 'email_draft' then
      insert into public.email_drafts (user_id, action_id, to_address, subject, body)
        values (uid, a.id, coalesce(a.payload->>'to', ''), a.title, coalesce(a.payload->>'body', '')) returning id into made_id;
      made_table := 'email_drafts';
    else
      prio := case when a.payload->>'priority' in ('low', 'medium', 'high') then a.payload->>'priority' else 'medium' end;
      insert into public.tickets (user_id, action_id, summary, details, priority)
        values (uid, a.id, a.title, coalesce(a.payload->>'body', ''), prio) returning id into made_id;
      made_table := 'tickets';
    end if;
    insert into public.action_log (user_id, action_id, event, detail)
      values (uid, a.id, 'executed', jsonb_build_object('saved_in', made_table, 'saved_id', made_id,
        'note', case when a.kind = 'email_draft' then 'Saved as a draft. Nothing was sent.' else 'Saved.' end));
  else
    update public.actions set status = 'rejected', decided_at = now() where id = a.id;
    insert into public.action_log (user_id, action_id, event, detail)
      values (uid, a.id, 'rejected', jsonb_build_object('kind', a.kind, 'title', a.title));
  end if;

  return jsonb_build_object('id', a.id, 'status', case when p_approve then 'approved' else 'rejected' end,
    'kind', a.kind, 'saved_in', made_table, 'saved_id', made_id);
end $$;
revoke all on function public.decide_action(uuid, boolean) from public, anon;
grant execute on function public.decide_action(uuid, boolean) to authenticated;
