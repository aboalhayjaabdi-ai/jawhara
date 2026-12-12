-- Security fix (audit 2026-12-06).
--
-- 1. decrement_inventory / force_decrement_inventory are SECURITY DEFINER with no auth check of
--    their own, and were executable by the public `anon` and `authenticated` roles through
--    /rest/v1/rpc/* -- anyone holding the public anon key (shipped in the site's JavaScript) could
--    set any variant's stock to anything. The app only ever calls them with the service-role
--    client (lib/inventory/*, lib/admin/inventory-ledger.ts), so execute is limited to that role.
--    search_path is pinned too, so a SECURITY DEFINER body can never resolve a table through a
--    caller-controlled schema.
revoke execute on function public.decrement_inventory(uuid, integer, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.force_decrement_inventory(uuid, integer, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.decrement_inventory(uuid, integer, text, uuid, uuid) to service_role;
grant execute on function public.force_decrement_inventory(uuid, integer, text, uuid, uuid, text) to service_role;
alter function public.decrement_inventory(uuid, integer, text, uuid, uuid) set search_path = public;
alter function public.force_decrement_inventory(uuid, integer, text, uuid, uuid, text) set search_path = public;

-- 2. "public read" on discounts exposed every active discount CODE (RABATT20 etc.) to anyone with
--    the anon key. The storefront's anon reads only ever need active AUTOMATIC promotions
--    (lib/queries.ts isEligibleForGiftPromo/isGiftOfferActive, lib/cart-recommendations.ts); codes
--    are only ever resolved server-side with the service-role client (lib/discounts.ts).
drop policy if exists "public read" on public.discounts;
create policy "public read" on public.discounts
  for select using ((status = 'active' and kind = 'automatic') or is_admin());
