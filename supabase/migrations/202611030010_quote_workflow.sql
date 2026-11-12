-- Consolidated legacy source: 202611020001_quote_cancellation.sql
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


-- Consolidated legacy source: 202611020002_quote_document_language.sql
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


-- Consolidated legacy source: 202611020003_quote_document_company_fields.sql
-- بيانات تظهر في مستند عرض السعر:
-- - الاسم الإنجليزي للشركة (من إعدادات العروض).
-- - الرقم الضريبي والسجل التجاري والعنوان (من ملف الشركة).
-- - اسم منشئ العرض وبيانات حسابه البنكي (من ملفه الشخصي فقط).
-- تُنسخ إلى لقطة العرض عند حفظه، فلا تتغير العروض القديمة عند تعديل الملف لاحقًا.

alter table public.quote_settings
  add column company_name_en text
    check (company_name_en is null or char_length(company_name_en) <= 160);

alter table public.profiles
  add column bank_name text
    check (bank_name is null or char_length(bank_name) <= 160),
  add column bank_account_name text
    check (bank_account_name is null or char_length(bank_account_name) <= 160),
  add column bank_account_number text
    check (bank_account_number is null or char_length(bank_account_number) <= 64),
  add column bank_iban text
    check (bank_iban is null or char_length(bank_iban) <= 34);

create function public.snapshot_quote_company_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  organization_details jsonb;
  settings_details jsonb;
  signatory_details jsonb;
begin
  select jsonb_strip_nulls(jsonb_build_object(
    'trade_name', organization.trade_name,
    'tax_number', organization.tax_number,
    'commercial_registration', organization.commercial_registration,
    'national_address', organization.national_address,
    'city', organization.city,
    'country', organization.country
  ))
  into organization_details
  from public.organizations organization
  where organization.id = new.organization_id;

  select jsonb_strip_nulls(jsonb_build_object(
    'name_en', settings.company_name_en
  ))
  into settings_details
  from public.quote_settings settings
  where settings.organization_id = new.organization_id;

  -- منشئ العرض يوقّع المستند، وحسابه البنكي يُعرض من ملفه الشخصي فقط.
  select jsonb_strip_nulls(jsonb_build_object(
    'name', profile.full_name,
    'bank_name', profile.bank_name,
    'bank_account_name', profile.bank_account_name,
    'bank_account_number', profile.bank_account_number,
    'bank_iban', profile.bank_iban
  ))
  into signatory_details
  from public.profiles profile
  where profile.id = new.created_by;

  new.company_snapshot := new.company_snapshot
    || coalesce(organization_details, '{}'::jsonb)
    || coalesce(settings_details, '{}'::jsonb)
    || jsonb_build_object('signatory', coalesce(signatory_details, '{}'::jsonb));
  return new;
end;
$$;

create trigger snapshot_quote_company_details
  before insert or update of company_snapshot
  on public.quotes
  for each row execute function public.snapshot_quote_company_details();


-- Consolidated legacy source: 202611020004_quote_item_product_images.sql
-- صور المنتجات في عروض الأسعار.
-- يعتمد على: 202611010005_product_library.sql (عمود products.image_path).
-- الصورة تُنسخ إلى بند العرض عند إدراج البند، فلا تتغير صورة العرض القديم عند تغيير صورة المنتج لاحقًا.
-- الملفات في bucket خاص؛ تُقرأ بروابط موقّتة من الخادم وقت العرض، ولا تُحفظ الروابط.

alter table public.quote_items
  add column image_path text check (image_path is null or char_length(image_path) <= 500);

create function public.snapshot_quote_item_image()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.product_id is not null then
    select product.image_path into new.image_path
    from public.products product
    where product.id = new.product_id
      and product.organization_id = new.organization_id;
  end if;
  return new;
end;
$$;

create trigger snapshot_quote_item_image
  before insert on public.quote_items
  for each row execute function public.snapshot_quote_item_image();

-- المجلد الأول في المسار هو معرف الشركة. CASE يضمن عدم تحويل أسماء المجلدات غير الصالحة إلى uuid.
create function public.product_image_organization_id(object_name text)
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

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', false)
on conflict (id) do nothing;

-- المسار يبدأ بمعرف الشركة: {organization_id}/{product_id}/{file}
create policy "Company members can read product images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'product-images'
    and public.is_org_member(public.product_image_organization_id(name))
  );

create policy "Company operators can upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and public.has_org_permission(public.product_image_organization_id(name), 'manage_operations')
  );

create policy "Company operators can replace product images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_org_permission(public.product_image_organization_id(name), 'manage_operations')
  );

create policy "Company operators can delete product images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_org_permission(public.product_image_organization_id(name), 'manage_operations')
  );


-- Consolidated legacy source: 202611020005_quote_status_flow.sql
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


-- Consolidated legacy source: 202611020006_customer_contact_person.sql
-- المسؤول عن العميل (جهة الاتصال). حقل مطلوب في الواجهة عند إنشاء العميل وتعديله.
-- وتُنسخ إلى لقطة عروض الأسعار مع بيانات العميل، فلا تتغير العروض القديمة عند تعديل العميل لاحقًا.
-- يعتمد على: 202611010006_customer_management.sql.

alter table public.customers
  add column if not exists contact_person text
    check (contact_person is null or char_length(contact_person) <= 120);

create or replace function public.snapshot_quote_customer_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  customer_details jsonb;
begin
  if new.customer_id is null then
    return new;
  end if;

  select jsonb_strip_nulls(jsonb_build_object(
    'trade_name', customer.trade_name,
    'customer_type', customer.customer_type,
    'contact_person', customer.contact_person,
    'website', customer.website,
    'country', customer.country,
    'city', customer.city,
    'commercial_registration', customer.commercial_registration,
    'national_address', customer.national_address
  ))
  into customer_details
  from public.customers customer
  where customer.id = new.customer_id
    and customer.organization_id = new.organization_id;

  new.customer_snapshot := new.customer_snapshot || coalesce(customer_details, '{}'::jsonb);
  return new;
end;
$$;


-- Consolidated legacy source: 202611020007_quote_letterhead.sql
-- ترويسة عرض السعر: بيانات الشركة بالعربية والإنجليزية (الاسم، السجل التجاري، الرقم الضريبي، العنوان).
-- تُدار من إعدادات عروض الأسعار، وتُنسخ إلى لقطة كل عرض عند حفظه.
-- يعتمد على: 202611020003_quote_document_company_fields.sql (يعيد تعريف دالة اللقطة).

alter table public.quote_settings
  add column letterhead jsonb not null default '{}'::jsonb
    check (jsonb_typeof(letterhead) = 'object');

create or replace function public.snapshot_quote_company_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  organization_details jsonb;
  settings_details jsonb;
  letterhead_details jsonb;
  signatory_details jsonb;
begin
  select jsonb_strip_nulls(jsonb_build_object(
    'trade_name', organization.trade_name,
    'tax_number', organization.tax_number,
    'commercial_registration', organization.commercial_registration,
    'national_address', organization.national_address,
    'city', organization.city,
    'country', organization.country
  ))
  into organization_details
  from public.organizations organization
  where organization.id = new.organization_id;

  select jsonb_strip_nulls(jsonb_build_object(
    'name_en', settings.company_name_en
  )), settings.letterhead
  into settings_details, letterhead_details
  from public.quote_settings settings
  where settings.organization_id = new.organization_id;

  -- منشئ العرض يوقّع المستند، وحسابه البنكي يُعرض من ملفه الشخصي فقط.
  select jsonb_strip_nulls(jsonb_build_object(
    'name', profile.full_name,
    'bank_name', profile.bank_name,
    'bank_account_name', profile.bank_account_name,
    'bank_account_number', profile.bank_account_number,
    'bank_iban', profile.bank_iban
  ))
  into signatory_details
  from public.profiles profile
  where profile.id = new.created_by;

  new.company_snapshot := new.company_snapshot
    || coalesce(organization_details, '{}'::jsonb)
    || coalesce(settings_details, '{}'::jsonb)
    || jsonb_build_object('letterhead', coalesce(letterhead_details, '{}'::jsonb))
    || jsonb_build_object('signatory', coalesce(signatory_details, '{}'::jsonb));
  return new;
end;
$$;


-- Consolidated legacy source: 202611020008_quote_manual_status_and_delete.sql
-- صلاحيات الحالات والحذف والأرشفة في عروض الأسعار.
-- يعتمد على: 202611020005_quote_status_flow.sql (يتحقق منه الترحيل قبل التنفيذ).
--
-- الصلاحيات:
-- - المالك والمدير والمسؤول: تغيير أي حالة، والتعميد، وحذف المسودات، والأرشفة.
-- - العضو: تغيير الحالات التشغيلية فقط (مسودة ↔ قيد الاعتماد، تم التعميد ← تم الإرسال)، دون تعميد أو حذف أو أرشفة.
-- الحذف النهائي للمسودات فقط، ويتطلب سببًا. العروض المرسلة والمعتمدة تُؤرشف ولا تُحذف.
-- الترحيل لا يحذف أي سجل تاريخ ولا بيانات عروض: الحذف يقتصر على مسودة واحدة يطلبها المستخدم صراحةً.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.quotes'::regclass
      and conname = 'quotes_status_check'
      and pg_get_constraintdef(oid) like '%pending_approval%'
  ) then
    raise exception 'طبّق ترحيل 202611020005_quote_status_flow.sql أولًا.';
  end if;
end;
$$;

-- حقول الأرشفة: لا تغيّر الحالة ولا تحذف شيئًا، وتُخفي العرض من القائمة الافتراضية فقط.
alter table public.quotes
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users (id) on delete set null,
  add column archive_reason text
    check (archive_reason is null or char_length(btrim(archive_reason)) between 3 and 500),
  add constraint quotes_archive_consistency
    check ((archived_at is null) = (archive_reason is null));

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

  if next_status not in ('draft', 'pending_approval', 'sent', 'approved') then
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
    -- العضو: الانتقالات التشغيلية فقط.
    if not (
      (previous_status = 'draft' and next_status = 'pending_approval')
      or (previous_status = 'pending_approval' and next_status = 'draft')
      or (previous_status = 'approved' and next_status = 'sent')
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

-- حذف مسودة نهائيًا بعد تأكيد المستخدم، مع سبب يُسجَّل في سجل التدقيق.
-- العروض غير المسودة لا تُحذف: تُؤرشف عبر archive_quote.
create or replace function public.delete_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  delete_reason text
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
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(delete_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الحذف مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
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

  if quote_row.status <> 'draft' then
    raise exception 'Only draft quotes can be deleted. Archive the quote instead.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.deleted', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(delete_reason)
    )
  );

  -- المسودة لم تُرسل بعد؛ بنودها وسجلها يُحذفان معها بقيود الحذف المتتالي.
  delete from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id;
end;
$$;

-- أرشفة العرض: لا تحذف بيانات ولا بنودًا ولا سجلًا؛ تُسجّل الهوية والتوقيت والسبب.
create function public.archive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  archive_reason_value text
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
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(archive_reason_value, ''))) not between 3 and 500 then
    raise exception 'سبب الأرشفة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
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
    raise exception 'Quote is already archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = now(),
      archived_by = current_user_id,
      archive_reason = btrim(archive_reason_value),
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'archived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(archive_reason_value))
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.archived', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(archive_reason_value)
    )
  );
end;
$$;

-- الإجراء القديم لحذف أي عرض لم يعد مسموحًا.
drop function if exists public.delete_quote(uuid, uuid);

-- استعادة عرض مؤرشف: تحتفظ بحالته السابقة كما هي، ولا تعيده إلى المسودة. تُسجَّل الهوية والتوقيت والسبب.
create function public.unarchive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  restore_reason text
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
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(restore_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الاستعادة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager') then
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

  if quote_row.archived_at is null then
    raise exception 'Quote is not archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = null,
      archived_by = null,
      archive_reason = null,
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'unarchived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(restore_reason), 'archived_reason', quote_row.archive_reason)
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.unarchived', 'quote',
    target_quote_id::text,
    jsonb_build_object('quote_number', quote_row.quote_number, 'status', quote_row.status, 'reason', btrim(restore_reason))
  );
end;
$$;

revoke all on function public.unarchive_quote(uuid, uuid, text) from public;
grant execute on function public.unarchive_quote(uuid, uuid, text) to authenticated;

revoke all on function public.delete_quote(uuid, uuid, text) from public;
grant execute on function public.delete_quote(uuid, uuid, text) to authenticated;
revoke all on function public.archive_quote(uuid, uuid, text) from public;
grant execute on function public.archive_quote(uuid, uuid, text) to authenticated;
