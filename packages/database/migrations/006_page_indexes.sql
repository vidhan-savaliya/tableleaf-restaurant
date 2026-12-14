-- Local-day totals, the live queue, reverse ticket history and account cleanup.
create index orders_by_time on orders(restaurant_id,created_at desc);
create index orders_by_number on orders(restaurant_id,number desc);
create index active_orders_by_time on orders(restaurant_id,created_at desc) where status not in ('served','cancelled');
create index chats_by_time on conversations(restaurant_id,updated_at desc);
create index sessions_member on sessions(member_id);
create index sessions_expiry on sessions(expires);
create index platform_sessions_expiry on platform_sessions(expires);
