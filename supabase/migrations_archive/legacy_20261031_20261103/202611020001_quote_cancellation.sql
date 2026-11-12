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

  if next_status = 'sent' and previous_status = 'draft' then
    null;
  elsif next_status = 'cancelled' and previous_status = 'draft' then
    null;
  elsif next_status in ('accepted', 'rejected', 'cancelled')
        and previous_status = 'sent' then
    null;
  elsif next_status = 'expired'
        and previous_status = 'sent'
        and quote_row.expiry_date is not null
        and quote_row.expiry_date < current_date then
    null;
  elsif next_status = previous_status then
    return;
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

revoke all on function public.delete_quote_draft(uuid, uuid) from authenticated;
