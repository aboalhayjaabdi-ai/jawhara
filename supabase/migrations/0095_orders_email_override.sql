-- Rättad e-postadress på en order (kunden skrev fel i kassan).
--
-- Ordersynken från Shopify skriver alltid Shopifys adress till orders.email. Står en rättad adress i
-- email_override lägger den här regeln tillbaka den vid varje insert och update, så alla mejl som
-- läser orders.email (skickat, levererat, recension, automationer, kundservicen) går till rätt adress
-- utan att Shopify, webhooks eller synken ändras. Tomt email_override = som förut.

alter table public.orders add column if not exists email_override text;

comment on column public.orders.email_override is
  'Rättad e-postadress (stavfel i kassan). Går före Shopifys adress: triggern orders_apply_email_override skriver den till email.';

create or replace function public.orders_apply_email_override()
returns trigger
language plpgsql
as $$
begin
  if nullif(btrim(new.email_override), '') is not null then
    new.email := lower(btrim(new.email_override));
  end if;
  return new;
end;
$$;

drop trigger if exists orders_apply_email_override on public.orders;
create trigger orders_apply_email_override
  before insert or update on public.orders
  for each row execute function public.orders_apply_email_override();

-- Order #9010399: kunden skrev m-a-@hotmail.no i kassan, rätt adress är m-a-z@hotmail.no.
update public.orders
set email_override = 'm-a-z@hotmail.no'
where id = 'fe252398-3cd2-4100-b251-6f5ce287eafc';
