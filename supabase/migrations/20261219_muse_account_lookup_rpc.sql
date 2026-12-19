-- ============================================================================
-- Talko: Muse-exclusive animated avatar account lookup RPC
-- ============================================================================
-- Returns ONLY the auth.users UUID matching the reserved Muse account email
-- ('muse@gmail.com') without exposing any email address, table, or new column.
-- Safe and idempotent: does not alter any existing tables, roles, or data.
-- ============================================================================

create or replace function public.get_muse_account_user_id()
returns uuid
language sql
stable
security definer
set search_path = public, auth
as $$
  select u.id
  from auth.users u
  where lower(coalesce(u.email, '')) = 'muse@gmail.com'
  order by u.created_at asc
  limit 1;
$$;

revoke all on function public.get_muse_account_user_id() from public;
grant execute on function public.get_muse_account_user_id() to authenticated;
