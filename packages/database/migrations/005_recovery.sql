alter table members add column reset_digest text unique;
alter table members add column reset_expires timestamptz;
alter table platform_owner add column reset_digest text unique;
alter table platform_owner add column reset_expires timestamptz;
