-- Keep the original table id for order history, but free the label for reuse.
alter table dining_tables add column removed_at timestamptz;
alter table dining_tables add constraint removed_table_inactive
  check (removed_at is null or not active);
create unique index current_dining_table_label on dining_tables (restaurant_id, label)
  where removed_at is null;
alter table dining_tables drop constraint dining_tables_restaurant_id_label_key;
