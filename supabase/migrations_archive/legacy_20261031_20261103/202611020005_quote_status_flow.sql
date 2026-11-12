-- حالات عروض الأسعار: مسودة، قيد الاعتماد، تم الإرسال، تم التعميد.
-- مسار الحالة: مسودة ← قيد الاعتماد ← تم التعميد ← تم الإرسال.
-- "مقبول" تُحوَّل إلى "تم التعميد". إذا وُجدت عروض مرفوضة أو منتهية أو ملغاة يتوقف الترحيل
-- لأن تحويلها يحتاج قرارًا منك قبل التطبيق.

do $$
begin
  if exists (
    select 1 from public.quotes
    where status in ('rejected', 'expired', 'cancelled')
  ) then
    raise exception 'توجد عروض بحالات مرفوض أو منتهي أو ملغي. راجعها قبل تطبيق هذا الترحيل.';
  end if;
end;
$$;

alter table public.quotes drop constraint quotes_status_check;

update public.quotes set status = 'approved' where status = 'accepted';

alter table public.quotes
  add constraint quotes_status_check
  check (status in ('draft', 'pending_approval', 'sent', 'approved'));

-- الانتقالات المسموحة. التعميد للمالك والمدير والمسؤول فقط.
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

  previous_status := quote_row.status;

  if next_status = previous_status then
    return;
  elsif next_status = 'pending_approval' and previous_status = 'draft' then
    null;
  elsif next_status = 'draft' and previous_status = 'pending_approval' then
    null;
  elsif next_status = 'approved' and previous_status = 'pending_approval' then
    if actor_role not in ('owner', 'admin', 'manager') then
      raise exception 'Insufficient permission to approve a quote' using errcode = '42501';
    end if;
  elsif next_status = 'sent' and previous_status = 'approved' then
    null;
  else
    raise exception 'Invalid quote status transition' using errcode = '22023';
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

-- إحصاءات الحالات الأربع. الدالة غير مستخدمة في الواجهة الحالية، لذلك يمكن إعادة تعريف أعمدتها.
drop function public.get_quote_stats(uuid);

create function public.get_quote_stats(target_organization_id uuid)
returns table (
  total_count bigint,
  total_value numeric,
  draft_count bigint,
  pending_count bigint,
  sent_count bigint,
  approved_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(target_organization_id) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  return query
  select
    count(*)::bigint,
    coalesce(sum(quote.grand_total), 0)::numeric,
    count(*) filter (where quote.status = 'draft')::bigint,
    count(*) filter (where quote.status = 'pending_approval')::bigint,
    count(*) filter (where quote.status = 'sent')::bigint,
    count(*) filter (where quote.status = 'approved')::bigint
  from public.quotes quote
  where quote.organization_id = target_organization_id;
end;
$$;

revoke all on function public.get_quote_stats(uuid) from public;
grant execute on function public.get_quote_stats(uuid) to authenticated;
