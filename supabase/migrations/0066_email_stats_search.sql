-- E-post: statistics and ranked search, computed in the database (one round trip, no row limits).

create or replace function public.email_overview_stats(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql stable set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'sent', (select count(*) from email_messages where direction = 'outbound' and not is_test and status in ('sent','delivered','delivery_delayed','bounced','complained') and created_at >= p_from and created_at < p_to),
    'delivered', (select count(*) from email_messages where direction = 'outbound' and not is_test and status = 'delivered' and created_at >= p_from and created_at < p_to),
    'bounced', (select count(*) from email_messages where direction = 'outbound' and status = 'bounced' and created_at >= p_from and created_at < p_to),
    'complained', (select count(*) from email_messages where direction = 'outbound' and status = 'complained' and created_at >= p_from and created_at < p_to),
    'failed', (select count(*) from email_messages where direction = 'outbound' and status = 'failed' and created_at >= p_from and created_at < p_to),
    'test_blocked', (select count(*) from email_messages where direction = 'outbound' and status = 'test_blocked' and created_at >= p_from and created_at < p_to),
    'opened', (select count(*) from email_messages where direction = 'outbound' and not is_test and opened_at is not null and created_at >= p_from and created_at < p_to),
    'clicked', (select count(*) from email_messages where direction = 'outbound' and not is_test and clicked_at is not null and created_at >= p_from and created_at < p_to),
    'marketing_sent', (select count(*) from email_messages where direction = 'outbound' and is_marketing and not is_test and status in ('sent','delivered','delivery_delayed') and created_at >= p_from and created_at < p_to),
    'inbound', (select count(*) from email_messages where direction = 'inbound' and not is_auto_reply and created_at >= p_from and created_at < p_to),
    'conversations_new', (select count(*) from email_conversations where created_at >= p_from and created_at < p_to),
    'replies_manual', (select count(*) from email_messages where direction = 'outbound' and sent_by = 'manual' and template_key = 'support_reply' and created_at >= p_from and created_at < p_to),
    'replies_ai_approved', (select count(*) from ai_reply_drafts where status = 'sent' and decided_at >= p_from and decided_at < p_to),
    'replies_ai_auto', (select count(*) from ai_reply_drafts where status = 'auto_sent' and decided_at >= p_from and decided_at < p_to),
    'drafts_rejected', (select count(*) from ai_reply_drafts where status = 'rejected' and decided_at >= p_from and decided_at < p_to),
    'ai_cost', (select coalesce(sum(cost_usd), 0) from ai_usage_log where created_at >= p_from and created_at < p_to),
    'ai_estimated', (select coalesce(sum(estimated_cost_usd), 0) from ai_usage_log where created_at >= p_from and created_at < p_to),
    'ai_calls', (select count(*) from ai_usage_log where created_at >= p_from and created_at < p_to),
    'carts_abandoned', (select count(*) from abandoned_checkouts where abandoned_at >= p_from and abandoned_at < p_to),
    'carts_reminded', (select count(*) from abandoned_checkouts where reminder1_sent_at >= p_from and reminder1_sent_at < p_to),
    'carts_recovered', (select count(*) from abandoned_checkouts where recovered_at >= p_from and recovered_at < p_to and attributed_reminder is not null),
    'recovered_revenue', (select coalesce(sum(recovered_revenue), 0) from abandoned_checkouts where recovered_at >= p_from and recovered_at < p_to and attributed_reminder is not null),
    'unsubscribes', (select count(*) from email_suppressions where created_at >= p_from and created_at < p_to),
    'median_first_response_minutes', (
      select percentile_cont(0.5) within group (order by extract(epoch from (first_response_at - created_at)) / 60)
      from email_conversations where first_response_at is not null and created_at >= p_from and created_at < p_to
    ),
    'open_conversations', (select count(*) from email_conversations where status <> 'closed' and archived_at is null),
    'unread_conversations', (select count(*) from email_conversations where not is_read and archived_at is null),
    'pending_drafts', (select count(*) from ai_reply_drafts where status = 'pending_approval'),
    'failed_jobs', (select count(*) from email_jobs where status = 'failed' and updated_at >= now() - interval '7 days'),
    'pending_jobs', (select count(*) from email_jobs where status in ('pending', 'processing'))
  );
$$;

create or replace function public.email_automation_stats(p_from timestamptz, p_to timestamptz)
returns table (automation_key text, sent bigint, delivered bigint, bounced bigint, failed bigint, opened bigint, clicked bigint, test_blocked bigint, last_at timestamptz)
language sql stable set search_path = public, pg_temp
as $$
  select m.automation_key,
         count(*) filter (where m.status in ('sent','delivered','delivery_delayed','bounced','complained') and not m.is_test),
         count(*) filter (where m.status = 'delivered'),
         count(*) filter (where m.status in ('bounced','complained')),
         count(*) filter (where m.status = 'failed'),
         count(*) filter (where m.opened_at is not null and not m.is_test),
         count(*) filter (where m.clicked_at is not null and not m.is_test),
         count(*) filter (where m.status = 'test_blocked' or m.is_test),
         max(m.created_at)
  from email_messages m
  where m.direction = 'outbound' and m.automation_key is not null and m.created_at >= p_from and m.created_at < p_to
  group by m.automation_key;
$$;

-- Ranked inbox search: exact address/order matches first, then trigram similarity, then recency.
-- Matches the conversation's own search text or the text of any of its messages.
create or replace function public.email_search_conversations(p_q text, p_limit integer default 50, p_offset integer default 0, p_include_archived boolean default false)
returns setof email_conversations
language sql stable set search_path = public, extensions, pg_temp
as $$
  with hits as (
    select c.id from email_conversations c where c.search_text ilike '%' || p_q || '%'
    union
    select m.conversation_id from email_messages m where m.conversation_id is not null and m.search_text ilike '%' || p_q || '%'
  )
  select c.* from email_conversations c
  join hits h on h.id = c.id
  where p_include_archived or c.archived_at is null
  order by (lower(c.customer_email) = p_q) desc,
           similarity(c.search_text, p_q) desc,
           c.last_message_at desc
  limit p_limit offset p_offset;
$$;

revoke all on function public.email_overview_stats(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.email_automation_stats(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.email_search_conversations(text, integer, integer, boolean) from public, anon, authenticated;
