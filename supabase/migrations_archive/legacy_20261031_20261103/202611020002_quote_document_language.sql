alter table public.quotes
  add column document_language text not null default 'ar'
  check (document_language in ('ar', 'en'));

create function public.save_quote_draft_with_language(
  target_quote_id uuid,
  target_organization_id uuid,
  quote_data jsonb,
  item_data jsonb,
  target_document_language text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_quote_id uuid;
begin
  if target_document_language not in ('ar', 'en') then
    raise exception 'Unsupported document language' using errcode = '22023';
  end if;

  saved_quote_id := public.save_quote_draft(
    target_quote_id,
    target_organization_id,
    quote_data,
    item_data
  );

  update public.quotes
  set document_language = target_document_language
  where id = saved_quote_id
    and organization_id = target_organization_id
    and status = 'draft';

  if not found then
    raise exception 'Saved quote is not editable' using errcode = '42501';
  end if;

  return saved_quote_id;
end;
$$;

revoke all on function public.save_quote_draft_with_language(uuid, uuid, jsonb, jsonb, text) from public;
grant execute on function public.save_quote_draft_with_language(uuid, uuid, jsonb, jsonb, text) to authenticated;
