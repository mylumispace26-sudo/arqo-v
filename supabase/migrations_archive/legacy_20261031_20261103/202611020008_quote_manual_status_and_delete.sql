-- صلاحيات الحالات والحذف والأرشفة في عروض الأسعار.
-- يعتمد على: 202611020005_quote_status_flow.sql (يتحقق منه الترحيل قبل التنفيذ).
--
-- الصلاحيات:
-- - المالك والمدير والمسؤول: تغيير أي حالة، والتعميد، وحذف المسودات، والأرشفة.
-- - العضو: تغيير الحالات التشغيلية فقط (مسودة ↔ قيد الاعتماد، تم التعميد ← تم الإرسال)، دون تعميد أو حذف أو أرشفة.
-- الحذف النهائي للمسودات فقط، ويتطلب سببًا. العروض المرسلة والمعتمدة تُؤرشف ولا تُحذف.
-- الترحيل لا يحذف أي سجل تاريخ ولا بيانات عروض: الحذف يقتصر على مسودة واحدة يطلبها المستخدم صراحةً.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.quotes'::regclass
      and conname = 'quotes_status_check'
      and pg_get_constraintdef(oid) like '%pending_approval%'
  ) then
    raise exception 'طبّق ترحيل 202611020005_quote_status_flow.sql أولًا.';
  end if;
end;
$$;

-- حقول الأرشفة: لا تغيّر الحالة ولا تحذف شيئًا، وتُخفي العرض من القائمة الافتراضية فقط.
alter table public.quotes
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users (id) on delete set null,
  add column archive_reason text
    check (archive_reason is null or char_length(btrim(archive_reason)) between 3 and 500),
  add constraint quotes_archive_consistency
    check ((archived_at is null) = (archive_reason is null));

create or replace function public.change_quote_status(
  target_quote_id uuid,
  target_organization_id uuid,
  next_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_row public.quotes%rowtype;
  previous_status text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if next_status not in ('draft', 'pending_approval', 'sent', 'approved') then
    raise exception 'Unknown quote status' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager', 'member') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into quote_row
  from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  if quote_row.archived_at is not null then
    raise exception 'Archived quotes cannot change status' using errcode = '42501';
  end if;

  previous_status := quote_row.status;
  if next_status = previous_status then
    return;
  end if;

  if actor_role = 'member' then
    -- العضو: الانتقالات التشغيلية فقط.
    if not (
      (previous_status = 'draft' and next_status = 'pending_approval')
      or (previous_status = 'pending_approval' and next_status = 'draft')
      or (previous_status = 'approved' and next_status = 'sent')
    ) then
      raise exception 'Insufficient permission for this status change' using errcode = '42501';
    end if;
  end if;

  update public.quotes
  set status = next_status,
      updated_by = current_user_id,
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'status_changed',
    jsonb_build_object('from', previous_status, 'to', next_status)
  );
end;
$$;

-- حذف مسودة نهائيًا بعد تأكيد المستخدم، مع سبب يُسجَّل في سجل التدقيق.
-- العروض غير المسودة لا تُحذف: تُؤرشف عبر archive_quote.
create or replace function public.delete_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  delete_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(delete_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الحذف مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into quote_row
  from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  if quote_row.status <> 'draft' then
    raise exception 'Only draft quotes can be deleted. Archive the quote instead.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.deleted', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(delete_reason)
    )
  );

  -- المسودة لم تُرسل بعد؛ بنودها وسجلها يُحذفان معها بقيود الحذف المتتالي.
  delete from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id;
end;
$$;

-- أرشفة العرض: لا تحذف بيانات ولا بنودًا ولا سجلًا؛ تُسجّل الهوية والتوقيت والسبب.
create function public.archive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  archive_reason_value text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(archive_reason_value, ''))) not between 3 and 500 then
    raise exception 'سبب الأرشفة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into quote_row
  from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  if quote_row.archived_at is not null then
    raise exception 'Quote is already archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = now(),
      archived_by = current_user_id,
      archive_reason = btrim(archive_reason_value),
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'archived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(archive_reason_value))
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.archived', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(archive_reason_value)
    )
  );
end;
$$;

-- الإجراء القديم لحذف أي عرض لم يعد مسموحًا.
drop function if exists public.delete_quote(uuid, uuid);

-- استعادة عرض مؤرشف: تحتفظ بحالته السابقة كما هي، ولا تعيده إلى المسودة. تُسجَّل الهوية والتوقيت والسبب.
create function public.unarchive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  restore_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(restore_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الاستعادة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into quote_row
  from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  if quote_row.archived_at is null then
    raise exception 'Quote is not archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = null,
      archived_by = null,
      archive_reason = null,
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'unarchived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(restore_reason), 'archived_reason', quote_row.archive_reason)
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.unarchived', 'quote',
    target_quote_id::text,
    jsonb_build_object('quote_number', quote_row.quote_number, 'status', quote_row.status, 'reason', btrim(restore_reason))
  );
end;
$$;

revoke all on function public.unarchive_quote(uuid, uuid, text) from public;
grant execute on function public.unarchive_quote(uuid, uuid, text) to authenticated;

revoke all on function public.delete_quote(uuid, uuid, text) from public;
grant execute on function public.delete_quote(uuid, uuid, text) to authenticated;
revoke all on function public.archive_quote(uuid, uuid, text) from public;
grant execute on function public.archive_quote(uuid, uuid, text) to authenticated;
