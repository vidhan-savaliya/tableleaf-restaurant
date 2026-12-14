-- Menu responses contain only the current photo version, never image bytes.
create table dish_photos (
  item_id uuid primary key references menu_items(id) on delete cascade,
  version uuid not null unique,
  image bytea not null check (octet_length(image) between 1 and 1048576)
);
alter table dish_photos enable row level security;
