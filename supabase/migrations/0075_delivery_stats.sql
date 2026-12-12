-- Leveransstatistik, beräknad automatiskt en gång per dygn av e-postworkern
-- (lib/email/system/delivery-stats.ts). Styr när leveransmejlen skickas och visas i admin.

create table if not exists delivery_stats (
  day date primary key,
  computed_at timestamptz not null default now(),
  data jsonb not null
);

alter table delivery_stats enable row level security;
drop policy if exists "admin only" on delivery_stats;
create policy "admin only" on delivery_stats for all using (is_admin()) with check (is_admin());
