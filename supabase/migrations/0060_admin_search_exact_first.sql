-- 0060: sharper admin search results (functions only – no table or data changes).
--
-- 1. Typo (trigram) matches are now used only when a search has no exact match. Before, they were
--    always added, so "Love armband" returned ~200 products (every "… armband") and the products
--    list showed them all.
-- 2. Products: a typo in every word ("lov armbnd") now finds "Love armband" – each word only has
--    to resemble a word of the title.
--
-- Same signatures as 0058, so the 0059 row wrappers and the admin_search() top-bar function pick
-- the new behaviour up unchanged.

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
  -- Typo matches (score <= 300) only count when nothing matched exactly: "Love armband" lists the
  -- Love armband products, not every product that merely resembles it.
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  where h.score > 300 or not exists (select 1 from hits x(id, score, field, matched) where x.score > 300)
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
    select c.id, (200 + 100 * word_similarity(q, public.search_name(c.first_name, c.last_name)))::int, 'name',
           btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))
      from customers c where fuzzy and q <% public.search_name(c.first_name, c.last_name)
  )
  -- Typo matches (score <= 300) only count when nothing matched exactly: "Love armband" lists the
  -- Love armband products, not every product that merely resembles it.
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  where h.score > 300 or not exists (select 1 from hits x(id, score, field, matched) where x.score > 300)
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
  words text[];
begin
  perform public.admin_search_assert_allowed();
  if length(q) < 2 then return; end if;

  ql := public.search_like(q);
  words := array(select w from unnest(string_to_array(q, ' ')) w where length(w) >= 3);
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
    select p.id, (200 + 100 * word_similarity(q, public.search_fold(p.title)))::int, 'title', p.title
      from products p where fuzzy and q <% public.search_fold(p.title)
    union all
    -- a typo in every word ("lov armbnd"): each word must resemble a word of the title
    -- (short words must be closer: "lov" finds "love" but not "lotta")
    select p.id, (150 + 100 * (select avg(word_similarity(w, public.search_fold(p.title))) from unnest(words) w))::int, 'title', p.title
      from products p
      where fuzzy and array_length(words, 1) > 1
        and not exists (
          select 1 from unnest(words) w
          where word_similarity(w, public.search_fold(p.title)) < case when length(w) <= 3 then 0.7 else 0.5 end
        )
  )
  -- Typo matches (score <= 300) only count when nothing matched exactly: "Love armband" lists the
  -- Love armband products, not every product that merely resembles it.
  select distinct on (h.id) h.id, h.score, h.field, h.matched
  from hits h(id, score, field, matched)
  where h.score > 300 or not exists (select 1 from hits x(id, score, field, matched) where x.score > 300)
  order by h.id, h.score desc;
end $$;

