-- 0064: E-postsystemet, del 2. Additive only.
--  * email_templates.key may now hold every template in lib/email/system/catalog.ts (the old check
--    only allowed the five original keys). Keys stay lower_snake_case.
--  * email_settings.inbound: inbound/threading settings.
--  * support_cases.return_id: links a customer-service return case to the warehouse return
--    (returns table, created from the order page) so the two are never parallel records.

alter table email_templates drop constraint if exists email_templates_key_check;
alter table email_templates add constraint email_templates_key_format check (key ~ '^[a-z0-9_]{2,64}$');

alter table email_settings add column if not exists inbound jsonb not null default '{}'::jsonb;

alter table support_cases add column if not exists return_id uuid references returns(id) on delete set null;
create index if not exists support_cases_conv_idx on support_cases (conversation_id);

-- Fast lookups the inbox and the AI fact-gathering use.
create index if not exists email_messages_provider_idx on email_messages (provider_id);
create index if not exists email_jobs_order_auto_idx on email_jobs (order_id, automation_key);
create index if not exists orders_email_lower_idx on orders (lower(email));
create index if not exists fulfillments_tracking_idx on fulfillments (tracking_number);
