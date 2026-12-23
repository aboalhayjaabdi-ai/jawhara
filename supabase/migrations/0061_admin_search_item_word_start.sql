-- 0061: in order search, line items whose title contains every query word as a whole word
-- ("Love armband") rank above items that only contain it inside another word ("Klöver armband").
-- Functions only – no table or data changes.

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
  wpats text[];     -- one LIKE pattern per word, anchored at a word start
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
  wpats := array(select '% ' || substr(public.search_like(w), 2) from unnest(string_to_array(q, ' ')) w where w <> '');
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
    select i.order_id, case
        when ' ' || regexp_replace(public.search_fold(i.title), '[^a-z0-9]+', ' ', 'g') like all (wpats) then 440
        else 420 end, 'item', i.title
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
