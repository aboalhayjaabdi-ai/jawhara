-- How the order was found when the customer wrote from another address than the one on the order
-- (order number, phone, name, typo in the address ...). Null when the sender's own address placed it.
alter table public.email_conversations add column if not exists order_match text;
