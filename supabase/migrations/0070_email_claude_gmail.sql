-- 0070: Claude-kundservice via Gmail (Claude Pro, schemalagd uppgift + Jawhara-kopplingen /api/mcp).
-- Additive only. Nothing existing is changed or removed.
--
--   email_conversations.gmail_thread_id   the Gmail thread a conversation mirrors
--   ai_reply_drafts.channel / gmail_*      drafts written by Claude in Gmail ("gmail") vs the old server AI ("api")
--   claude_runs                            one row per scheduled Claude run (start, heartbeat, result)
--   claude_thread_claims                   short lease per Gmail thread so two runs never answer the same mail
--   claude_claim_thread(...)               atomic claim (insert, or take over an expired lease)

alter table email_conversations add column if not exists gmail_thread_id text;
create unique index if not exists email_conversations_gmail_thread_idx on email_conversations (gmail_thread_id) where gmail_thread_id is not null;

alter table ai_reply_drafts add column if not exists channel text not null default 'api';
alter table ai_reply_drafts add column if not exists gmail_thread_id text;
alter table ai_reply_drafts add column if not exists gmail_message_id text;
alter table ai_reply_drafts add column if not exists owner_action text;
alter table ai_reply_drafts add column if not exists run_id uuid;
create index if not exists ai_reply_drafts_channel_idx on ai_reply_drafts (channel, status, created_at desc);

create table if not exists claude_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  finished_at timestamptz,
  -- running | completed | partial | failed | paused | locked | abandoned
  status text not null default 'running',
  threads_checked integer not null default 0,
  replied integer not null default 0,
  drafted integer not null default 0,
  skipped integer not null default 0,
  failed integer not null default 0,
  -- As reported by Claude at the end of the run (null when the run never finished).
  unanswered_remaining integer,
  stop_reason text,
  notes text,
  errors jsonb not null default '[]'::jsonb
);
create index if not exists claude_runs_started_idx on claude_runs (started_at desc);

create table if not exists claude_thread_claims (
  gmail_thread_id text primary key,
  run_id uuid not null references claude_runs(id) on delete cascade,
  gmail_message_id text not null,
  conversation_id uuid references email_conversations(id) on delete set null,
  draft_id uuid references ai_reply_drafts(id) on delete set null,
  -- A thread Claude judged not to be a customer e-mail (newsletter, spam, carrier notice). Only the
  -- message in gmail_message_id is skipped: a new message in the thread is looked at again.
  skipped boolean not null default false,
  skip_reason text,
  claimed_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- Claims a Gmail thread for one run. Returns true when this run now holds the lease: the thread was
-- free, the old lease expired, or this run already held it.
create or replace function public.claude_claim_thread(p_thread text, p_run uuid, p_message text, p_minutes integer default 30)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare got uuid;
begin
  insert into claude_thread_claims (gmail_thread_id, run_id, gmail_message_id, expires_at)
  values (p_thread, p_run, p_message, now() + make_interval(mins => p_minutes))
  on conflict (gmail_thread_id) do update
    set run_id = excluded.run_id, gmail_message_id = excluded.gmail_message_id, claimed_at = now(),
        expires_at = excluded.expires_at, draft_id = null, skipped = false, skip_reason = null
    where claude_thread_claims.expires_at < now() or claude_thread_claims.run_id = excluded.run_id
       or (claude_thread_claims.skipped and claude_thread_claims.gmail_message_id <> excluded.gmail_message_id)
  returning run_id into got;
  return coalesce(got = p_run, false);
end $$;
revoke all on function public.claude_claim_thread(text, uuid, text, integer) from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['claude_runs', 'claude_thread_claims'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "admin only" on %I', t);
    execute format('create policy "admin only" on %I for all using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;
