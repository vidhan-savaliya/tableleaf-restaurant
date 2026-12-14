-- Existing accounts keep their current access. Only the owner can create admins.
alter table members drop constraint members_role_check;
alter table members add constraint members_role_check
  check (role in ('owner', 'admin', 'chef', 'staff'));
