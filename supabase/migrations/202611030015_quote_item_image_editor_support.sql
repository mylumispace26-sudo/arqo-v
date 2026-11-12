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
set search_path = ''
as $$
declare
  item jsonb;
  item_index integer := 0;
  image_path_value text;
  old_item_id uuid;
  saved_quote_id uuid;
begin
  if jsonb_typeof(item_data) <> 'array' or jsonb_array_length(item_data) < 1 then
    raise exception 'A quote must contain at least one item' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(item_data) as submitted(value)
    where nullif(submitted.value ->> 'existing_item_id', '') is not null
    group by submitted.value ->> 'existing_item_id'
    having count(*) > 1
  ) then
    raise exception 'An existing quote item cannot be reused more than once'
      using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(item_data)
  loop
    item_index := item_index + 1;
    image_path_value := nullif(btrim(coalesce(item ->> 'image_path', '')), '');
    old_item_id := nullif(item ->> 'existing_item_id', '')::uuid;

    if old_item_id is not null and (
      target_quote_id is null or not exists (
        select 1
        from public.quote_items old_item
        where old_item.id = old_item_id
          and old_item.quote_id = target_quote_id
          and old_item.organization_id = target_organization_id
      )
    ) then
      raise exception 'Existing quote item % does not belong to this draft', item_index
        using errcode = '42501';
    end if;

    if image_path_value is null then
      if old_item_id is null or not exists (
        select 1
        from public.quote_items old_item
        where old_item.id = old_item_id
          and old_item.quote_id = target_quote_id
          and old_item.organization_id = target_organization_id
          and old_item.image_path is null
          and old_item.product_id is not distinct from
            nullif(item ->> 'product_id', '')::uuid
      ) then
        raise exception 'البند رقم % لا يحتوي صورة. أضف صورة قبل حفظ البند الجديد.', item_index
          using errcode = '22023';
      end if;
      continue;
    end if;

    if public.quote_item_image_organization_id(image_path_value)
      is distinct from target_organization_id then
      raise exception 'صورة البند رقم % لا تخص هذه الشركة.', item_index
        using errcode = '42501';
    end if;
    if not exists (
      select 1
      from storage.objects stored_file
      where stored_file.bucket_id = 'quote-item-images'
        and stored_file.name = image_path_value
    ) then
      raise exception 'صورة البند رقم % غير موجودة في التخزين. أعد رفعها.', item_index
        using errcode = 'P0002';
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

  return saved_quote_id;
end;
$$;

revoke all on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) from public;
grant execute on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) to authenticated;
