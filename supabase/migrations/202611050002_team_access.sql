-- فريق العمل: دعوات آمنة بالرمز، وحالة العضوية (نشط / معطل / منتهية)، وصلاحيات مفصلة لكل وحدة وعملية.
-- يصلح أيضًا سياسة سجل التدقيق المفقودة (الإدراج من التطبيق كان يفشل بصمت).
--
-- ملاحظات تصميم:
-- 1. العضوية غير النشطة تأخذ role = 'inactive'، والدور الأصلي يُحفظ في previous_role.
--    دوال SECURITY DEFINER القديمة تسمح بقائمة أدوار محددة فقط، فيُرفض المعطل تلقائيًا دون تعديل كل دالة.
-- 2. user_id يبقى فريدًا: كل مستخدم له عضوية واحدة فقط، والعضوية المنتهية تُعاد استخدامها عند قبول دعوة جديدة.
-- 3. الصلاحيات الصريحة في عمود permissions هي المصدر الحقيقي للتحقق الجديد (has_permission).
--    has_org_permission تبقى للدوال القديمة وتترجم مفاتيحها القديمة إلى الصلاحيات الجديدة.
--
-- هذا الملف لا يُطبَّق تلقائيًا. يُراجع أولًا على نسخة اختبار، ثم يُطبَّق بعد موافقة صريحة.

begin;

-- =====================================================
-- 1. الكتالوج والقوالب
-- =====================================================

create or replace function public.team_permission_catalog()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'quotes.view', 'quotes.create', 'quotes.edit', 'quotes.delete', 'quotes.approve',
    'sales.view', 'sales.create', 'sales.edit', 'sales.delete',
    'purchases.view', 'purchases.create', 'purchases.edit', 'purchases.delete',
    'products.view', 'products.create', 'products.edit', 'products.delete',
    'customers.view', 'customers.create', 'customers.edit', 'customers.delete',
    'suppliers.view', 'suppliers.create', 'suppliers.edit', 'suppliers.delete',
    'expenses.view', 'expenses.create', 'expenses.edit', 'expenses.delete',
    'documents.view', 'documents.create', 'documents.edit', 'documents.delete',
    'reports.view', 'assistant.use',
    'company.view', 'company.manage',
    'team.view', 'team.manage'
  ]::text[];
$$;

create or replace function public.team_template_permissions(template_key text)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
begin
  case template_key
    when 'owner', 'admin' then
      return public.team_permission_catalog();
    when 'manager' then
      return array(
        select permission
        from unnest(public.team_permission_catalog()) as permission
        where permission not in ('company.manage', 'team.view', 'team.manage')
      );
    when 'member' then
      return array[
        'quotes.view', 'quotes.create', 'quotes.edit',
        'sales.view', 'sales.create', 'sales.edit',
        'purchases.view', 'purchases.create', 'purchases.edit',
        'products.view', 'products.create', 'products.edit',
        'customers.view', 'customers.create', 'customers.edit',
        'suppliers.view', 'suppliers.create', 'suppliers.edit',
        'expenses.view', 'expenses.create',
        'documents.view', 'documents.create', 'documents.edit',
        'reports.view', 'assistant.use', 'company.view'
      ]::text[];
    when 'sales' then
      return array[
        'quotes.view', 'quotes.create', 'quotes.edit',
        'sales.view', 'sales.create', 'sales.edit',
        'customers.view', 'customers.create', 'customers.edit',
        'products.view',
        'documents.view', 'documents.create',
        'reports.view', 'assistant.use'
      ]::text[];
    when 'purchases' then
      return array[
        'purchases.view', 'purchases.create', 'purchases.edit',
        'suppliers.view', 'suppliers.create', 'suppliers.edit',
        'products.view',
        'expenses.view', 'expenses.create',
        'documents.view',
        'reports.view'
      ]::text[];
    when 'accountant' then
      return array[
        'quotes.view',
        'sales.view',
        'purchases.view',
        'expenses.view', 'expenses.create', 'expenses.edit',
        'documents.view',
        'reports.view'
      ]::text[];
    when 'viewer' then
      return array(
        select permission
        from unnest(public.team_permission_catalog()) as permission
        where permission like '%.view' and permission <> 'team.view'
      );
    else
      raise exception 'Unknown team template' using errcode = '22023';
  end case;
end;
$$;

create or replace function public.team_role_for_template(template_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case template_key
    when 'owner' then 'owner'
    when 'admin' then 'admin'
    when 'manager' then 'manager'
    when 'viewer' then 'viewer'
    else 'member'
  end;
$$;

-- =====================================================
-- 2. حالة العضوية والصلاحيات الصريحة
-- =====================================================

-- بيانات العضويات الحالية تبقى كما هي؛ الحالة الافتراضية "نشط" والصلاحيات تُملأ من الدور الحالي.
alter table public.org_memberships
  add column if not exists status text not null default 'active',
  add column if not exists previous_role text,
  add column if not exists permissions text[] not null default '{}',
  add column if not exists full_name text not null default '',
  add column if not exists job_title text not null default '',
  add column if not exists updated_at timestamptz not null default now();

alter table public.org_memberships
  drop constraint if exists org_memberships_role_check;
alter table public.org_memberships
  add constraint org_memberships_role_check
  check (role in ('owner', 'admin', 'manager', 'member', 'viewer', 'inactive'));

alter table public.org_memberships
  drop constraint if exists org_memberships_status_check;
alter table public.org_memberships
  add constraint org_memberships_status_check
  check (status in ('active', 'disabled', 'removed'));

alter table public.org_memberships
  drop constraint if exists org_memberships_inactive_role_check;
alter table public.org_memberships
  add constraint org_memberships_inactive_role_check
  check ((status = 'active') = (role <> 'inactive'));

alter table public.org_memberships
  drop constraint if exists org_memberships_job_title_check;
alter table public.org_memberships
  add constraint org_memberships_job_title_check
  check (char_length(job_title) <= 120);

alter table public.org_memberships
  drop constraint if exists org_memberships_permissions_catalog_check;
alter table public.org_memberships
  add constraint org_memberships_permissions_catalog_check
  check (permissions <@ public.team_permission_catalog());

-- R5: كل عضوية تأخذ صلاحيات قالب دورها، سواء وُجد صف الملف الشخصي أم لا.
update public.org_memberships membership
set permissions = public.team_template_permissions(membership.role),
    full_name = coalesce(
      nullif(membership.full_name, ''),
      (select profile.full_name from public.profiles profile where profile.id = membership.user_id),
      ''
    )
where cardinality(membership.permissions) = 0;

-- =====================================================
-- 3. دوال التحقق (تحل محل النسخ القديمة)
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
      and membership.status = 'active'
  );
$$;

create or replace function public.has_permission(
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
    select case
      when membership.status <> 'active' then false
      when membership.role = 'owner' then true
      else required_permission = any (membership.permissions)
    end
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
  ), false);
$$;

-- مفاتيح قديمة تُترجم إلى الصلاحيات الجديدة، حتى تعمل السياسات القائمة دون تغيير.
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
    select case
      when membership.status <> 'active' then false
      when membership.role = 'owner' then true
      when required_permission = 'view' then exists (
        select 1
        from unnest(membership.permissions) as granted
        where granted like '%.view'
      )
      when required_permission = 'manage_operations' then exists (
        select 1
        from unnest(membership.permissions) as granted
        where granted ~ '^(quotes|sales|purchases|products|customers|suppliers|expenses|documents)\.(create|edit|delete)$'
      )
      when required_permission = 'manage_company' then 'company.manage' = any (membership.permissions)
      when required_permission = 'manage_members' then 'team.manage' = any (membership.permissions)
      else false
    end
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
  ), false);
$$;

-- =====================================================
-- 4. صلاحيات المنتجات والعملاء حسب العملية
-- =====================================================

drop policy if exists "Company operators can manage products" on public.products;

create policy "Company staff can create products"
  on public.products for insert to authenticated
  with check (public.has_permission(organization_id, 'products.create'));

create policy "Company staff can edit products"
  on public.products for update to authenticated
  using (public.has_permission(organization_id, 'products.edit'))
  with check (public.has_permission(organization_id, 'products.edit'));

create policy "Company staff can delete products"
  on public.products for delete to authenticated
  using (public.has_permission(organization_id, 'products.delete'));

drop policy if exists "Company operators can manage customers" on public.customers;

create policy "Company staff can create customers"
  on public.customers for insert to authenticated
  with check (public.has_permission(organization_id, 'customers.create'));

create policy "Company staff can edit customers"
  on public.customers for update to authenticated
  using (public.has_permission(organization_id, 'customers.edit'))
  with check (public.has_permission(organization_id, 'customers.edit'));

create policy "Company staff can delete customers"
  on public.customers for delete to authenticated
  using (public.has_permission(organization_id, 'customers.delete'));

-- =====================================================
-- 5. سجل التدقيق: السماح للأعضاء النشطين بتسجيل أحداثهم
-- =====================================================

-- R2: لا كتابة مباشرة في سجل التدقيق من العميل. الأحداث تُسجَّل عبر هذه الدالة فقط،
-- والمستخدم يكتب باسمه داخل شركته النشطة، مع حدود على الحجم والشكل.
drop policy if exists "Members can record their own audit events" on public.audit_logs;

create or replace function public.record_audit_event(
  target_organization_id uuid,
  event_action text,
  event_entity_type text,
  event_entity_id text,
  event_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.is_org_member(target_organization_id) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(event_action, ''))) not between 1 and 80
     or char_length(btrim(coalesce(event_entity_type, ''))) not between 1 and 40
     or char_length(coalesce(event_entity_id, '')) > 120 then
    raise exception 'Invalid audit event' using errcode = '22023';
  end if;

  if event_details is null
     or jsonb_typeof(event_details) <> 'object'
     or octet_length(event_details::text) > 4000 then
    raise exception 'Invalid audit details' using errcode = '22023';
  end if;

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
    btrim(event_action),
    btrim(event_entity_type),
    event_entity_id,
    event_details
  );
end;
$$;

revoke all on function public.record_audit_event(uuid, text, text, text, jsonb) from public;
revoke all on function public.record_audit_event(uuid, text, text, text, jsonb) from anon;
grant execute on function public.record_audit_event(uuid, text, text, text, jsonb) to authenticated;

-- =====================================================
-- 6. الدعوات
-- =====================================================

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  email text not null
    check (email = lower(btrim(email)) and char_length(email) between 3 and 320),
  full_name text not null
    check (char_length(btrim(full_name)) between 2 and 120),
  job_title text not null default ''
    check (char_length(job_title) <= 120),
  template text not null
    check (template in ('admin', 'manager', 'sales', 'purchases', 'accountant', 'viewer', 'member')),
  role text not null
    check (role in ('admin', 'manager', 'member', 'viewer')),
  permissions text[] not null default '{}'
    check (permissions <@ public.team_permission_catalog()),
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'cancelled', 'expired')),
  expires_at timestamptz not null,
  created_by uuid not null references auth.users (id),
  accepted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  cancelled_at timestamptz
);

create unique index if not exists organization_invitations_pending_email_idx
  on public.organization_invitations (organization_id, email)
  where status = 'pending';

create index if not exists organization_invitations_organization_idx
  on public.organization_invitations (organization_id, created_at desc);

alter table public.organization_invitations enable row level security;
-- R8: الكتابة على الدعوات تتم عبر الدوال فقط، لا عبر جداول الواجهة.
revoke all on public.organization_invitations from anon;
revoke insert, update, delete, truncate on public.organization_invitations from authenticated;

drop policy if exists "Team managers can view invitations"
  on public.organization_invitations;

create policy "Team managers can view invitations"
  on public.organization_invitations for select to authenticated
  using (public.has_permission(organization_id, 'team.view'));

-- إنشاء دعوة: يُرسل التطبيق هاش الرمز فقط. الرمز الخام يظهر للمرسل مرة واحدة ولا يُخزَّن.
create or replace function public.create_organization_invitation(
  target_organization_id uuid,
  invitee_email text,
  invitee_full_name text,
  invitee_job_title text,
  invitee_template text,
  invitee_permissions text[],
  invitation_token_hash text,
  invitation_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  normalized_email text := lower(btrim(invitee_email));
  existing_membership public.org_memberships%rowtype;
  new_invitation_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'team.manage') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select membership.role into actor_role
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = current_user_id;

  if invitee_template not in ('admin', 'manager', 'sales', 'purchases', 'accountant', 'viewer', 'member') then
    raise exception 'Invalid template' using errcode = '22023';
  end if;

  if invitee_template = 'admin' and actor_role <> 'owner' then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  -- team.manage من صلاحيات المالك وحده: لا يمنحها غير المالك في أي دعوة.
  if actor_role <> 'owner' and 'team.manage' = any (coalesce(invitee_permissions, '{}')) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  invitee_permissions := coalesce(invitee_permissions, '{}');

  if normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or char_length(normalized_email) > 320 then
    raise exception 'Invalid invitation details' using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(invitee_full_name, ''))) not between 2 and 120
     or char_length(coalesce(invitee_job_title, '')) > 120 then
    raise exception 'Invalid invitation details' using errcode = '22023';
  end if;

  if invitation_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation details' using errcode = '22023';
  end if;

  if invitation_expires_at <= now()
     or invitation_expires_at > now() + interval '30 days' then
    raise exception 'Invalid invitation details' using errcode = '22023';
  end if;

  if not (invitee_permissions <@ public.team_permission_catalog()) then
    raise exception 'Invalid permissions' using errcode = '22023';
  end if;

  -- لا يمنح المرسل صلاحية لم يملكها بنفسه.
  if exists (
    select 1
    from unnest(invitee_permissions) as wanted(permission)
    where not public.has_permission(target_organization_id, wanted.permission)
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select membership.* into existing_membership
  from public.org_memberships membership
  join auth.users account on account.id = membership.user_id
  where lower(account.email) = normalized_email
    and membership.status <> 'removed'
  limit 1;

  -- رسالة واحدة لكل حالات المنع (عضو بالفعل، أو مرتبط بشركة أخرى) حتى لا يُكشف وجود الحساب.
  if found then
    raise exception 'Invitation not allowed' using errcode = 'P0006';
  end if;

  -- الدعوات المنتهية تُعلَّم منتهية أولًا، فلا تمنع الفهرس الفريد إرسال دعوة جديدة.
  update public.organization_invitations
  set status = 'expired'
  where organization_id = target_organization_id
    and email = normalized_email
    and status = 'pending'
    and expires_at <= now();

  if exists (
    select 1
    from public.organization_invitations invitation
    where invitation.organization_id = target_organization_id
      and invitation.email = normalized_email
      and invitation.status = 'pending'
  ) then
    raise exception 'Pending invitation exists' using errcode = 'P0005';
  end if;

  insert into public.organization_invitations (
    organization_id,
    email,
    full_name,
    job_title,
    template,
    role,
    permissions,
    token_hash,
    expires_at,
    created_by
  )
  values (
    target_organization_id,
    normalized_email,
    btrim(invitee_full_name),
    btrim(coalesce(invitee_job_title, '')),
    invitee_template,
    public.team_role_for_template(invitee_template),
    invitee_permissions,
    invitation_token_hash,
    invitation_expires_at,
    current_user_id
  )
  returning id into new_invitation_id;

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
    'team.invitation_created',
    'invitation',
    new_invitation_id::text,
    jsonb_build_object('template', invitee_template, 'permissions', invitee_permissions)
  );

  return new_invitation_id;
end;
$$;

create or replace function public.cancel_organization_invitation(
  target_organization_id uuid,
  target_invitation_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'team.manage') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  update public.organization_invitations
  set status = 'cancelled',
      cancelled_at = now()
  where id = target_invitation_id
    and organization_id = target_organization_id
    and status = 'pending';

  if not found then
    raise exception 'Invitation not pending' using errcode = 'P0002';
  end if;

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id
  )
  values (
    target_organization_id,
    current_user_id,
    'team.invitation_cancelled',
    'invitation',
    target_invitation_id::text
  );
end;
$$;

-- قبول الدعوة: يتطلب بريدًا مؤكدًا مطابقًا للبريد المدعو، ولا ينشئ شركة جديدة.
create or replace function public.accept_organization_invitation(
  invitation_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  account_email text;
  invitation public.organization_invitations%rowtype;
  existing_membership public.org_memberships%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select lower(account.email) into account_email
  from auth.users account
  where account.id = current_user_id
    and account.email_confirmed_at is not null;

  if account_email is null then
    raise exception 'Email confirmation required' using errcode = '42501';
  end if;

  select * into invitation
  from public.organization_invitations
  where token_hash = invitation_token_hash
  for update;

  if not found
     or invitation.status <> 'pending'
     or invitation.expires_at <= now() then
    raise exception 'Invitation not valid' using errcode = 'P0002';
  end if;

  if invitation.email <> account_email then
    raise exception 'Invitation belongs to another account' using errcode = '42501';
  end if;

  -- R1: المرسل يجب أن يكون ما زال عضوًا نشطًا يملك كل صلاحية في الدعوة، وإلا فالدعوة لا تُقبل.
  if not exists (
    select 1
    from public.org_memberships sender
    where sender.user_id = invitation.created_by
      and sender.organization_id = invitation.organization_id
      and sender.status = 'active'
  ) or exists (
    select 1
    from unnest(invitation.permissions) as granted(permission)
    where not exists (
      select 1
      from public.org_memberships sender
      where sender.user_id = invitation.created_by
        and sender.organization_id = invitation.organization_id
        and sender.status = 'active'
        and (sender.role = 'owner' or granted.permission = any (sender.permissions))
    )
  ) then
    raise exception 'Invitation sender no longer holds these permissions' using errcode = 'P0007';
  end if;

  select * into existing_membership
  from public.org_memberships
  where user_id = current_user_id
  for update;

  if found and existing_membership.status <> 'removed' then
    raise exception 'Already a member' using errcode = '23505';
  end if;

  if found then
    update public.org_memberships
    set organization_id = invitation.organization_id,
        role = invitation.role,
        previous_role = null,
        status = 'active',
        permissions = invitation.permissions,
        full_name = invitation.full_name,
        job_title = invitation.job_title,
        created_by = invitation.created_by,
        updated_at = now()
    where user_id = current_user_id;
  else
    insert into public.org_memberships (
      organization_id,
      user_id,
      role,
      status,
      permissions,
      full_name,
      job_title,
      created_by
    )
    values (
      invitation.organization_id,
      current_user_id,
      invitation.role,
      'active',
      invitation.permissions,
      invitation.full_name,
      invitation.job_title,
      invitation.created_by
    );
  end if;

  update public.organization_invitations
  set status = 'accepted',
      accepted_by = current_user_id,
      accepted_at = now()
  where id = invitation.id;

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    details
  )
  values (
    invitation.organization_id,
    current_user_id,
    'team.invitation_accepted',
    'invitation',
    invitation.id::text,
    jsonb_build_object('role', invitation.role)
  );

  return invitation.organization_id;
end;
$$;

-- =====================================================
-- 7. تعديل صلاحيات العضو وحالته
-- =====================================================

create or replace function public.update_organization_member_access(
  target_organization_id uuid,
  target_user_id uuid,
  new_permissions text[],
  new_job_title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  target public.org_memberships%rowtype;
  target_role text;
  normalized_permissions text[] := coalesce(new_permissions, '{}');
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'team.manage') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if target_user_id = current_user_id then
    raise exception 'Cannot change your own access' using errcode = '42501';
  end if;

  select membership.role into actor_role
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = current_user_id;

  select * into target
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = target_user_id
  for update;

  if not found or target.status = 'removed' then
    raise exception 'Membership not found' using errcode = 'P0002';
  end if;

  target_role := case when target.status = 'active' then target.role else target.previous_role end;

  if target_role = 'owner' then
    raise exception 'Owner access cannot be changed' using errcode = '42501';
  end if;

  if target_role = 'admin' and actor_role <> 'owner' then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if not (normalized_permissions <@ public.team_permission_catalog()) then
    raise exception 'Invalid permissions' using errcode = '22023';
  end if;

  -- team.manage يبقى بيد المالك وحده: لا يمنحه غيره ولا يسحبه.
  if actor_role <> 'owner'
     and ('team.manage' = any (normalized_permissions)) is distinct from ('team.manage' = any (target.permissions)) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if exists (
    select 1
    from unnest(normalized_permissions) as wanted(permission)
    where not public.has_permission(target_organization_id, wanted.permission)
  ) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if char_length(coalesce(new_job_title, '')) > 120 then
    raise exception 'Invalid job title' using errcode = '22023';
  end if;

  update public.org_memberships
  set permissions = normalized_permissions,
      job_title = btrim(coalesce(new_job_title, job_title)),
      updated_at = now()
  where user_id = target_user_id;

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
    'team.access_changed',
    'membership',
    target_user_id::text,
    jsonb_build_object('before', target.permissions, 'after', normalized_permissions)
  );
end;
$$;

-- التعطيل والإعادة والإنهاء. الإنهاء لا يحذف السجلات ولا العضوية، ويُفرغ الصلاحيات.
-- العضو المنتهي يُدعى من جديد للعودة؛ لا إعادة تفعيل مباشرة.
create or replace function public.set_organization_member_status(
  target_organization_id uuid,
  target_user_id uuid,
  new_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  target public.org_memberships%rowtype;
  target_role text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if new_status not in ('active', 'disabled', 'removed') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  if not public.has_permission(target_organization_id, 'team.manage') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if target_user_id = current_user_id then
    raise exception 'Cannot change your own status' using errcode = '42501';
  end if;

  select membership.role into actor_role
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = current_user_id;

  select * into target
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = target_user_id
  for update;

  if not found then
    raise exception 'Membership not found' using errcode = 'P0002';
  end if;

  target_role := case when target.status = 'active' then target.role else target.previous_role end;

  if target_role = 'owner' then
    raise exception 'Owner status cannot be changed' using errcode = '42501';
  end if;

  if target_role = 'admin' and actor_role <> 'owner' then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if target.status = new_status then
    return;
  end if;

  if target.status = 'removed' then
    raise exception 'Removed members must be invited again' using errcode = 'P0002';
  end if;

  if new_status = 'active' then
    update public.org_memberships
    set status = 'active',
        role = previous_role,
        previous_role = null,
        updated_at = now()
    where user_id = target_user_id;
  elsif new_status = 'disabled' then
    update public.org_memberships
    set status = 'disabled',
        previous_role = target_role,
        role = 'inactive',
        updated_at = now()
    where user_id = target_user_id;
  else
    update public.org_memberships
    set status = 'removed',
        previous_role = target_role,
        role = 'inactive',
        permissions = '{}',
        updated_at = now()
    where user_id = target_user_id;
  end if;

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
    'team.member_status_changed',
    'membership',
    target_user_id::text,
    jsonb_build_object('before', target.status, 'after', new_status)
  );
end;
$$;

-- =====================================================
-- 8. صلاحيات التنفيذ
-- =====================================================

-- الدوال القديمة لإضافة الأعضاء وتغيير الأدوار مباشرة، لا تستخدمها الواجهة، وتتجاوز نظام الدعوات.
revoke all on function public.add_org_member_by_email(uuid, text, text) from authenticated;
revoke all on function public.set_org_member_role(uuid, uuid, text) from authenticated;

revoke all on function public.team_permission_catalog() from public;
revoke all on function public.team_template_permissions(text) from public;
revoke all on function public.team_role_for_template(text) from public;
revoke all on function public.has_permission(uuid, text) from public;
revoke all on function public.create_organization_invitation(uuid, text, text, text, text, text[], text, timestamptz) from public;
revoke all on function public.cancel_organization_invitation(uuid, uuid) from public;
revoke all on function public.accept_organization_invitation(text) from public;
revoke all on function public.update_organization_member_access(uuid, uuid, text[], text) from public;
revoke all on function public.set_organization_member_status(uuid, uuid, text) from public;

grant execute on function public.team_permission_catalog() to authenticated;
grant execute on function public.team_template_permissions(text) to authenticated;
grant execute on function public.team_role_for_template(text) to authenticated;
grant execute on function public.has_permission(uuid, text) to authenticated;
grant execute on function public.create_organization_invitation(uuid, text, text, text, text, text[], text, timestamptz) to authenticated;
grant execute on function public.cancel_organization_invitation(uuid, uuid) to authenticated;
grant execute on function public.accept_organization_invitation(text) to authenticated;
grant execute on function public.update_organization_member_access(uuid, uuid, text[], text) to authenticated;
grant execute on function public.set_organization_member_status(uuid, uuid, text) to authenticated;

commit;
