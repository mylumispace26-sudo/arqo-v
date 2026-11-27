begin;

create index if not exists products_organization_normalized_name_idx
  on public.products (
    organization_id,
    lower(btrim(regexp_replace(name_ar, '[[:space:]]+', ' ', 'g')))
  );

-- يربط البنود الحرة بالمنتج المطابق أو ينشئ منتجًا جديدًا داخل معاملة حفظ العرض نفسها.
create or replace function public.sync_quote_item_products(
  target_organization_id uuid,
  source_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  source_item jsonb;
  linked_items jsonb := '[]'::jsonb;
  item_name text;
  normalized_name text;
  item_sku text;
  linked_product_id uuid;
begin
  if jsonb_typeof(source_items) <> 'array' then
    raise exception 'Quote items must be an array' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('quote-products:' || target_organization_id::text, 0)
  );

  for source_item in select value from jsonb_array_elements(source_items)
  loop
    linked_product_id := null;

    if nullif(btrim(coalesce(source_item ->> 'product_id', '')), '') is not null then
      linked_items := linked_items || jsonb_build_array(source_item);
      continue;
    end if;

    item_name := btrim(coalesce(source_item ->> 'name', ''));
    if char_length(item_name) not between 1 and 180 then
      raise exception 'Invalid item description' using errcode = '22023';
    end if;

    normalized_name := lower(
      btrim(regexp_replace(item_name, '[[:space:]]+', ' ', 'g'))
    );
    item_sku := nullif(btrim(coalesce(source_item ->> 'sku', '')), '');

    if item_sku is not null then
      select product.id
      into linked_product_id
      from public.products product
      where product.organization_id = target_organization_id
        and lower(product.sku) = lower(item_sku)
      order by product.created_at, product.id
      limit 1;
    end if;

    if linked_product_id is null then
      select product.id
      into linked_product_id
      from public.products product
      where product.organization_id = target_organization_id
        and lower(btrim(regexp_replace(product.name_ar, '[[:space:]]+', ' ', 'g'))) =
          normalized_name
      order by product.created_at, product.id
      limit 1;
    end if;

    if linked_product_id is null then
      begin
        insert into public.products (
          organization_id,
          sku,
          name_ar,
          description,
          unit,
          sale_price,
          currency_code,
          tax_rate,
          is_active
        )
        values (
          target_organization_id,
          item_sku,
          regexp_replace(item_name, '[[:space:]]+', ' ', 'g'),
          nullif(btrim(coalesce(source_item ->> 'description', '')), ''),
          coalesce(nullif(btrim(source_item ->> 'unit'), ''), 'قطعة'),
          coalesce(nullif(source_item ->> 'unit_price', '')::numeric, 0),
          coalesce(
            (
              select settings.currency_code
              from public.quote_settings settings
              where settings.organization_id = target_organization_id
            ),
            'SAR'
          ),
          coalesce(nullif(source_item ->> 'tax_rate', '')::numeric, 0),
          true
        )
        returning id into linked_product_id;
      exception
        when unique_violation then
          select product.id
          into linked_product_id
          from public.products product
          where product.organization_id = target_organization_id
            and (
              (item_sku is not null and lower(product.sku) = lower(item_sku))
              or lower(
                btrim(regexp_replace(product.name_ar, '[[:space:]]+', ' ', 'g'))
              ) = normalized_name
            )
          order by
            case when item_sku is not null and lower(product.sku) = lower(item_sku) then 0 else 1 end,
            product.created_at,
            product.id
          limit 1;

          if linked_product_id is null then
            raise;
          end if;
      end;
    end if;

    linked_items := linked_items || jsonb_build_array(
      jsonb_set(source_item, '{product_id}', to_jsonb(linked_product_id::text), true)
    );
  end loop;

  return linked_items;
end;
$function$;

revoke all on function public.sync_quote_item_products(uuid, jsonb) from public, anon, authenticated;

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

  item_data := public.sync_quote_item_products(target_organization_id, item_data);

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

revoke all on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) from public, anon;
grant execute on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) to authenticated;

-- استيراد البنود الحرة من جميع العروض الحالية وربطها بالمنتجات، دون الإخلال بلقطات العرض.
do $backfill$
declare
  quote_item_row record;
  linked_item jsonb;
begin
  for quote_item_row in
    select
      item.id,
      item.organization_id,
      item.name_snapshot,
      item.description_snapshot,
      item.sku_snapshot,
      item.unit_snapshot,
      item.unit_price,
      item.tax_rate
    from public.quote_items item
    where item.product_id is null
    order by item.organization_id, item.created_at, item.id
  loop
    linked_item := public.sync_quote_item_products(
      quote_item_row.organization_id,
      jsonb_build_array(
        jsonb_build_object(
          'name', quote_item_row.name_snapshot,
          'description', quote_item_row.description_snapshot,
          'sku', quote_item_row.sku_snapshot,
          'unit', quote_item_row.unit_snapshot,
          'unit_price', quote_item_row.unit_price,
          'tax_rate', quote_item_row.tax_rate
        )
      )
    ) -> 0;

    update public.quote_items
    set product_id = (linked_item ->> 'product_id')::uuid
    where id = quote_item_row.id
      and organization_id = quote_item_row.organization_id;
  end loop;
end;
$backfill$;

commit;
