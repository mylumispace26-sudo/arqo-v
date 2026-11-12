-- Consolidated legacy source: 202611010005_product_library.sql
-- Product library: تصنيفات المنتجات وحقول المنتج المالية والتشغيلية.
-- الجدول products موجود من ترحيل عروض الأسعار؛ هنا نضيف الحقول فقط ولا نعيد إنشاء الجدول.
-- قيود SKU والباركود الفريدة موجودة مسبقًا في products ونعتمد عليها.

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  parent_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  constraint product_categories_not_own_parent check (parent_id is distinct from id),
  foreign key (parent_id, organization_id)
    references public.product_categories (id, organization_id) on delete set null (parent_id)
);

create unique index product_categories_organization_name_idx
  on public.product_categories (organization_id, lower(btrim(name)));

alter table public.products
  add column category_id uuid,
  add column product_type text not null default 'product'
    check (product_type in ('product', 'service')),
  add column cost_price numeric(18, 4) not null default 0 check (cost_price >= 0),
  add column currency_code text not null default 'SAR'
    check (currency_code ~ '^[A-Z]{3}$'),
  add column default_discount_type text not null default 'fixed'
    check (default_discount_type in ('fixed', 'percent')),
  add column default_discount_value numeric(18, 4) not null default 0
    check (default_discount_value >= 0),
  add column tax_mode text not null default 'default'
    check (tax_mode in ('default', 'custom', 'exempt')),
  add column supplier_id uuid,
  add column internal_notes text check (internal_notes is null or char_length(internal_notes) <= 5000),
  add column image_path text check (image_path is null or char_length(image_path) <= 500),
  add constraint products_custom_tax_rate check (tax_mode <> 'custom' or tax_rate is not null),
  add constraint products_category_fk foreign key (category_id, organization_id)
    references public.product_categories (id, organization_id) on delete set null (category_id),
  add constraint products_supplier_fk foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete set null (supplier_id);

create index products_organization_category_idx
  on public.products (organization_id, category_id);

alter table public.product_categories enable row level security;

create policy "Company members can view product categories"
  on public.product_categories for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can manage product categories"
  on public.product_categories for all to authenticated
  using (public.has_org_permission(organization_id, 'manage_operations'))
  with check (public.has_org_permission(organization_id, 'manage_operations'));
