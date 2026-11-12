create or replace function public.has_org_permission(
  target_organization_id uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case membership.role
      when 'owner' then true
      when 'admin' then required_permission in (
        'view', 'manage_members', 'manage_company', 'manage_operations'
      )
      when 'manager' then required_permission in (
        'view', 'manage_operations'
      )
      when 'member' then required_permission in (
        'view', 'manage_operations'
      )
      when 'viewer' then required_permission = 'view'
      else false
    end
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
  ), false);
$$;
