-- Admin list pages (orders, customers, products) use the same search engine as the top-bar
-- search (0058). These row-returning wrappers let PostgREST chain the list's own filters,
-- ordering, pagination, embedded relations and exact count onto the search result:
--   supabase.rpc('admin_search_orders', { p_q }, { count: 'exact' }).select('..., customers(...)')
--
-- SECURITY INVOKER on purpose: the *_matches functions assert the caller is an admin (or the
-- service role) and only return ids; the rows themselves are read with the caller's own RLS.
-- Fuzzy (typo) hits score below 300; they are only kept when nothing matched exactly, so a list
-- search for "anna" isn't padded with every "hanna".

create or replace function public.admin_search_orders(p_q text)
returns setof public.orders
language sql stable
set search_path = public, pg_temp
as $$
  with m as (select order_id, score from public.admin_search_order_matches(p_q)),
       keep as (select order_id from m where score >= 300 or not exists (select 1 from m where score >= 300))
  select o.* from public.orders o where o.id in (select order_id from keep)
$$;

create or replace function public.admin_search_customers(p_q text)
returns setof public.customers
language sql stable
set search_path = public, pg_temp
as $$
  with m as (select customer_id, score from public.admin_search_customer_matches(p_q)),
       keep as (select customer_id from m where score >= 300 or not exists (select 1 from m where score >= 300))
  select c.* from public.customers c where c.id in (select customer_id from keep)
$$;

create or replace function public.admin_search_products(p_q text)
returns setof public.products
language sql stable
set search_path = public, pg_temp
as $$
  with m as (select product_id, score from public.admin_search_product_matches(p_q)),
       keep as (select product_id from m where score >= 300 or not exists (select 1 from m where score >= 300))
  select p.* from public.products p where p.id in (select product_id from keep)
$$;

revoke all on function public.admin_search_orders(text) from public, anon;
revoke all on function public.admin_search_customers(text) from public, anon;
revoke all on function public.admin_search_products(text) from public, anon;
grant execute on function public.admin_search_orders(text) to authenticated, service_role;
grant execute on function public.admin_search_customers(text) to authenticated, service_role;
grant execute on function public.admin_search_products(text) to authenticated, service_role;
