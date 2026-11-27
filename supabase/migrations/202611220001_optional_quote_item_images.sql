create or replace function public.save_quote_draft_with_images(
  target_quote_id uuid,
  target_organization_id uuid,
  quote_data jsonb,
  item_data jsonb,
  target_document_language text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  item jsonb;
  item_index integer := 0;
  image_path_value text;
  saved_quote_id uuid;
  delivery_days_text text;
  delivery_days_value smallint;
  permission_allowed boolean := false;
begin
  if pg_catalog.to_regprocedure('public.has_permission(uuid,text)') is not null then
    execute 'select public.has_permission($1, $2)'
      into permission_allowed
      using target_organization_id, case when target_quote_id is null then 'quotes.create' else 'quotes.edit' end;
  elsif pg_catalog.to_regprocedure('public.can_write_quote_images(uuid)') is not null then
    execute 'select public.can_write_quote_images($1)'
      into permission_allowed
      using target_organization_id;
  elsif pg_catalog.to_regprocedure('public.is_org_member(uuid)') is not null then
    execute 'select public.is_org_member($1)'
      into permission_allowed
      using target_organization_id;
  end if;

  if not coalesce(permission_allowed, false) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if jsonb_typeof(item_data) <> 'array' or jsonb_array_length(item_data) < 1 then
    raise exception 'A quote must contain at least one item' using errcode = '22023';
  end if;

  delivery_days_text := nullif(btrim(coalesce(quote_data ->> 'delivery_days', '')), '');
  if delivery_days_text is not null then
    if delivery_days_text !~ '^[0-9]{1,3}$' or delivery_days_text::integer > 365 then
      raise exception 'Delivery days must be between 0 and 365.' using errcode = '22023';
    end if;
    delivery_days_value := delivery_days_text::smallint;
  end if;

  for item in select value from jsonb_array_elements(item_data)
  loop
    item_index := item_index + 1;
    image_path_value := nullif(btrim(coalesce(item ->> 'image_path', '')), '');

    if image_path_value is not null then
      if public.quote_item_image_organization_id(image_path_value) is distinct from target_organization_id then
        raise exception 'Quote item image % does not belong to this organization.', item_index using errcode = '42501';
      end if;
      if not exists (
        select 1 from storage.objects stored_file
        where stored_file.bucket_id = 'quote-item-images'
          and stored_file.name = image_path_value
      ) then
        raise exception 'Quote item image % was not found in storage.', item_index using errcode = 'P0002';
      end if;
    end if;
  end loop;

  saved_quote_id := public.save_quote_draft_with_language(
    target_quote_id,
    target_organization_id,
    quote_data,
    item_data,
    target_document_language
  );

  update public.quote_items quote_item
  set image_path = nullif(btrim(item_data -> (quote_item.position - 1) ->> 'image_path'), '')
  where quote_item.quote_id = saved_quote_id
    and quote_item.organization_id = target_organization_id;

  update public.quotes saved_quote
  set delivery_days = delivery_days_value
  where saved_quote.id = saved_quote_id
    and saved_quote.organization_id = target_organization_id;

  return saved_quote_id;
end;
$function$;
