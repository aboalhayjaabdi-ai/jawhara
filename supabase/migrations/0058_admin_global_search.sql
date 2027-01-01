-- Admin global search: one ranked matching engine shared by the top-bar search (admin_search) and
-- the order/customer/product list pages' search fields (admin_search_*_ids).
--
-- Matches orders by order number (with/without '#', prefix letters or just the digits), customer
-- name/e-mail/phone, shipping-address name/street/postcode/city/phone, tracking number, SKU and
-- product title of the items; customers by name/e-mail/phone/address; products by title, SKU,
-- barcode, variant, handle, tags, vendor/type and every product id (ours and Shopify's). Case-
-- insensitive, partial, phone numbers in any format (+46 70-123 45 67, 0701234567, 701234567),
-- multi-word queries match each word anywhere ("anna storg" finds Anna at Storgatan), and small
-- typos in names/titles fall back to trigram similarity. Every match carries a score so exact hits
-- rank above partial ones, plus the field it matched on so the UI can say *why* a row matched.
--
-- Purely additive: an extension in the `extensions` schema, expression indexes and functions. No
-- table or row is changed.
--
-- Security: SECURITY DEFINER (so RLS isn't re-evaluated per joined row) guarded by an explicit
-- check that the caller is an admin (is_admin()) or the server's service role; anon/public can't
-- execute any of it. The app additionally calls requireAdmin() before using these.

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------- normalizers (index-safe)

-- lowercase with Swedish/European diacritics folded, so "klover" finds "Klöver" and "Ahlen" finds
-- "Åhlén": 'Rödklövervägen' -> 'rodklovervagen'
create or replace function public.search_fold(t text) returns text
language sql immutable parallel safe
as $$ select translate(lower(coalesce(t, '')), 'åäöàáâãèéêëìíîïòóôõùúûüýÿñçøæ', 'aaoaaaaeeeeiiiiooooouuuuyyncoa') $$;

-- folded alphanumerics only: '#SE-10 34' -> 'se1034', '4PX 3002' -> '4px3002'
create or replace function public.search_norm(t text) returns text
language sql immutable parallel safe
as $$ select regexp_replace(public.search_fold(t), '[^[:alnum:]]', '', 'g') $$;

-- digits only: '+46 (0)70-123 45 67' -> '4607012345 67' digits
create or replace function public.search_digits(t text) returns text
language sql immutable parallel safe
as $$ select regexp_replace(coalesce(t, ''), '\D', '', 'g') $$;

-- folded one-line address (operator concatenation, unlike concat_ws, is immutable -> indexable)
create or replace function public.search_address(company text, address1 text, address2 text, zip text, city text, country text) returns text
language sql immutable parallel safe
as $$ select public.search_fold(coalesce(company, '') || ' ' || coalesce(address1, '') || ' ' || coalesce(address2, '') || ' ' || coalesce(zip, '') || ' ' || coalesce(city, '') || ' ' || coalesce(country, '')) $$;

-- folded "first last"
create or replace function public.search_name(first_name text, last_name text) returns text
language sql immutable parallel safe
as $$ select btrim(public.search_fold(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))) $$;

revoke all on function public.search_fold(text) from public;
revoke all on function public.search_address(text, text, text, text, text, text) from public;
revoke all on function public.search_norm(text) from public;
revoke all on function public.search_digits(text) from public;
revoke all on function public.search_name(text, text) from public;
grant execute on function public.search_fold(text) to authenticated, service_role;
grant execute on function public.search_address(text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.search_norm(text) to authenticated, service_role;
grant execute on function public.search_digits(text) to authenticated, service_role;
grant execute on function public.search_name(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------- trigram indexes

create index if not exists orders_search_number_trgm on public.orders using gin (public.search_norm(order_number) extensions.gin_trgm_ops);
create index if not exists orders_search_email_trgm on public.orders using gin (public.search_fold(email) extensions.gin_trgm_ops);
create index if not exists orders_search_phone_trgm on public.orders using gin (public.search_digits(phone) extensions.gin_trgm_ops);
create index if not exists orders_shipping_address_id_idx on public.orders (shipping_address_id);
create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_lower_email_idx on public.orders (lower(email));

create index if not exists customers_search_name_trgm on public.customers using gin (public.search_name(first_name, last_name) extensions.gin_trgm_ops);
create index if not exists customers_search_email_trgm on public.customers using gin (public.search_fold(email) extensions.gin_trgm_ops);
create index if not exists customers_search_phone_trgm on public.customers using gin (public.search_digits(phone) extensions.gin_trgm_ops);
create index if not exists customers_lower_email_idx on public.customers (lower(email));

create index if not exists addresses_search_name_trgm on public.addresses using gin (public.search_name(first_name, last_name) extensions.gin_trgm_ops);
create index if not exists addresses_search_phone_trgm on public.addresses using gin (public.search_digits(phone) extensions.gin_trgm_ops);
create index if not exists addresses_search_address_trgm on public.addresses using gin (public.search_address(company, address1, address2, zip, city, country) extensions.gin_trgm_ops);
create index if not exists order_items_search_title_trgm on public.order_items using gin (public.search_fold(title) extensions.gin_trgm_ops);
create index if not exists addresses_search_zip_idx on public.addresses (public.search_norm(zip));

create index if not exists fulfillments_search_tracking_trgm on public.fulfillments using gin (public.search_norm(tracking_number) extensions.gin_trgm_ops);
create index if not exists fulfillments_order_id_idx on public.fulfillments (order_id);

create index if not exists order_items_search_sku_trgm on public.order_items using gin (public.search_fold(sku) extensions.gin_trgm_ops);

create index if not exists products_search_title_trgm on public.products using gin (public.search_fold(title) extensions.gin_trgm_ops);
create index if not exists product_variants_search_sku_trgm on public.product_variants using gin (public.search_fold(sku) extensions.gin_trgm_ops);

-- ---------------------------------------------------------------- guard + query parsing

create or replace function public.admin_search_assert_allowed() returns void
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not (public.is_admin() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end $$;

-- LIKE pattern for a literal fragment: '%frag%' with %, _ and \ escaped.
create or replace function public.search_like(t text) returns text
language sql immutable parallel safe
as $$ select '%' || replace(replace(replace(coalesce(t, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%' $$;

-- National part of a phone number typed in any format, or null when it is too short to be a phone
-- query: '+46 70 123' / '0046 70123' / '070-123' -> '70123'.
create or replace function public.search_phone_core(q text) returns text
language sql immutable parallel safe
as $$
  with d as (select public.search_digits(q) as digits)
  select case
    when length(core) >= 5 then core
    else null
  end
  from (
    select case
      when digits like '0046%' then substr(digits, 5)
      when digits like '46%' and length(digits) >= 11 then substr(digits, 3)
      when digits like '0%' then substr(digits, 2)
      else digits
    end as core
    from d
  ) x
  -- only queries that are essentially a phone number (digits, spaces, + - ( ) .)
  where q ~ '^[\s\d+()./-]+$'
$$;

revoke all on function public.admin_search_assert_allowed() from public;
revoke all on function public.search_like(text) from public;
revoke all on function public.search_phone_core(text) from public;
grant execute on function public.admin_search_assert_allowed() to authenticated, service_role;
grant execute on function public.search_like(text) to authenticated, service_role;
grant execute on function public.search_phone_core(text) to authenticated, service_role;

-- ---------------------------------------------------------------- orders

create or replace function public.admin_search_order_matches(p_q text)
returns table (order_id uuid, score int, field text, matched text)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
#variable_conflict use_variable
declare
  q text := public.search_fold(btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g')));
  qn text;          -- alphanumerics only
  qd text;          -- digits only
  v_phone text;     -- national phone part, or null
  pats text[];      -- one LIKE pattern per word
  lp text;          -- LIKE pattern of the longest word (the indexable one)
  ql text;          -- LIKE pattern for the whole query
  fuzzy boolean;
begin
  perform public.admin_search_assert_allowed();
  if length(q) < 2 then return; end if;

  qn := public.search_norm(q);
  qd := public.search_digits(q);
  v_phone := public.search_phone_core(q);
  ql := public.search_like(q);
  pats := array(select public.search_like(w) from unnest(string_to_array(q, ' ')) w where w <> '');
  lp := (select public.search_like(w) from unnest(string_to_array(q, ' ')) w order by length(w) desc limit 1);
  fuzzy := length(q) >= 4 and q !~ '\d';

  return query
  with addr_hits as (
    -- each branch is a single indexable predicate (trigram/btree), then all words must match
    select a.id as address_id, a.order_id,
           case when public.search_name(a.first_name, a.last_name) = q then 800 else 740 end as score, 'address_name' as field,
           btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, '')) as matched
      from addresses a
      where public.search_name(a.first_name, a.last_name) like lp and public.search_name(a.first_name, a.last_name) like all (pats)
    union all
    select a.id, a.order_id, 840, 'phone', a.phone
      from addresses a where v_phone is not null and public.search_digits(a.phone) like '%' || v_phone || '%'
    union all
    select a.id, a.order_id, 680, 'zip', concat_ws(' ', a.zip, a.city)
      from addresses a where length(qn) >= 3 and qn ~ '^\d+$' and public.search_norm(a.zip) = qn
    union all
    select a.id, a.order_id, 560, 'address', concat_ws(', ', a.address1, nullif(concat_ws(' ', a.zip, a.city), ''))
      from addresses a
      where public.search_address(a.company, a.address1, a.address2, a.zip, a.city, a.country) like lp
        and public.search_address(a.company, a.address1, a.address2, a.zip, a.city, a.country) like all (pats)
  ),
  hits as (
    -- order number: '#SE103439', 'SE103439', 'se-103439' and '103439' all find it
    select o.id, case
        when public.search_norm(o.order_number) = qn then 1000
        when qd <> '' and qd = qn and public.search_digits(o.order_number) = qd then 980
        when public.search_norm(o.order_number) like qn || '%' then 900
        else 700 end, 'order_number', o.order_number
      from orders o
      where length(qn) >= 2 and qn ~ '\d' and public.search_norm(o.order_number) like '%' || qn || '%'
    union all
    -- order e-mail
    select o.id, case when public.search_fold(o.email) = q then 860 else 620 end, 'email', o.email
      from orders o where length(q) >= 3 and public.search_fold(o.email) like ql
    union all
    -- order phone
    select o.id, 840, 'phone', o.phone
      from orders o where v_phone is not null and public.search_digits(o.phone) like '%' || v_phone || '%'
    union all
    -- linked customer: name / e-mail / phone (by customer_id, and guest orders by e-mail)
    select o.id, case when public.search_name(c.first_name, c.last_name) = q then 820 else 760 end, 'customer',
           btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c join orders o on o.customer_id = c.id
      where public.search_name(c.first_name, c.last_name) like lp and public.search_name(c.first_name, c.last_name) like all (pats)
    union all
    select o.id, case when public.search_name(c.first_name, c.last_name) = q then 820 else 760 end, 'customer',
           btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c join orders o on o.customer_id is null and lower(o.email) = lower(c.email)
      where c.email is not null and public.search_name(c.first_name, c.last_name) like lp and public.search_name(c.first_name, c.last_name) like all (pats)
    union all
    select o.id, 840, 'phone', c.phone
      from customers c join orders o on o.customer_id = c.id or (o.customer_id is null and lower(o.email) = lower(c.email))
      where v_phone is not null and public.search_digits(c.phone) like '%' || v_phone || '%'
    union all
    -- shipping address (via orders.shipping_address_id and addresses.order_id): the addresses are
    -- filtered first, then mapped to their orders, so this never scans orders x addresses.
    select o.id, ah.score, ah.field, ah.matched from addr_hits ah join orders o on o.shipping_address_id = ah.address_id
    union all
    select ah.order_id, ah.score, ah.field, ah.matched from addr_hits ah where ah.order_id is not null
    union all
    -- tracking number
    select f.order_id, case when public.search_norm(f.tracking_number) = qn then 960 else 880 end, 'tracking',
           concat_ws(' · ', f.tracking_company, f.tracking_number)
      from fulfillments f
      where length(qn) >= 4 and public.search_norm(f.tracking_number) like '%' || qn || '%'
    union all
    -- item SKU / product title
    select i.order_id, case when public.search_fold(i.sku) = q then 640 else 520 end, 'sku', i.sku
      from order_items i where length(q) >= 3 and public.search_fold(i.sku) like ql
    union all
    select i.order_id, 420, 'item', i.title
      from order_items i where length(q) >= 3 and public.search_fold(i.title) like lp and public.search_fold(i.title) like all (pats)
    union all
    -- small typos in customer / recipient names ("Svenson" -> "Svensson")
    select o.id, (200 + 100 * word_similarity(q, public.search_name(c.first_name, c.last_name)))::int, 'customer',
           btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c join orders o on o.customer_id = c.id
      where fuzzy and q <% public.search_name(c.first_name, c.last_name)
    union all
    select o.id, (200 + 100 * word_similarity(q, public.search_name(a.first_name, a.last_name)))::int, 'address_name',
           btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, ''))
      from addresses a join orders o on o.shipping_address_id = a.id
      where fuzzy and q <% public.search_name(a.first_name, a.last_name)
  )
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  order by h.id, h.score desc;
end $$;

-- ---------------------------------------------------------------- customers

create or replace function public.admin_search_customer_matches(p_q text)
returns table (customer_id uuid, score int, field text, matched text)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
#variable_conflict use_variable
declare
  q text := public.search_fold(btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g')));
  qn text;
  v_phone text;
  pats text[];
  lp text;
  ql text;
  fuzzy boolean;
begin
  perform public.admin_search_assert_allowed();
  if length(q) < 2 then return; end if;

  qn := public.search_norm(q);
  v_phone := public.search_phone_core(q);
  ql := public.search_like(q);
  pats := array(select public.search_like(w) from unnest(string_to_array(q, ' ')) w where w <> '');
  lp := (select public.search_like(w) from unnest(string_to_array(q, ' ')) w order by length(w) desc limit 1);
  fuzzy := length(q) >= 4 and q !~ '\d';

  return query
  with hits as (
    select c.id, case
        when public.search_name(c.first_name, c.last_name) = q then 1000
        when public.search_name(c.first_name, c.last_name) like public.search_like(q) then 900
        else 820 end, 'name', btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c where public.search_name(c.first_name, c.last_name) like lp and public.search_name(c.first_name, c.last_name) like all (pats)
    union all
    select c.id, case when public.search_fold(c.email) = q then 980 else 760 end, 'email', c.email
      from customers c where length(q) >= 3 and public.search_fold(c.email) like ql
    union all
    select c.id, 950, 'phone', c.phone
      from customers c where v_phone is not null and public.search_digits(c.phone) like '%' || v_phone || '%'
    union all
    select a.customer_id, 900, 'phone', a.phone
      from addresses a where a.customer_id is not null and v_phone is not null and public.search_digits(a.phone) like '%' || v_phone || '%'
    union all
    select a.customer_id, 700, 'zip', concat_ws(' ', a.zip, a.city)
      from addresses a where a.customer_id is not null and length(qn) >= 3 and qn ~ '^\d+$' and public.search_norm(a.zip) = qn
    union all
    select a.customer_id, 600, 'address', concat_ws(', ', a.address1, nullif(concat_ws(' ', a.zip, a.city), ''))
      from addresses a
      where a.customer_id is not null
        and public.search_address(a.company, a.address1, a.address2, a.zip, a.city, a.country) like lp
        and public.search_address(a.company, a.address1, a.address2, a.zip, a.city, a.country) like all (pats)
    union all
    select c.id, (250 + 100 * word_similarity(q, public.search_name(c.first_name, c.last_name)))::int, 'name',
           btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c where fuzzy and q <% public.search_name(c.first_name, c.last_name)
  )
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  order by h.id, h.score desc;
end $$;

-- ---------------------------------------------------------------- products

create or replace function public.admin_search_product_matches(p_q text)
returns table (product_id uuid, score int, field text, matched text)
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
#variable_conflict use_variable
declare
  raw text := btrim(coalesce(p_q, ''));
  q text := public.search_fold(btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g')));
  pats text[];
  lp text;
  ql text;
  fuzzy boolean;
begin
  perform public.admin_search_assert_allowed();
  if length(q) < 2 then return; end if;

  ql := public.search_like(q);
  pats := array(select public.search_like(w) from unnest(string_to_array(q, ' ')) w where w <> '');
  lp := (select public.search_like(w) from unnest(string_to_array(q, ' ')) w order by length(w) desc limit 1);
  fuzzy := length(q) >= 4;

  return query
  with hits as (
    -- any product id: ours (uuid), Shopify numeric id or GID, in any of the store columns
    select p.id, 1000, 'id', raw
      from products p
      where length(raw) >= 6 and (
        p.id::text = q
        or p.shopify_id = raw
        or raw in (p.shopify_product_id, p.new_shopify_product_id, p.store3_shopify_product_id)
        or p.shopify_product_id like '%/' || raw
        or p.new_shopify_product_id like '%/' || raw
        or p.store3_shopify_product_id like '%/' || raw
      )
    union all
    select p.id, case
        when public.search_fold(p.title) = q then 990
        when public.search_fold(p.title) like q || '%' then 920
        when public.search_fold(p.title) like ql then 860
        else 800 end, 'title', p.title
      from products p where public.search_fold(p.title) like lp and public.search_fold(p.title) like all (pats)
    union all
    select v.product_id, case when public.search_fold(v.sku) = q then 970 else 780 end, 'sku',
           concat_ws(' · ', v.sku, nullif(v.title, 'Default Title'))
      from product_variants v where length(q) >= 2 and public.search_fold(v.sku) like ql
    union all
    select v.product_id, 960, 'barcode', v.barcode
      from product_variants v where length(q) >= 4 and public.search_fold(v.barcode) = q
    union all
    select v.product_id, 960, 'id', concat_ws(' · ', 'Variant', nullif(v.title, 'Default Title'))
      from product_variants v
      where length(raw) >= 6 and (v.id::text = q or v.shopify_id = raw or raw in (v.shopify_variant_id, v.new_shopify_variant_id, v.store3_shopify_variant_id)
        or v.shopify_variant_id like '%/' || raw or v.new_shopify_variant_id like '%/' || raw or v.store3_shopify_variant_id like '%/' || raw)
    union all
    -- "halsband 45 cm": title words + variant words together
    select v.product_id, 620, 'variant', concat_ws(' · ', p.title, v.title)
      from product_variants v join products p on p.id = v.product_id
      where v.title <> 'Default Title'
        and public.search_fold(concat_ws(' ', p.title, v.title, v.option1, v.option2, v.option3)) like all (pats)
        and not (public.search_fold(p.title) like all (pats))
    union all
    select p.id, 600, 'handle', p.handle
      from products p where length(q) >= 3 and p.handle like '%' || replace(q, ' ', '-') || '%'
    union all
    select p.id, 450, 'tag', array_to_string(p.tags, ', ')
      from products p where public.search_fold(array_to_string(p.tags, ' ')) like all (pats)
    union all
    select p.id, 350, 'type', concat_ws(' · ', p.product_type, p.vendor)
      from products p where public.search_fold(concat_ws(' ', p.product_type, p.vendor)) like all (pats)
    union all
    select p.id, (250 + 100 * word_similarity(q, public.search_fold(p.title)))::int, 'title', p.title
      from products p where fuzzy and q <% public.search_fold(p.title)
  )
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  order by h.id, h.score desc;
end $$;

-- ---------------------------------------------------------------- list-page helpers

-- Matching ids for the order/customer/product list pages' own search field, so "Sök" there finds
-- exactly what the top-bar search finds. Returned as a plain uuid[] the page then filters with.
create or replace function public.admin_search_order_ids(p_q text) returns uuid[]
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce(array_agg(order_id), '{}') from public.admin_search_order_matches(p_q) $$;

create or replace function public.admin_search_customer_ids(p_q text) returns uuid[]
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce(array_agg(customer_id), '{}') from public.admin_search_customer_matches(p_q) $$;

create or replace function public.admin_search_product_ids(p_q text) returns uuid[]
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce(array_agg(product_id), '{}') from public.admin_search_product_matches(p_q) $$;

-- ---------------------------------------------------------------- top-bar search

create or replace function public.admin_search(p_q text, p_limit int default 6)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare
  lim int := least(greatest(coalesce(p_limit, 6), 1), 25);
  result jsonb;
begin
  perform public.admin_search_assert_allowed();
  if length(btrim(coalesce(p_q, ''))) < 2 then
    return jsonb_build_object('orders', '[]'::jsonb, 'customers', '[]'::jsonb, 'products', '[]'::jsonb,
                              'orders_total', 0, 'customers_total', 0, 'products_total', 0);
  end if;

  with om as (
    select m.*, o.created_at from public.admin_search_order_matches(p_q) m
    join orders o on o.id = m.order_id
    where o.hidden_at is null
  ),
  cm as (select * from public.admin_search_customer_matches(p_q)),
  pm as (select * from public.admin_search_product_matches(p_q)),
  top_orders as (
    select om.* from om order by om.score desc, om.created_at desc limit lim
  ),
  top_customers as (
    select cm.* from cm
    join customers c on c.id = cm.customer_id
    order by cm.score desc, c.created_at desc limit lim
  ),
  top_products as (
    select pm.* from pm
    join products p on p.id = pm.product_id
    order by pm.score desc, (p.status = 'active') desc, p.title limit lim
  )
  select jsonb_build_object(
    'orders_total', (select count(*) from om),
    'customers_total', (select count(*) from cm),
    'products_total', (select count(*) from pm),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'order_number', o.order_number,
          'created_at', o.created_at,
          'total_price', o.total_price,
          'currency_code', o.currency_code,
          'financial_status', o.financial_status,
          'fulfillment_status', o.fulfillment_status,
          'cancelled_at', o.cancelled_at,
          'is_test_order', coalesce(o.is_test_order, false),
          'customer_name', coalesce(
             nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), ''),
             nullif(btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, '')), '')),
          'email', o.email,
          'field', t.field,
          'matched', t.matched
        ) order by t.score desc, o.created_at desc)
      from top_orders t
      join orders o on o.id = t.order_id
      left join customers c on c.id = o.customer_id
      left join addresses a on a.id = o.shipping_address_id
    ), '[]'::jsonb),
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'first_name', c.first_name,
          'last_name', c.last_name,
          'email', c.email,
          'phone', c.phone,
          'orders_count', (select count(*) from orders o2 where o2.hidden_at is null and (o2.customer_id = c.id or (o2.customer_id is null and c.email is not null and lower(o2.email) = lower(c.email)))),
          'field', t.field,
          'matched', t.matched
        ) order by t.score desc, c.created_at desc)
      from top_customers t
      join customers c on c.id = t.customer_id
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'title', p.title,
          'handle', p.handle,
          'status', p.status,
          'image_path', (select m.storage_path from media m where m.product_id = p.id order by m.position nulls last limit 1),
          'variant_count', (select count(*) from product_variants v where v.product_id = p.id),
          'inventory', (select coalesce(sum(v.inventory_quantity), 0) from product_variants v where v.product_id = p.id),
          'min_price', (select min(v.price) from product_variants v where v.product_id = p.id),
          'field', t.field,
          'matched', t.matched
        ) order by t.score desc, (p.status = 'active') desc, p.title)
      from top_products t
      join products p on p.id = t.product_id
    ), '[]'::jsonb)
  ) into result;

  return result;
end $$;

revoke all on function public.admin_search_order_matches(text) from public, anon;
revoke all on function public.admin_search_customer_matches(text) from public, anon;
revoke all on function public.admin_search_product_matches(text) from public, anon;
revoke all on function public.admin_search_order_ids(text) from public, anon;
revoke all on function public.admin_search_customer_ids(text) from public, anon;
revoke all on function public.admin_search_product_ids(text) from public, anon;
revoke all on function public.admin_search(text, int) from public, anon;

grant execute on function public.admin_search_order_matches(text) to authenticated, service_role;
grant execute on function public.admin_search_customer_matches(text) to authenticated, service_role;
grant execute on function public.admin_search_product_matches(text) to authenticated, service_role;
grant execute on function public.admin_search_order_ids(text) to authenticated, service_role;
grant execute on function public.admin_search_customer_ids(text) to authenticated, service_role;
grant execute on function public.admin_search_product_ids(text) to authenticated, service_role;
grant execute on function public.admin_search(text, int) to authenticated, service_role;

-- Supabase's default privileges grant EXECUTE on new public functions to anon/authenticated
-- directly (not via PUBLIC), so the revokes above don't cover them: close anon explicitly, and pin
-- every helper's search_path (security advisor: function_search_path_mutable).
revoke all on function public.admin_search_assert_allowed() from anon;
revoke all on function public.search_fold(text) from anon;
revoke all on function public.search_norm(text) from anon;
revoke all on function public.search_digits(text) from anon;
revoke all on function public.search_name(text, text) from anon;
revoke all on function public.search_address(text, text, text, text, text, text) from anon;
revoke all on function public.search_like(text) from anon;
revoke all on function public.search_phone_core(text) from anon;
alter function public.search_fold(text) set search_path = pg_catalog, pg_temp;
alter function public.search_norm(text) set search_path = pg_catalog, pg_temp;
alter function public.search_digits(text) set search_path = pg_catalog, pg_temp;
alter function public.search_name(text, text) set search_path = pg_catalog, pg_temp;
alter function public.search_address(text, text, text, text, text, text) set search_path = pg_catalog, pg_temp;
alter function public.search_like(text) set search_path = pg_catalog, pg_temp;
alter function public.search_phone_core(text) set search_path = pg_catalog, pg_temp;
