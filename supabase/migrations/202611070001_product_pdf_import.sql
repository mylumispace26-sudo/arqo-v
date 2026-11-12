-- استيراد المنتجات من ملفات PDF: جداول الحالة والعناصر والصور وسجل التدقيق.
-- القراءة مسموحة لمن يملك products.view. الكتابة لا تتم إلا عبر دوال security definer تتحقق من الصلاحية.
-- لا يُنشأ أي منتج إلا عند approve_product_import_job ثم import_product_import_batch بعد اعتماد صريح.

begin;

-- =====================================================
-- 1. الجداول
-- =====================================================

create table public.product_import_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  status text not null default 'draft'
    check (status in ('draft', 'review', 'importing', 'completed', 'cancelled')),
  default_currency_code text not null default 'SAR' check (default_currency_code ~ '^[A-Z]{3}$'),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  completed_at timestamptz,
  imported_count integer not null default 0 check (imported_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create table public.product_import_files (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  storage_path text not null unique check (char_length(storage_path) <= 500),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  page_count integer not null check (page_count between 1 and 300),
  status text not null default 'uploaded' check (status in ('uploaded', 'extracted', 'failed')),
  scanned_pages integer not null default 0 check (scanned_pages >= 0),
  error_message text check (error_message is null or char_length(error_message) <= 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (job_id, organization_id) references public.product_import_jobs (id, organization_id) on delete cascade
);

create index product_import_files_org_sha_idx on public.product_import_files (organization_id, sha256);

create table public.product_import_images (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  file_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  storage_path text not null unique check (char_length(storage_path) <= 500),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg')),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  kind text not null default 'unknown' check (kind in ('product', 'logo', 'illustration', 'unknown')),
  bbox jsonb not null default '{}'::jsonb,
  linked_item_id uuid,
  link_status text not null default 'none' check (link_status in ('none', 'auto', 'manual')),
  link_confidence numeric(4,3) check (link_confidence is null or (link_confidence >= 0 and link_confidence <= 1)),
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (job_id, organization_id) references public.product_import_jobs (id, organization_id) on delete cascade,
  foreign key (file_id, organization_id) references public.product_import_files (id, organization_id) on delete cascade
);

create table public.product_import_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  file_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  row_index integer not null check (row_index >= 0),
  name_ar text check (name_ar is null or char_length(name_ar) <= 180),
  name_en text check (name_en is null or char_length(name_en) <= 180),
  sku text check (sku is null or char_length(sku) <= 80),
  model text check (model is null or char_length(model) <= 80),
  barcode text check (barcode is null or char_length(barcode) <= 80),
  description text check (description is null or char_length(description) <= 2000),
  category_name text check (category_name is null or char_length(category_name) <= 120),
  manufacturer text check (manufacturer is null or char_length(manufacturer) <= 120),
  supplier_name text check (supplier_name is null or char_length(supplier_name) <= 120),
  purchase_price numeric(18,4) check (purchase_price is null or purchase_price >= 0),
  sale_price numeric(18,4) check (sale_price is null or sale_price >= 0),
  currency_code text check (currency_code is null or currency_code ~ '^[A-Z]{3}$'),
  tax_rate numeric(7,4) check (tax_rate is null or (tax_rate >= 0 and tax_rate <= 100)),
  tax_label text check (tax_label is null or char_length(tax_label) <= 80),
  unit text check (unit is null or char_length(unit) <= 40),
  quantity numeric(14,3) check (quantity is null or quantity >= 0),
  specs text check (specs is null or char_length(specs) <= 4000),
  dimensions text check (dimensions is null or char_length(dimensions) <= 200),
  weight text check (weight is null or char_length(weight) <= 200),
  warranty text check (warranty is null or char_length(warranty) <= 200),
  field_sources jsonb not null default '{}'::jsonb,
  confidence numeric(4,3) not null default 0 check (confidence >= 0 and confidence <= 1),
  review_reasons text[] not null default '{}',
  matched_product_id uuid,
  match_reason text check (match_reason is null or char_length(match_reason) <= 200),
  decision text not null default 'pending' check (decision in ('pending', 'create', 'link', 'skip')),
  decision_error text check (decision_error is null or char_length(decision_error) <= 300),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  product_id uuid,
  imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (job_id, organization_id) references public.product_import_jobs (id, organization_id) on delete cascade,
  foreign key (file_id, organization_id) references public.product_import_files (id, organization_id) on delete cascade,
  foreign key (matched_product_id, organization_id) references public.products (id, organization_id) on delete set null (matched_product_id),
  foreign key (product_id, organization_id) references public.products (id, organization_id) on delete set null (product_id),
  constraint product_import_items_link_needs_match check (decision <> 'link' or matched_product_id is not null),
  constraint product_import_items_create_needs_name check (decision <> 'create' or (name_ar is not null and char_length(btrim(name_ar)) > 0))
);

create index product_import_items_job_idx on public.product_import_items (job_id, decision);
create index product_import_items_org_sku_idx on public.product_import_items (organization_id, lower(sku));

-- العلاقة من الصورة إلى البند: مفتاح مركب يمنع ربط صورة بمنتج من شركة أخرى.
alter table public.product_import_images
  add constraint product_import_images_item_fk
  foreign key (linked_item_id, organization_id) references public.product_import_items (id, organization_id) on delete set null (linked_item_id);

alter table public.product_import_items
  add constraint product_import_items_product_fk
  foreign key (product_id, organization_id) references public.products (id, organization_id) on delete set null (product_id);

create table public.product_import_history (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (job_id, organization_id) references public.product_import_jobs (id, organization_id) on delete cascade
);

create index product_import_history_job_idx on public.product_import_history (job_id, created_at);

-- =====================================================
-- 2. RLS: القراءة بصلاحية products.view، ولا كتابة مباشرة
-- =====================================================

alter table public.product_import_jobs enable row level security;
alter table public.product_import_files enable row level security;
alter table public.product_import_images enable row level security;
alter table public.product_import_items enable row level security;
alter table public.product_import_history enable row level security;

create policy "product import jobs readable" on public.product_import_jobs for select to authenticated
  using ((select public.has_permission(organization_id, 'products.view')));
create policy "product import files readable" on public.product_import_files for select to authenticated
  using ((select public.has_permission(organization_id, 'products.view')));
create policy "product import images readable" on public.product_import_images for select to authenticated
  using ((select public.has_permission(organization_id, 'products.view')));
create policy "product import items readable" on public.product_import_items for select to authenticated
  using ((select public.has_permission(organization_id, 'products.view')));
create policy "product import history readable" on public.product_import_history for select to authenticated
  using ((select public.has_permission(organization_id, 'products.view')));

revoke all on public.product_import_jobs from anon, authenticated;
revoke all on public.product_import_files from anon, authenticated;
revoke all on public.product_import_images from anon, authenticated;
revoke all on public.product_import_items from anon, authenticated;
revoke all on public.product_import_history from anon, authenticated;
grant select on public.product_import_jobs, public.product_import_files, public.product_import_images,
  public.product_import_items, public.product_import_history to authenticated;

-- =====================================================
-- 3. التخزين: ملفات PDF خاصة، وصور المنتجات المستخرجة خاصة أيضًا
-- =====================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('product-import-files', 'product-import-files', false, 26214400, array['application/pdf']),
  ('product-import-assets', 'product-import-assets', false, 10485760, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- المسار: <organization_id>/<job_id>/<ملف>. الشركة تُستخرج من أول مقطع.
create or replace function public.product_import_storage_org(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(object_name))[1])::uuid
    else null
  end;
$$;

create policy "product import storage read" on storage.objects for select to authenticated
  using (
    bucket_id in ('product-import-files', 'product-import-assets')
    and (select public.has_permission(public.product_import_storage_org(name), 'products.view'))
  );
create policy "product import storage upload" on storage.objects for insert to authenticated
  with check (
    bucket_id in ('product-import-files', 'product-import-assets')
    and (select public.has_permission(public.product_import_storage_org(name), 'products.create'))
  );
create policy "product import storage delete" on storage.objects for delete to authenticated
  using (
    bucket_id in ('product-import-files', 'product-import-assets')
    and (select public.has_permission(public.product_import_storage_org(name), 'products.create'))
  );

-- =====================================================
-- 4. الدوال: كل كتابة تمر من هنا
-- =====================================================

create or replace function public.product_import_log(
  target_job_id uuid,
  target_organization_id uuid,
  event_action text,
  event_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.product_import_history (job_id, organization_id, actor_user_id, action, details)
  values (target_job_id, target_organization_id, (select auth.uid()), event_action, coalesce(event_details, '{}'::jsonb));
$$;

create or replace function public.create_product_import_job(
  target_organization_id uuid,
  job_title text,
  default_currency text default 'SAR'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  new_job_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(job_title, ''))) not between 1 and 200
     or upper(coalesce(default_currency, '')) !~ '^[A-Z]{3}$' then
    raise exception 'Invalid import job' using errcode = '22023';
  end if;

  insert into public.product_import_jobs (organization_id, created_by, title, default_currency_code)
  values (target_organization_id, current_user_id, btrim(job_title), upper(default_currency))
  returning id into new_job_id;

  perform public.product_import_log(new_job_id, target_organization_id, 'job_created', jsonb_build_object('title', btrim(job_title)));
  return new_job_id;
end;
$$;

create or replace function public.register_product_import_file(
  target_job_id uuid,
  target_organization_id uuid,
  file_name text,
  storage_path text,
  size_bytes integer,
  sha256 text,
  page_count integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  job_row public.product_import_jobs%rowtype;
  new_file_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into job_row
  from public.product_import_jobs
  where id = target_job_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import job not found' using errcode = 'P0002';
  end if;
  if job_row.status <> 'draft' then
    raise exception 'Import job is not accepting files' using errcode = 'P0010';
  end if;

  if storage_path is null or storage_path not like target_organization_id::text || '/' || target_job_id::text || '/%' then
    raise exception 'Invalid storage path' using errcode = '22023';
  end if;

  -- منع التكرار: الملف نفسه (بالبصمة) لا يُستورد مرتين في شركة واحدة بعد اكتمال استيراد سابق.
  if exists (
    select 1
    from public.product_import_files f
    join public.product_import_jobs j on j.id = f.job_id
    where f.organization_id = target_organization_id
      and f.sha256 = register_product_import_file.sha256
      and j.status = 'completed'
  ) then
    raise exception 'This file was already imported' using errcode = 'P0008';
  end if;
  if exists (
    select 1
    from public.product_import_files f
    where f.job_id = target_job_id and f.sha256 = register_product_import_file.sha256
  ) then
    raise exception 'This file is already in the import job' using errcode = 'P0009';
  end if;

  insert into public.product_import_files (
    job_id, organization_id, file_name, storage_path, size_bytes, sha256, page_count, created_by
  )
  values (
    target_job_id, target_organization_id, btrim(register_product_import_file.file_name),
    register_product_import_file.storage_path, register_product_import_file.size_bytes,
    register_product_import_file.sha256, register_product_import_file.page_count, current_user_id
  )
  returning id into new_file_id;

  perform public.product_import_log(target_job_id, target_organization_id, 'file_added',
    jsonb_build_object('file_id', new_file_id, 'file_name', btrim(register_product_import_file.file_name),
      'pages', register_product_import_file.page_count));
  return new_file_id;
end;
$$;

create or replace function public.remove_product_import_file(
  target_file_id uuid,
  target_organization_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  file_row public.product_import_files%rowtype;
  job_status text;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into file_row from public.product_import_files
  where id = target_file_id and organization_id = target_organization_id;
  if not found then
    raise exception 'Import file not found' using errcode = 'P0002';
  end if;
  select status into job_status from public.product_import_jobs where id = file_row.job_id;
  if job_status <> 'draft' and job_status <> 'review' then
    raise exception 'Import job is locked' using errcode = 'P0010';
  end if;

  delete from public.product_import_files where id = target_file_id;
  perform public.product_import_log(file_row.job_id, target_organization_id, 'file_removed',
    jsonb_build_object('file_name', file_row.file_name));
  return file_row.storage_path;
end;
$$;

-- يحفظ نتيجة الاستخراج لملف واحد دفعة واحدة. يعيد الاستخراج الكامل لو أُعيد التشغيل قبل الاعتماد.
create or replace function public.save_product_import_extraction(
  target_file_id uuid,
  target_organization_id uuid,
  extracted_items jsonb,
  extracted_images jsonb,
  scanned_page_count integer,
  extraction_error text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  file_row public.product_import_files%rowtype;
  job_row public.product_import_jobs%rowtype;
  inserted_items integer := 0;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into file_row from public.product_import_files
  where id = target_file_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import file not found' using errcode = 'P0002';
  end if;
  select * into job_row from public.product_import_jobs where id = file_row.job_id for update;
  if job_row.status <> 'draft' and job_row.status <> 'review' then
    raise exception 'Import job is locked' using errcode = 'P0010';
  end if;

  delete from public.product_import_items where file_id = target_file_id;
  delete from public.product_import_images where file_id = target_file_id;

  if extraction_error is not null then
    update public.product_import_files
    set status = 'failed', error_message = left(extraction_error, 500), updated_at = now()
    where id = target_file_id;
    perform public.product_import_log(file_row.job_id, target_organization_id, 'file_failed',
      jsonb_build_object('file_id', target_file_id, 'error', left(extraction_error, 300)));
    return 0;
  end if;

  insert into public.product_import_items (
    job_id, file_id, organization_id, page_number, row_index,
    name_ar, name_en, sku, model, barcode, description, category_name, manufacturer, supplier_name,
    purchase_price, sale_price, currency_code, tax_rate, tax_label, unit, quantity,
    specs, dimensions, weight, warranty, field_sources, confidence, review_reasons,
    matched_product_id, match_reason
  )
  select
    file_row.job_id, target_file_id, target_organization_id,
    (e->>'page_number')::int, (e->>'row_index')::int,
    nullif(e->>'name_ar', ''), nullif(e->>'name_en', ''), nullif(e->>'sku', ''), nullif(e->>'model', ''),
    nullif(e->>'barcode', ''), nullif(e->>'description', ''), nullif(e->>'category_name', ''),
    nullif(e->>'manufacturer', ''), nullif(e->>'supplier_name', ''),
    nullif(e->>'purchase_price', '')::numeric, nullif(e->>'sale_price', '')::numeric,
    nullif(e->>'currency_code', ''), nullif(e->>'tax_rate', '')::numeric, nullif(e->>'tax_label', ''),
    nullif(e->>'unit', ''), nullif(e->>'quantity', '')::numeric,
    nullif(e->>'specs', ''), nullif(e->>'dimensions', ''), nullif(e->>'weight', ''), nullif(e->>'warranty', ''),
    coalesce(e->'field_sources', '{}'::jsonb), (e->>'confidence')::numeric,
    coalesce(array(select jsonb_array_elements_text(coalesce(e->'review_reasons', '[]'::jsonb))), '{}'),
    nullif(e->>'matched_product_id', '')::uuid, nullif(e->>'match_reason', '')
  from jsonb_array_elements(coalesce(extracted_items, '[]'::jsonb)) as e;
  get diagnostics inserted_items = row_count;

  insert into public.product_import_images (
    job_id, file_id, organization_id, page_number, storage_path, mime_type, width, height, sha256, kind, bbox,
    link_status, link_confidence, linked_item_id
  )
  select
    file_row.job_id, target_file_id, target_organization_id,
    (i->>'page_number')::int, i->>'storage_path', i->>'mime_type', (i->>'width')::int, (i->>'height')::int,
    i->>'sha256', coalesce(nullif(i->>'kind', ''), 'unknown'), coalesce(i->'bbox', '{}'::jsonb),
    coalesce(nullif(i->>'link_status', ''), 'none'), nullif(i->>'link_confidence', '')::numeric,
    null
  from jsonb_array_elements(coalesce(extracted_images, '[]'::jsonb)) as i;

  -- ربط الصورة بالبند يتم بالمفتاح (صفحة + صف) داخل الملف نفسه فقط، لا بترتيب الإدخال.
  -- الربط التلقائي يُكتب بحالة auto ودرجة ثقة من الاستخراج؛ غير ذلك تبقى بلا ربط.
  update public.product_import_images img
  set linked_item_id = item.id
  from (
    select i->>'storage_path' as storage_path,
      (i->>'linked_page_number')::int as page_number,
      (i->>'linked_row_index')::int as row_index
    from jsonb_array_elements(coalesce(extracted_images, '[]'::jsonb)) as i
    where i->>'linked_row_index' is not null and i->>'linked_row_index' <> ''
  ) as src
  join public.product_import_items item
    on item.file_id = target_file_id
   and item.page_number = src.page_number
   and item.row_index = src.row_index
  where img.storage_path = src.storage_path
    and img.file_id = target_file_id
    and img.organization_id = target_organization_id;

  update public.product_import_files
  set status = 'extracted', scanned_pages = coalesce(scanned_page_count, 0), error_message = null, updated_at = now()
  where id = target_file_id;

  if job_row.status = 'draft' then
    update public.product_import_jobs set status = 'review', updated_at = now() where id = job_row.id;
  end if;

  perform public.product_import_log(file_row.job_id, target_organization_id, 'file_extracted',
    jsonb_build_object('file_id', target_file_id, 'items', inserted_items, 'scanned_pages', coalesce(scanned_page_count, 0)));
  return inserted_items;
end;
$$;

create or replace function public.update_product_import_item(
  target_item_id uuid,
  target_organization_id uuid,
  patch jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_row public.product_import_items%rowtype;
  job_status text;
  current_user_id uuid := (select auth.uid());
begin
  if not public.has_permission(target_organization_id, 'products.edit') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into item_row from public.product_import_items
  where id = target_item_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import item not found' using errcode = 'P0002';
  end if;
  select status into job_status from public.product_import_jobs where id = item_row.job_id;
  if job_status <> 'review' then
    raise exception 'Import job is locked' using errcode = 'P0010';
  end if;

  update public.product_import_items set
    name_ar = case when patch ? 'name_ar' then nullif(patch->>'name_ar', '') else name_ar end,
    name_en = case when patch ? 'name_en' then nullif(patch->>'name_en', '') else name_en end,
    sku = case when patch ? 'sku' then nullif(patch->>'sku', '') else sku end,
    model = case when patch ? 'model' then nullif(patch->>'model', '') else model end,
    barcode = case when patch ? 'barcode' then nullif(patch->>'barcode', '') else barcode end,
    description = case when patch ? 'description' then nullif(patch->>'description', '') else description end,
    category_name = case when patch ? 'category_name' then nullif(patch->>'category_name', '') else category_name end,
    manufacturer = case when patch ? 'manufacturer' then nullif(patch->>'manufacturer', '') else manufacturer end,
    supplier_name = case when patch ? 'supplier_name' then nullif(patch->>'supplier_name', '') else supplier_name end,
    purchase_price = case when patch ? 'purchase_price' then nullif(patch->>'purchase_price', '')::numeric else purchase_price end,
    sale_price = case when patch ? 'sale_price' then nullif(patch->>'sale_price', '')::numeric else sale_price end,
    currency_code = case when patch ? 'currency_code' then nullif(upper(patch->>'currency_code'), '') else currency_code end,
    tax_rate = case when patch ? 'tax_rate' then nullif(patch->>'tax_rate', '')::numeric else tax_rate end,
    tax_label = case when patch ? 'tax_label' then nullif(patch->>'tax_label', '') else tax_label end,
    unit = case when patch ? 'unit' then nullif(patch->>'unit', '') else unit end,
    quantity = case when patch ? 'quantity' then nullif(patch->>'quantity', '')::numeric else quantity end,
    specs = case when patch ? 'specs' then nullif(patch->>'specs', '') else specs end,
    dimensions = case when patch ? 'dimensions' then nullif(patch->>'dimensions', '') else dimensions end,
    weight = case when patch ? 'weight' then nullif(patch->>'weight', '') else weight end,
    warranty = case when patch ? 'warranty' then nullif(patch->>'warranty', '') else warranty end,
    reviewed_by = current_user_id,
    reviewed_at = now(),
    updated_at = now()
  where id = target_item_id;

  perform public.product_import_log(item_row.job_id, target_organization_id, 'item_edited',
    jsonb_build_object('item_id', target_item_id, 'fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(patch) as k)));
end;
$$;

create or replace function public.set_product_import_item_decision(
  target_item_id uuid,
  target_organization_id uuid,
  new_decision text,
  target_product_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_row public.product_import_items%rowtype;
  job_status text;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  if new_decision not in ('create', 'link', 'skip', 'pending') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  select * into item_row from public.product_import_items
  where id = target_item_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import item not found' using errcode = 'P0002';
  end if;
  select status into job_status from public.product_import_jobs where id = item_row.job_id;
  if job_status <> 'review' then
    raise exception 'Import job is locked' using errcode = 'P0010';
  end if;
  if new_decision = 'link' then
    if target_product_id is null or not exists (
      select 1 from public.products p
      where p.id = target_product_id and p.organization_id = target_organization_id
    ) then
      raise exception 'Link target not found' using errcode = 'P0002';
    end if;
  end if;

  update public.product_import_items set
    decision = new_decision,
    matched_product_id = case when new_decision = 'link' then target_product_id else matched_product_id end,
    decision_error = null,
    updated_at = now()
  where id = target_item_id;

  perform public.product_import_log(item_row.job_id, target_organization_id, 'item_decision',
    jsonb_build_object('item_id', target_item_id, 'decision', new_decision));
end;
$$;

create or replace function public.link_product_import_image(
  target_image_id uuid,
  target_organization_id uuid,
  target_item_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  image_row public.product_import_images%rowtype;
  job_status text;
begin
  if not public.has_permission(target_organization_id, 'products.edit') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into image_row from public.product_import_images
  where id = target_image_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import image not found' using errcode = 'P0002';
  end if;
  select status into job_status from public.product_import_jobs where id = image_row.job_id;
  if job_status <> 'review' then
    raise exception 'Import job is locked' using errcode = 'P0010';
  end if;
  if target_item_id is not null and not exists (
    select 1 from public.product_import_items i
    where i.id = target_item_id and i.organization_id = target_organization_id and i.job_id = image_row.job_id
  ) then
    raise exception 'Import item not found' using errcode = 'P0002';
  end if;

  update public.product_import_images set
    linked_item_id = target_item_id,
    link_status = case when target_item_id is null then 'none' else 'manual' end,
    link_confidence = case when target_item_id is null then null else 1 end
  where id = target_image_id;

  perform public.product_import_log(image_row.job_id, target_organization_id, 'image_linked',
    jsonb_build_object('image_id', target_image_id, 'item_id', target_item_id));
end;
$$;

create or replace function public.approve_product_import_job(
  target_job_id uuid,
  target_organization_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.product_import_jobs%rowtype;
  pending_count integer;
  invalid_count integer;
  to_create integer;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into job_row from public.product_import_jobs
  where id = target_job_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import job not found' using errcode = 'P0002';
  end if;
  if job_row.status <> 'review' then
    raise exception 'Import job is not ready for approval' using errcode = 'P0010';
  end if;

  select count(*) into pending_count from public.product_import_items
  where job_id = target_job_id and decision = 'pending';
  if pending_count > 0 then
    raise exception 'Every item needs a decision before approval (% pending)', pending_count using errcode = 'P0011';
  end if;

  -- لا يُعتمد منتج بلا سعر بيع أو بلا اسم عربي: لا نُخمّن القيم الناقصة.
  select count(*) into invalid_count from public.product_import_items
  where job_id = target_job_id and decision = 'create'
    and (sale_price is null or name_ar is null or char_length(btrim(name_ar)) = 0);
  if invalid_count > 0 then
    raise exception 'Items to create need a name and a sale price (% invalid)', invalid_count using errcode = '22023';
  end if;

  select count(*) into to_create from public.product_import_items
  where job_id = target_job_id and decision = 'create';

  update public.product_import_jobs
  set status = 'importing', approved_by = (select auth.uid()), approved_at = now(), updated_at = now()
  where id = target_job_id;

  perform public.product_import_log(target_job_id, target_organization_id, 'job_approved',
    jsonb_build_object('to_create', to_create));

  return jsonb_build_object('to_create', to_create);
end;
$$;

-- يستورد دفعة من البنود المعتمدة. كل بند في نقطة استعادة خاصة به:
-- الفشل في بند لا يُسقط البقية، ويُسجَّل سببه، وتُكمَّل الدفعة لاحقًا.
create or replace function public.import_product_import_batch(
  target_job_id uuid,
  target_organization_id uuid,
  batch_size integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_row public.product_import_jobs%rowtype;
  item_row public.product_import_items%rowtype;
  new_product_id uuid;
  imported_now integer := 0;
  failed_now integer := 0;
  remaining integer;
  batch_limit integer := least(greatest(coalesce(batch_size, 50), 1), 200);
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into job_row from public.product_import_jobs
  where id = target_job_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import job not found' using errcode = 'P0002';
  end if;
  if job_row.status not in ('importing', 'completed') then
    raise exception 'Import job is not approved' using errcode = 'P0010';
  end if;

  for item_row in
    select * from public.product_import_items
    where job_id = target_job_id and decision = 'create' and product_id is null
    order by page_number, row_index
    limit batch_limit
  loop
    begin
      insert into public.products (
        organization_id, sku, barcode, name_ar, name_en, description, unit,
        sale_price, cost_price, currency_code, tax_rate, tax_mode, product_type, quantity, internal_notes
      )
      values (
        target_organization_id,
        item_row.sku,
        item_row.barcode,
        item_row.name_ar,
        item_row.name_en,
        item_row.description,
        coalesce(item_row.unit, 'قطعة'),
        item_row.sale_price,
        coalesce(item_row.purchase_price, 0),
        coalesce(item_row.currency_code, job_row.default_currency_code),
        item_row.tax_rate,
        case when item_row.tax_rate is null then 'default' else 'custom' end,
        'product',
        coalesce(item_row.quantity, 0),
        'مستورد من ملف PDF: ' || job_row.title || ' (صفحة ' || item_row.page_number || ')'
      )
      returning id into new_product_id;

      update public.product_import_items
      set product_id = new_product_id, imported_at = now(), decision_error = null, updated_at = now()
      where id = item_row.id;
      imported_now := imported_now + 1;
    exception
      when unique_violation then
        -- منتج بنفس الرمز أو الباركود موجود مسبقًا: لا يُكتب فوقه، ويُعلَّم البند للمراجعة.
        update public.product_import_items
        set decision = 'skip', decision_error = 'يوجد منتج بنفس الرمز أو الباركود', updated_at = now()
        where id = item_row.id;
        failed_now := failed_now + 1;
      when others then
        update public.product_import_items
        set decision_error = left(sqlerrm, 300), updated_at = now()
        where id = item_row.id;
        failed_now := failed_now + 1;
    end;
  end loop;

  select count(*) into remaining from public.product_import_items
  where job_id = target_job_id and decision = 'create' and product_id is null;

  update public.product_import_jobs
  set imported_count = (select count(*) from public.product_import_items where job_id = target_job_id and product_id is not null),
      status = case when remaining = 0 then 'completed' else 'importing' end,
      completed_at = case when remaining = 0 then now() else null end,
      updated_at = now()
  where id = target_job_id;

  perform public.product_import_log(target_job_id, target_organization_id, 'batch_imported',
    jsonb_build_object('imported', imported_now, 'failed', failed_now, 'remaining', remaining));

  return jsonb_build_object('imported', imported_now, 'failed', failed_now, 'remaining', remaining);
end;
$$;

-- بعد إنشاء المنتج يُنسخ ملف الصورة المرتبطة إلى مخزن صور المنتجات، ويُسجَّل مساره على المنتج.
-- يُستدعى بعد نجاح النسخ فقط، ولا يكتب فوق صورة موجودة.
create or replace function public.attach_product_import_image(
  target_item_id uuid,
  target_organization_id uuid,
  product_image_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_row public.product_import_items%rowtype;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select * into item_row from public.product_import_items
  where id = target_item_id and organization_id = target_organization_id;
  if not found or item_row.product_id is null then
    raise exception 'Imported product not found' using errcode = 'P0002';
  end if;
  if product_image_path is null or product_image_path not like target_organization_id::text || '/%' then
    raise exception 'Invalid image path' using errcode = '22023';
  end if;
  update public.products set image_path = product_image_path, updated_at = now()
  where id = item_row.product_id and organization_id = target_organization_id and image_path is null;
end;
$$;

create or replace function public.cancel_product_import_job(
  target_job_id uuid,
  target_organization_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_status text;
begin
  if not public.has_permission(target_organization_id, 'products.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;
  select status into job_status from public.product_import_jobs
  where id = target_job_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Import job not found' using errcode = 'P0002';
  end if;
  if job_status not in ('draft', 'review') then
    raise exception 'Import job cannot be cancelled now' using errcode = 'P0010';
  end if;
  update public.product_import_jobs set status = 'cancelled', updated_at = now() where id = target_job_id;
  perform public.product_import_log(target_job_id, target_organization_id, 'job_cancelled', '{}'::jsonb);
end;
$$;

-- =====================================================
-- 5. الصلاحيات على الدوال
-- =====================================================

do $$
declare
  fn text;
begin
  -- product_import_log داخلي: يُستدعى من الدوال فقط، ولا يُمنح لأي مستخدم مباشرة.
  execute 'revoke all on function public.product_import_log(uuid, uuid, text, jsonb) from public, anon, authenticated';
  foreach fn in array array[
    'public.create_product_import_job(uuid, text, text)',
    'public.register_product_import_file(uuid, uuid, text, text, integer, text, integer)',
    'public.remove_product_import_file(uuid, uuid)',
    'public.save_product_import_extraction(uuid, uuid, jsonb, jsonb, integer, text)',
    'public.update_product_import_item(uuid, uuid, jsonb)',
    'public.set_product_import_item_decision(uuid, uuid, text, uuid)',
    'public.link_product_import_image(uuid, uuid, uuid)',
    'public.approve_product_import_job(uuid, uuid)',
    'public.import_product_import_batch(uuid, uuid, integer)',
    'public.attach_product_import_image(uuid, uuid, text)',
    'public.cancel_product_import_job(uuid, uuid)',
    'public.product_import_storage_org(text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

commit;
