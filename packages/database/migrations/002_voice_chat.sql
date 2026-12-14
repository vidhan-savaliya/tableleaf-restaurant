-- Keep older order sources readable when upgrading a running restaurant.
alter table orders drop constraint orders_source_check;
alter table orders add constraint orders_source_check
  check (source in ('qr','staff','chat','voice','phone'));
alter table migrations enable row level security;
