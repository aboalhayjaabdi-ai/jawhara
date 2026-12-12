-- 0063: E-postsystemet (admin → E-post). Purely additive: new tables, new columns on
-- email_templates, one RPC for the send queue. Nothing that already sends email changes behaviour
-- through this migration -- the existing shipping/cancellation/reminder/review e-mails keep their
-- own code paths, and every NEW automation starts in test mode (see email_settings.test_mode).
--
-- Overview (docs/email-system.md has the full picture):
--   email_settings            one row: sender, test mode, global pause, AI + automation settings
--   email_automation_settings per-automation overrides (enabled, delay, config); the automations
--                             themselves (name, trigger, template) are defined in code
--   email_jobs                the send queue: one row per scheduled e-mail, unique idempotency key
--   email_messages            every e-mail sent or received, with status, errors and opens/clicks
--   email_events              raw delivery events from Resend webhooks
--   email_conversations       customer-service threads (the inbox)
--   email_conversation_notes  internal notes, never sent to a customer
--   ai_reply_drafts           AI suggestions awaiting approval / sent automatically
--   ai_usage_log              one row per AI call with tokens and cost
--   knowledge_base_entries    admin-editable instructions for the AI
--   abandoned_checkouts       Shopify abandoned checkouts and their reminder state
--   email_suppressions        unsubscribes, hard bounces, complaints
--   email_notifications       in-admin notifications
--   shipment_tracking_state   last seen carrier status per shipment (for delivery e-mails)
--   support_cases             returns, complaints and exchanges
--   back_in_stock_requests    explicit "notify me" requests
--   email_campaigns           marketing campaigns

-- ---------------------------------------------------------------- settings

create table if not exists email_settings (
  id smallint primary key default 1 check (id = 1),
  sender_name text not null default 'Jawhara',
  sender_address text not null default 'bestallning@jawhara.se',
  reply_to text not null default 'support@jawhara.se',
  marketing_sender_address text not null default 'nyheter@jawhara.se',
  -- Test mode: new automations never reach a customer. Due e-mails are rendered and logged as
  -- "test_blocked" (or diverted to the test recipients below when divert_to_test is on).
  test_mode boolean not null default true,
  divert_to_test boolean not null default false,
  test_recipients text[] not null default array['support@jawhara.se']::text[],
  -- Emergency stop for every automated e-mail (new and existing). Manual sends still work.
  automations_paused boolean not null default false,
  marketing_enabled boolean not null default false,
  ai jsonb not null default '{}'::jsonb,
  notifications jsonb not null default '{}'::jsonb,
  delivery jsonb not null default '{}'::jsonb,
  abandoned_cart jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users(id) on delete set null
);
insert into email_settings (id) values (1) on conflict do nothing;

create table if not exists email_automation_settings (
  key text primary key,
  enabled boolean not null,
  delay_minutes integer,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users(id) on delete set null
);

-- ---------------------------------------------------------------- templates (extend)

alter table email_templates add column if not exists category text;
alter table email_templates add column if not exists description text;
alter table email_templates add column if not exists preheader text;
alter table email_templates add column if not exists button_label text;
alter table email_templates add column if not exists image_url text;
alter table email_templates add column if not exists draft_preheader text;
alter table email_templates add column if not exists draft_button_label text;
alter table email_templates add column if not exists draft_image_url text;

-- ---------------------------------------------------------------- conversations (inbox)

create table if not exists email_conversations (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers(id) on delete set null,
  customer_email text not null,
  customer_name text,
  subject text not null default '',
  status text not null default 'open' check (status in ('open', 'pending', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  is_read boolean not null default false,
  archived_at timestamptz,
  category text,
  sentiment text,
  order_id uuid references orders(id) on delete set null,
  identity_verified boolean not null default false,
  needs_reply boolean not null default true,
  awaiting_approval boolean not null default false,
  auto_handled boolean not null default false,
  source text not null default 'email' check (source in ('email', 'contact_form', 'manual', 'outbound')),
  tags text[] not null default '{}',
  message_count integer not null default 0,
  last_message_at timestamptz not null default now(),
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  first_response_at timestamptz,
  closed_at timestamptz,
  snippet text,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists email_conversations_last_idx on email_conversations (last_message_at desc);
create index if not exists email_conversations_status_idx on email_conversations (status, archived_at, last_message_at desc);
create index if not exists email_conversations_email_idx on email_conversations (lower(customer_email));
create index if not exists email_conversations_order_idx on email_conversations (order_id);
create index if not exists email_conversations_search_trgm on email_conversations using gin (search_text extensions.gin_trgm_ops);

create table if not exists email_conversation_notes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references email_conversations(id) on delete cascade,
  body text not null,
  author_id uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists email_conversation_notes_conv_idx on email_conversation_notes (conversation_id, created_at);

-- ---------------------------------------------------------------- messages (log of every e-mail)

create table if not exists email_messages (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('outbound', 'inbound')),
  conversation_id uuid references email_conversations(id) on delete set null,
  customer_id uuid references customers(id) on delete set null,
  order_id uuid references orders(id) on delete set null,
  from_email text,
  from_name text,
  to_email text not null,
  cc text[],
  subject text not null default '',
  html text,
  text_body text,
  template_key text,
  automation_key text,
  job_id uuid,
  -- automation | manual | ai | system | test | customer
  sent_by text not null default 'system',
  admin_id uuid references admin_users(id) on delete set null,
  -- queued | sent | delivered | delivery_delayed | bounced | complained | failed | test_blocked
  -- | suppressed | received
  status text not null default 'queued',
  error text,
  provider_id text unique,
  message_id_header text,
  in_reply_to text,
  references_header text,
  attachments jsonb not null default '[]'::jsonb,
  is_test boolean not null default false,
  is_auto_reply boolean not null default false,
  is_marketing boolean not null default false,
  opened_at timestamptz,
  open_count integer not null default 0,
  clicked_at timestamptz,
  click_count integer not null default 0,
  delivered_at timestamptz,
  bounced_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  search_text text not null default ''
);
create index if not exists email_messages_created_idx on email_messages (created_at desc);
create index if not exists email_messages_conv_idx on email_messages (conversation_id, created_at);
create index if not exists email_messages_order_idx on email_messages (order_id, created_at desc);
create index if not exists email_messages_customer_idx on email_messages (customer_id, created_at desc);
create index if not exists email_messages_automation_idx on email_messages (automation_key, created_at desc);
create index if not exists email_messages_msgid_idx on email_messages (message_id_header);
create index if not exists email_messages_to_idx on email_messages (lower(to_email));
create index if not exists email_messages_search_trgm on email_messages using gin (search_text extensions.gin_trgm_ops);

create table if not exists email_events (
  id uuid primary key default gen_random_uuid(),
  svix_id text unique,
  type text not null,
  provider_id text,
  message_id uuid references email_messages(id) on delete set null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists email_events_provider_idx on email_events (provider_id);

-- ---------------------------------------------------------------- send queue

create table if not exists email_jobs (
  id uuid primary key default gen_random_uuid(),
  automation_key text not null,
  idempotency_key text not null unique,
  to_email text,
  payload jsonb not null default '{}'::jsonb,
  order_id uuid references orders(id) on delete set null,
  send_after timestamptz not null default now(),
  -- pending | processing | sent | test_blocked | skipped | failed | cancelled
  status text not null default 'pending',
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  last_error text,
  skip_reason text,
  locked_until timestamptz,
  message_id uuid references email_messages(id) on delete set null,
  created_by uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists email_jobs_due_idx on email_jobs (status, send_after) where status in ('pending', 'processing');
create index if not exists email_jobs_order_idx on email_jobs (order_id);
create index if not exists email_jobs_automation_idx on email_jobs (automation_key, created_at desc);

-- Claims up to p_limit due jobs for one worker run. SKIP LOCKED + a lease (locked_until) means two
-- overlapping runs never take the same job, and a run that crashed mid-way releases its jobs when
-- the lease runs out.
create or replace function public.email_claim_jobs(p_limit integer default 25, p_lease_seconds integer default 120)
returns setof email_jobs
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  return query
  with due as (
    select j.id from email_jobs j
    where (j.status = 'pending' or (j.status = 'processing' and j.locked_until < now()))
      and j.send_after <= now()
    order by j.send_after
    limit p_limit
    for update skip locked
  )
  update email_jobs j
     set status = 'processing', locked_until = now() + make_interval(secs => p_lease_seconds),
         attempts = j.attempts + 1, updated_at = now()
    from due where j.id = due.id
  returning j.*;
end $$;
revoke all on function public.email_claim_jobs(integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- AI

create table if not exists ai_reply_drafts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references email_conversations(id) on delete cascade,
  inbound_message_id uuid references email_messages(id) on delete set null,
  -- pending_approval | sent | auto_sent | rejected | superseded | failed | manual_only
  status text not null default 'pending_approval',
  category text,
  language text,
  sentiment text,
  confidence numeric,
  reply_text text not null default '',
  internal_summary text,
  approval_reasons text[] not null default '{}',
  missing_info text[] not null default '{}',
  identity_verified boolean not null default false,
  matched_order_id uuid references orders(id) on delete set null,
  facts jsonb,
  mode text,
  model text,
  cost_usd numeric not null default 0,
  sent_message_id uuid references email_messages(id) on delete set null,
  decided_at timestamptz,
  decided_by uuid references admin_users(id) on delete set null,
  final_text text,
  created_at timestamptz not null default now()
);
create index if not exists ai_reply_drafts_status_idx on ai_reply_drafts (status, created_at desc);
create index if not exists ai_reply_drafts_conv_idx on ai_reply_drafts (conversation_id, created_at desc);

create table if not exists ai_usage_log (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric not null default 0,
  conversation_id uuid references email_conversations(id) on delete set null,
  ok boolean not null default true,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_log_created_idx on ai_usage_log (created_at desc);

create table if not exists knowledge_base_entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text not null,
  content text not null default '',
  active boolean not null default true,
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users(id) on delete set null
);

-- ---------------------------------------------------------------- abandoned checkouts

create table if not exists abandoned_checkouts (
  id uuid primary key default gen_random_uuid(),
  shopify_store text not null,
  shopify_checkout_id text not null unique,
  email text,
  customer_name text,
  customer_id uuid references customers(id) on delete set null,
  marketing_state text,
  -- Shopify's recovery link restores the customer's own cart. Server-side only: e-mails link to
  -- /r/<token> on jawhara.se, which redirects here, so the raw link never appears in logs or HTML.
  recovery_url text,
  recovery_token text unique,
  line_items jsonb not null default '[]'::jsonb,
  total numeric not null default 0,
  currency text not null default 'SEK',
  abandoned_at timestamptz not null,
  shopify_completed_at timestamptz,
  -- tracking | scheduled | reminded_1 | reminded_2 | recovered | stopped | ineligible | expired
  status text not null default 'tracking',
  stop_reason text,
  reminder1_sent_at timestamptz,
  reminder2_sent_at timestamptz,
  recovered_order_id uuid references orders(id) on delete set null,
  recovered_revenue numeric,
  recovered_at timestamptz,
  attributed_reminder integer,
  last_clicked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists abandoned_checkouts_status_idx on abandoned_checkouts (status, abandoned_at desc);
create index if not exists abandoned_checkouts_email_idx on abandoned_checkouts (lower(email));

-- ---------------------------------------------------------------- consent / suppressions

create table if not exists email_suppressions (
  email text primary key,
  -- marketing: no marketing e-mail. all: nothing at all (hard bounce, complaint, manual block).
  scope text not null check (scope in ('marketing', 'all')),
  reason text not null,
  source text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- notifications

create table if not exists email_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  title text not null,
  body text,
  link text,
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_notifications_unread_idx on email_notifications (read_at, created_at desc);

-- ---------------------------------------------------------------- shipments

create table if not exists shipment_tracking_state (
  fulfillment_id uuid primary key references fulfillments(id) on delete cascade,
  order_id uuid references orders(id) on delete cascade,
  status text,
  sub_status text,
  last_event_at timestamptz,
  last_event_text text,
  status_changed_at timestamptz,
  pickup_ready_at timestamptz,
  pickup_location text,
  delivered_at timestamptz,
  stalled_alerted_at timestamptz,
  last_checked_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- returns / complaints

create table if not exists support_cases (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('return', 'complaint', 'exchange')),
  order_id uuid references orders(id) on delete set null,
  conversation_id uuid references email_conversations(id) on delete set null,
  customer_email text not null,
  customer_name text,
  -- requested | approved | instructions_sent | in_transit | received | inspecting | info_requested
  -- | refund_approved | refunded | partially_refunded | replacement_approved | replacement_shipped
  -- | rejected | closed
  status text not null default 'requested',
  reference text unique,
  reason text,
  items jsonb not null default '[]'::jsonb,
  return_tracking_number text,
  replacement_tracking_number text,
  replacement_carrier text,
  refund_amount numeric,
  refund_kind text,
  return_deadline date,
  instructions_sent_at timestamptz,
  received_at timestamptz,
  closed_at timestamptz,
  internal_note text,
  created_by uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_cases_status_idx on support_cases (status, created_at desc);
create index if not exists support_cases_order_idx on support_cases (order_id);

create table if not exists back_in_stock_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  variant_id uuid not null references product_variants(id) on delete cascade,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (email, variant_id)
);

-- ---------------------------------------------------------------- campaigns

create table if not exists email_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  subject text not null default '',
  preheader text,
  heading text not null default '',
  body_html text not null default '',
  button_label text,
  button_url text,
  product_ids uuid[] not null default '{}',
  discount_code text,
  segment jsonb not null default '{"type":"subscribers"}'::jsonb,
  -- draft | scheduled | sending | sent | cancelled
  status text not null default 'draft',
  scheduled_at timestamptz,
  sent_at timestamptz,
  recipient_count integer not null default 0,
  created_by uuid references admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- private attachment storage

insert into storage.buckets (id, name, public, file_size_limit)
values ('email-attachments', 'email-attachments', false, 15728640)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- RLS: admin only

do $$
declare t text;
begin
  foreach t in array array[
    'email_settings', 'email_automation_settings', 'email_conversations', 'email_conversation_notes',
    'email_messages', 'email_events', 'email_jobs', 'ai_reply_drafts', 'ai_usage_log',
    'knowledge_base_entries', 'abandoned_checkouts', 'email_suppressions', 'email_notifications',
    'shipment_tracking_state', 'support_cases', 'back_in_stock_requests', 'email_campaigns'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "admin only" on %I', t);
    execute format('create policy "admin only" on %I for all using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;
