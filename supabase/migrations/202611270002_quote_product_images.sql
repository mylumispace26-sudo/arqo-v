begin;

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
  item_image_path text;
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
    linked_product_id := nullif(
      btrim(coalesce(source_item ->> 'product_id', '')),
      ''
    )::uuid;
    item_name := btrim(coalesce(source_item ->> 'name', ''));
    item_image_path := nullif(btrim(coalesce(source_item ->> 'image_path', '')), '');

    if linked_product_id is null then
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
        insert into public.products (
          organization_id,
          sku,
          name_ar,
          description,
          unit,
          sale_price,
          currency_code,
          tax_rate,
          image_path,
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
          case
            when item_image_path like target_organization_id::text || '/items/%'
              and exists (
                select 1
                from storage.objects stored_file
                where stored_file.bucket_id = 'quote-item-images'
                  and stored_file.name = item_image_path
              )
              then item_image_path
            else null
          end,
          true
        )
        returning id into linked_product_id;
      end if;
    end if;

    if linked_product_id is not null and item_image_path is not null then
      update public.products product
      set image_path = item_image_path,
          updated_at = now()
      where product.id = linked_product_id
        and product.organization_id = target_organization_id
        and product.image_path is null
        and item_image_path like target_organization_id::text || '/items/%'
        and exists (
          select 1
          from storage.objects stored_file
          where stored_file.bucket_id = 'quote-item-images'
            and stored_file.name = item_image_path
        );
    end if;

    linked_items := linked_items || jsonb_build_array(
      jsonb_set(source_item, '{product_id}', to_jsonb(linked_product_id::text), true)
    );
  end loop;

  return linked_items;
end;
$function$;

revoke all on function public.sync_quote_item_products(uuid, jsonb) from public, anon, authenticated;

do $backfill$
declare
  quote_item_row record;
  linked_item jsonb;
begin
  for quote_item_row in
    select
      item.id,
      item.organization_id,
      item.product_id,
      item.name_snapshot,
      item.description_snapshot,
      item.sku_snapshot,
      item.unit_snapshot,
      item.unit_price,
      item.tax_rate,
      item.image_path
    from public.quote_items item
    where item.image_path is not null
      or item.product_id is null
    order by item.organization_id, item.created_at, item.id
  loop
    linked_item := public.sync_quote_item_products(
      quote_item_row.organization_id,
      jsonb_build_array(
        jsonb_build_object(
          'product_id', quote_item_row.product_id,
          'name', quote_item_row.name_snapshot,
          'description', quote_item_row.description_snapshot,
          'sku', quote_item_row.sku_snapshot,
          'unit', quote_item_row.unit_snapshot,
          'unit_price', quote_item_row.unit_price,
          'tax_rate', quote_item_row.tax_rate,
          'image_path', quote_item_row.image_path
        )
      )
    ) -> 0;

    update public.quote_items
    set product_id = (linked_item ->> 'product_id')::uuid
    where id = quote_item_row.id
      and organization_id = quote_item_row.organization_id
      and product_id is null;
  end loop;
end;
$backfill$;

commit;
