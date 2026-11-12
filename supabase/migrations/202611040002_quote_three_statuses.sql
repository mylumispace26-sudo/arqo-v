-- Quotes use three statuses only: draft (قيد الإعداد) -> sent (تم الإرسال) -> approved (تم الاعتماد).
-- pending_approval is retired; any quote still in it returns to draft. No rows are deleted.

update public.quotes
set status = 'draft',
    updated_at = now()
where status = 'pending_approval';

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.quotes'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) ilike '%pending_approval%'
  loop
    execute format('alter table public.quotes drop constraint %I', constraint_name);
  end loop;
end;
$$;

alter table public.quotes
  drop constraint if exists quotes_status_check;

alter table public.quotes
  add constraint quotes_status_check
  check (status in ('draft', 'sent', 'approved'));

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

  if next_status not in ('draft', 'sent', 'approved') then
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
    -- Members follow the forward flow, and may pull a sent quote back to draft.
    if not (
      (previous_status = 'draft' and next_status = 'sent')
      or (previous_status = 'sent' and next_status = 'approved')
      or (previous_status = 'sent' and next_status = 'draft')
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

revoke all on function public.change_quote_status(uuid, uuid, text) from public, anon;
grant execute on function public.change_quote_status(uuid, uuid, text) to authenticated;
