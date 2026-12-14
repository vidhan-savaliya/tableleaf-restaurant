create table restaurants (
 id uuid primary key default gen_random_uuid(), slug text unique not null,
 name text not null, address text not null default '', phone text not null default '',
 timezone text not null default 'Asia/Kolkata', active boolean not null default true,
 opens time not null default '11:00', closes time not null default '23:00',
 capacity int not null default 40, max_party int not null default 10,
 notifications boolean not null default true,
 check(opens < closes and capacity >= max_party and max_party > 0)
);
create table members (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 email text not null, name text not null, password_hash text not null,
 role text not null check (role in ('owner','chef','staff')),
 permissions text[] not null default '{}', active boolean not null default true,
 unique(restaurant_id,email), unique(restaurant_id,id)
);
create table sessions (
 digest text primary key, member_id uuid not null references members on delete cascade,
 expires timestamptz not null default now()+interval '12 hours'
);
create table categories (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 name text not null, position int not null default 0, unique(restaurant_id,name), unique(restaurant_id,id)
);
create table menu_items (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 category_id uuid not null, name text not null, description text not null default '',
 price int not null check(price>=0), available boolean not null default true, veg boolean not null,
 allergens text not null default '', options text[] not null default '{}', photo text not null default '',
 featured boolean not null default false,
 position int not null default 100, unique(restaurant_id,name),
 foreign key(restaurant_id,category_id) references categories(restaurant_id,id)
);
create table dining_tables (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 label text not null, token uuid not null unique default gen_random_uuid(), active boolean not null default true,
 unique(restaurant_id,label), unique(restaurant_id,id)
);
create table orders (
 id uuid primary key default gen_random_uuid(), number bigint generated always as identity,
 restaurant_id uuid not null references restaurants, table_id uuid, table_label text,
 source text not null check(source in ('qr','staff','phone','chat')),
 status text not null default 'received' check(status in ('received','accepted','preparing','ready','served','cancelled')),
 guest text, phone text, notes text not null, total int not null check(total>=0),
 created_at timestamptz not null default now(), request_id uuid not null,
 unique(restaurant_id,request_id),unique(restaurant_id,id),
 foreign key(restaurant_id, table_id) references dining_tables(restaurant_id,id)
);
create table order_items (
 order_id uuid not null references orders, restaurant_id uuid not null,
 item_id uuid not null, name text not null, price int not null, qty int not null check(qty>0),
 choice text not null, note text not null,
 foreign key(restaurant_id,order_id) references orders(restaurant_id,id)
);
create table order_history (
 order_id uuid not null, restaurant_id uuid not null,
 changed_by uuid, previous text, status text not null, created_at timestamptz not null default now(),
 foreign key(restaurant_id,order_id) references orders(restaurant_id,id),
 foreign key(restaurant_id,changed_by) references members(restaurant_id,id)
);
create table reservations (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 request_id uuid not null, guest text not null, phone text not null, party int not null check(party>0),
 slot timestamp not null, status text not null default 'requested' check(status in ('requested','confirmed','cancelled','seated','no_show')),
 source text not null, created_at timestamptz not null default now(), unique(restaurant_id,request_id)
);
create table agent_configurations (
 restaurant_id uuid primary key references restaurants,
 greeting text not null default 'Welcome! I can help with the menu, a pickup order or a table reservation.',
 contact text not null default '', info text not null default '',
 chat boolean not null default true, voice boolean not null default true, 
 topics text[] not null default '{menu,info,orders,reservations}'
);
create table conversations (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants,
 channel text not null, call_id text, summary text not null default 'Conversation started',
 state jsonb not null default '{}', updated_at timestamptz not null default now(),
 unique(restaurant_id,call_id),unique(restaurant_id,id)
);
create table handoffs (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null, conversation_id uuid not null,
 contact text not null, resolved boolean not null default false, created_at timestamptz not null default now(),
 foreign key(restaurant_id,conversation_id) references conversations(restaurant_id,id)
);
create index orders_queue on orders(restaurant_id,status,created_at);
create index order_lines on order_items(restaurant_id,order_id);
create index reservation_slots on reservations(restaurant_id,slot);
create index recent_conversations on conversations(restaurant_id,updated_at);
-- Server-only schema. The migration owner operates the API. No policies grant browser roles access.
do $$ declare t text; begin
 foreach t in array array['restaurants','members','sessions','categories','menu_items','dining_tables','orders','order_items','order_history','reservations','agent_configurations','conversations','handoffs'] loop
 execute format('alter table %I enable row level security', t);
 end loop;
end $$;
