-- E-post: separate estimated (before the call) and actual (from the API's usage) AI cost.
alter table ai_usage_log add column if not exists estimated_cost_usd numeric not null default 0;
alter table ai_reply_drafts add column if not exists estimated_cost_usd numeric not null default 0;
alter table ai_reply_drafts add column if not exists rewrite_count integer not null default 0;
create index if not exists ai_usage_log_conv_idx on ai_usage_log (conversation_id);
