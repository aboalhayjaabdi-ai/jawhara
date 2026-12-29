-- Only the owner's full admins ("admin") may read or write anything with their own browser
-- session. Every other role (fulfillment_staff, staff) used to pass is_admin() too, which let a
-- signed-in staff member read order totals, payments, refunds, purchase prices and ad spend
-- straight from the database API, around the admin UI. Their pages (orders, products, the
-- navigation badge) now read through the server (service role), which strips prices and totals
-- (owner 2026-12-29: staff see orders and products, never any sales figures).

-- Every admin must still read their own admin_users row: middleware and requireAdmin() look up
-- the role with the user's own session.
drop policy if exists "own row" on admin_users;
create policy "own row" on admin_users for select using (auth_user_id = auth.uid());

create or replace function is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from admin_users
    where auth_user_id = auth.uid() and role = 'admin' and coalesce(disabled, false) = false
  );
$$;
