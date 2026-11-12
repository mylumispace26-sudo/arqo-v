-- Consolidated legacy source: 202610310001_initial_workspace.sql

create extension if not exists pgcrypto;

-- =====================================================
-- 1. Core tables
-- =====================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null unique check (
    slug ~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$'
  ),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.org_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  user_id uuid not null unique
    references public.profiles (id) on delete cascade,
  role text not null
    check (role in ('owner', 'admin', 'manager', 'member', 'viewer')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- =====================================================
-- 2. Indexes
-- =====================================================

create index if not exists org_memberships_organization_id_idx
  on public.org_memberships (organization_id);

create index if not exists audit_logs_organization_created_idx
  on public.audit_logs (organization_id, created_at desc);

-- =====================================================
-- 3. User profile trigger function
-- =====================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- =====================================================
-- 4. Organization permission functions
-- =====================================================

create or replace function public.is_org_member(
  target_organization_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
  );
$$;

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
        'view', 'manage_members', 'manage_company'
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

-- =====================================================
-- 5. Create organization
-- =====================================================

create or replace function public.create_organization(
  organization_name text,
  organization_slug text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_organization_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if char_length(btrim(organization_name)) not between 2 and 120 then
    raise exception 'Organization name must contain 2 to 120 characters'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.org_memberships membership
    where membership.user_id = current_user_id
  ) then
    raise exception 'User already has a company profile'
      using errcode = 'P0001';
  end if;

  if organization_slug !~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$' then
    raise exception 'Invalid organization slug'
      using errcode = '22023';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (
    btrim(organization_name),
    organization_slug,
    current_user_id
  )
  returning id into new_organization_id;

  insert into public.org_memberships (
    organization_id,
    user_id,
    role,
    created_by
  )
  values (
    new_organization_id,
    current_user_id,
    'owner',
    current_user_id
  );

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id
  )
  values (
    new_organization_id,
    current_user_id,
    'organization_created',
    'organization',
    new_organization_id::text
  );

  return new_organization_id;
end;
$$;

-- =====================================================
-- 6. Change organization member role
-- =====================================================

create or replace function public.set_org_member_role(
  target_organization_id uuid,
  target_user_id uuid,
  new_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  target_role text;
begin
  if current_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if new_role not in ('admin', 'manager', 'member', 'viewer') then
    raise exception 'Invalid role'
      using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  select role into target_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = target_user_id
  for update;

  if actor_role is null or target_role is null then
    raise exception 'Membership not found'
      using errcode = 'P0002';
  end if;

  if actor_role not in ('owner', 'admin') then
    raise exception 'Insufficient permission'
      using errcode = '42501';
  end if;

  if actor_role = 'admin'
     and (target_role in ('owner', 'admin') or new_role = 'admin') then
    raise exception 'Insufficient permission'
      using errcode = '42501';
  end if;

  if target_role = 'owner' then
    raise exception 'Owner role cannot be changed here'
      using errcode = '42501';
  end if;

  if target_role = new_role then
    return;
  end if;

  update public.org_memberships
  set role = new_role
  where organization_id = target_organization_id
    and user_id = target_user_id;

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    target_organization_id,
    current_user_id,
    'member_role_changed',
    'membership',
    target_user_id::text,
    jsonb_build_object(
      'previous_role', target_role,
      'new_role', new_role
    )
  );
end;
$$;

-- =====================================================
-- 7. Add organization member by email
-- =====================================================

create or replace function public.add_org_member_by_email(
  target_organization_id uuid,
  member_email text,
  new_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  target_user_id uuid;
  new_membership_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if new_role not in ('admin', 'manager', 'member', 'viewer')
     or member_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     or char_length(member_email) > 320 then
    raise exception 'Invalid membership details'
      using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role not in ('owner', 'admin') or actor_role is null then
    raise exception 'Insufficient permission'
      using errcode = '42501';
  end if;

  if actor_role = 'admin' and new_role = 'admin' then
    raise exception 'Insufficient permission'
      using errcode = '42501';
  end if;

  select id into target_user_id
  from auth.users
  where lower(email) = lower(btrim(member_email))
  limit 1;

  if target_user_id is null then
    raise exception 'Registered account not found'
      using errcode = 'P0002';
  end if;

  insert into public.org_memberships (
    organization_id,
    user_id,
    role,
    created_by
  )
  values (
    target_organization_id,
    target_user_id,
    new_role,
    current_user_id
  )
  returning id into new_membership_id;

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    target_organization_id,
    current_user_id,
    'member_added',
    'membership',
    new_membership_id::text,
    jsonb_build_object(
      'user_id', target_user_id,
      'role', new_role
    )
  );

  return new_membership_id;
end;
$$;

-- =====================================================
-- 8. Enable Row Level Security
-- =====================================================

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.org_memberships enable row level security;
alter table public.audit_logs enable row level security;

-- =====================================================
-- 9. Policies
-- =====================================================

drop policy if exists "Users can view their own profile"
  on public.profiles;

create policy "Users can view their own profile"
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Users can update their own profile"
  on public.profiles;

create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Users can view profiles in their organizations"
  on public.profiles;

create policy "Users can view profiles in their organizations"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.org_memberships membership
      where membership.user_id = profiles.id
        and public.is_org_member(membership.organization_id)
    )
  );

drop policy if exists "Members can view their organizations"
  on public.organizations;

create policy "Members can view their organizations"
  on public.organizations
  for select
  to authenticated
  using (public.is_org_member(id));

drop policy if exists "Members can view organization memberships"
  on public.org_memberships;

create policy "Members can view organization memberships"
  on public.org_memberships
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_org_member(organization_id)
  );

drop policy if exists "Members can view organization audit logs"
  on public.audit_logs;

create policy "Members can view organization audit logs"
  on public.audit_logs
  for select
  to authenticated
  using (public.is_org_member(organization_id));

-- =====================================================
-- 10. Function permissions
-- =====================================================

revoke all on function public.create_organization(text, text)
  from public;

revoke all on function public.set_org_member_role(uuid, uuid, text)
  from public;

revoke all on function public.add_org_member_by_email(uuid, text, text)
  from public;

revoke all on function public.is_org_member(uuid)
  from public;

revoke all on function public.has_org_permission(uuid, text)
  from public;

revoke all on function public.handle_new_user()
  from public;

grant execute on function public.create_organization(text, text)
  to authenticated;

grant execute on function public.set_org_member_role(uuid, uuid, text)
  to authenticated;

grant execute on function public.add_org_member_by_email(uuid, text, text)
  to authenticated;

grant execute on function public.is_org_member(uuid)
  to authenticated;

grant execute on function public.has_org_permission(uuid, text)
  to authenticated;
