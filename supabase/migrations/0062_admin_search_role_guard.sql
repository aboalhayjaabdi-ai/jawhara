-- 0062: disabled admin accounts can no longer call the admin search RPCs directly. is_admin() is
-- true for every admin_users row, disabled ones included; middleware already turns those away
-- from /admin and /api/admin, and now /rest/v1/rpc/admin_search* does too. fulfillment_staff
-- keeps access: the order and product lists search through these functions with its session.
create or replace function public.admin_search_assert_allowed()
returns void
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return; end if;
  if not exists (select 1 from admin_users where auth_user_id = auth.uid() and not coalesce(disabled, false)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end $$;
