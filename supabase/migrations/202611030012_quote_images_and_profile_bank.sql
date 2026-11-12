-- Consolidated legacy source: 202611020010_quote_item_images.sql
-- صور بنود عروض الأسعار: كل بند في مسودة جديدة أو معدّلة يجب أن يملك صورة فعلية.
-- يعتمد على: 202611010001 (quote_items, save_quote_draft)، 202611020002 (save_quote_draft_with_language)،
--            202611020004 (quote_items.image_path)، و202610310001 (is_org_member، org_memberships).
--
-- المبادئ:
-- - صورة كل بند ملف مستقل في bucket خاص، مسار الملف يبدأ بمعرف الشركة. التطبيق ينسخ صورة المنتج
--   إلى ملف جديد عند الحفظ، فلا يتغير بند العرض عند تغيير صورة المنتج الأصلية.
-- - هذه الدالة لا تقبل المسودة إلا إذا كانت كل الصور موجودة فعلًا في التخزين وتخص الشركة نفسها.
-- - العروض القديمة لا تُعدَّل؛ بنودها بلا صورة تبقى كما هي وتُعرض بعبارة "بدون صورة".
-- - لا توجد سياسة حذف للصور، ولا يحذف هذا الترحيل أي شيء.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'quote-item-images', 'quote-item-images', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create function public.quote_item_image_organization_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(object_name))[1])::uuid
  end;
$$;

-- الأدوار التي تحفظ عروض الأسعار: المالك والمدير والمسؤول والعضو.
create function public.can_write_quote_images(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
      and membership.role in ('owner', 'admin', 'manager', 'member')
  );
$$;

revoke all on function public.can_write_quote_images(uuid) from public;
grant execute on function public.can_write_quote_images(uuid) to authenticated;

create policy "Company members can read quote item images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'quote-item-images'
    and public.is_org_member(public.quote_item_image_organization_id(name))
  );

create policy "Quote writers can upload quote item images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'quote-item-images'
    and public.can_write_quote_images(public.quote_item_image_organization_id(name))
  );

-- لا توجد سياسات تحديث أو حذف لصور البنود.

-- يحفظ المسودة ويضع صورة كل بند من مسار الصورة المرسل (لا من صورة المنتج).
-- يرفض الحفظ إن نقصت صورة بند أو لم تكن موجودة في التخزين أو تخص شركة أخرى.
create function public.save_quote_draft_with_images(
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
  saved_quote_id uuid;
begin
  if jsonb_typeof(item_data) <> 'array' or jsonb_array_length(item_data) < 1 then
    raise exception 'A quote must contain at least one item' using errcode = '22023';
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

  return saved_quote_id;
end;
$$;

revoke all on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) from public;
grant execute on function public.save_quote_draft_with_images(uuid, uuid, jsonb, jsonb, text) to authenticated;


-- Consolidated legacy source: 202611020011_profile_bank_columns.sql
-- إصلاح أعمدة البنك في الملف الشخصي.
-- يعتمد على: 202611010003_profiles_and_company_settings.sql (جدول profiles) و 202611020007_quote_letterhead.sql.
--
-- السبب: دالة snapshot_quote_company_details (في 202611020003 و 202611020007) تقرأ profiles.bank_name
-- وبقية أعمدة البنك. إن لم توجد هذه الأعمدة تفشل كل عملية حفظ لعرض سعر، لأن الدالة تعمل عند الإدراج والتعديل.
--
-- هذا الترحيل يضيف الأعمدة فقط، بصيغة آمنة لإعادة التشغيل (if not exists)، ولا يغيّر الدالة ولا البيانات.
-- لا يحذف شيئًا، ولا يعدّل أي صف موجود.

alter table public.profiles
  add column if not exists bank_name text
    check (bank_name is null or char_length(bank_name) <= 160),
  add column if not exists bank_account_name text
    check (bank_account_name is null or char_length(bank_account_name) <= 160),
  add column if not exists bank_account_number text
    check (bank_account_number is null or char_length(bank_account_number) <= 64),
  add column if not exists bank_iban text
    check (bank_iban is null or char_length(bank_iban) <= 34);
