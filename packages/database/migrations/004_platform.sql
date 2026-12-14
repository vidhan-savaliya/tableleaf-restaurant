-- Preserve existing restaurant access as we introduce manual approval.
alter table restaurants add column review_status text not null default 'approved';
update restaurants set review_status='suspended' where not active;
alter table restaurants add constraint restaurant_review_consistency
 check(review_status in ('pending','approved','rejected','suspended') and active=(review_status='approved'));
alter table restaurants add column review_note text not null default '';
alter table restaurants add column reviewed_at timestamptz;
alter table restaurants add column created_at timestamptz;
alter table restaurants alter column created_at set default now();

create table platform_owner (
 singleton boolean primary key default true check(singleton),
 email text not null unique, password_hash text not null,
 created_at timestamptz not null default now()
);
create table platform_sessions (
 digest text primary key, owner boolean not null default true references platform_owner(singleton),
 expires timestamptz not null default now()+interval '8 hours'
);
create table platform_activity (
 id bigint generated always as identity primary key, restaurant_id uuid not null references restaurants,
 action text not null, note text not null default '', created_at timestamptz not null default now()
);
create index platform_activity_recent on platform_activity(restaurant_id,created_at desc);
create index restaurant_review_queue on restaurants(review_status,created_at desc);
alter table platform_owner enable row level security;
alter table platform_sessions enable row level security;
alter table platform_activity enable row level security;
alter table order_history add column platform_change boolean not null default false;
