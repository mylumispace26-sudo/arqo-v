-- مدة التوريد كحقل مستقل في عرض السعر بدل كتابتها داخل نص الشروط.

alter table public.quotes
  add column if not exists delivery_days smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'quotes_delivery_days_check'
      and conrelid = 'public.quotes'::regclass
  ) then
    alter table public.quotes
      add constraint quotes_delivery_days_check
      check (delivery_days is null or delivery_days between 0 and 365);
  end if;
end;
$$;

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
begin
  if jsonb_typeof(item_data) <> 'array' or jsonb_array_length(item_data) < 1 then
    raise exception 'A quote must contain at least one item' using errcode = '22023';
  end if;

  delivery_days_text := nullif(btrim(coalesce(quote_data ->> 'delivery_days', '')), '');
  if delivery_days_text is not null then
    if delivery_days_text !~ '^[0-9]{1,3}$' or delivery_days_text::integer > 365 then
      raise exception 'مدة التوريد يجب أن تكون عدد أيام بين 0 و365.' using errcode = '22023';
    end if;
    delivery_days_value := delivery_days_text::smallint;
  end if;

  for item in select value from jsonb_array_elements(item_data)
  loop
    item_index := item_index + 1;
    image_path_value := nullif(btrim(coalesce(item ->> 'image_path', '')), '');

    if image_path_value is null then
      raise exception 'البند رقم % لا يحتوي صورة. كل بند يجب أن يملك صورة قبل الحفظ.', item_index
        using errcode = '22023';
    end if;
    if public.quote_item_image_organization_id(image_path_value) is distinct from target_organization_id then
      raise exception 'صورة البند رقم % لا تخص هذه الشركة.', item_index using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects stored_file
      where stored_file.bucket_id = 'quote-item-images'
        and stored_file.name = image_path_value
    ) then
      raise exception 'صورة البند رقم % غير موجودة في التخزين. أعد رفعها.', item_index using errcode = 'P0002';
    end if;
  end loop;

  saved_quote_id := public.save_quote_draft_with_language(
    target_quote_id,
    target_organization_id,
    quote_data,
    item_data,
    target_document_language
  );

  -- الدالة الأصلية تُرقّم البنود من 1، والمصفوفة تبدأ من 0، فنطابق position - 1.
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
