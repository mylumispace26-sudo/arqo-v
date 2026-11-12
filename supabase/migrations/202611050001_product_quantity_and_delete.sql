-- كمية المنتج، والسماح بحذف المنتج دون المساس بالمستندات القديمة.
-- بنود العروض والفواتير تحتفظ بنسخة مستقلة من الاسم والسعر والصورة، فعند حذف المنتج
-- يُفرَّغ product_id فقط ويبقى organization_id كما هو (SET NULL بقائمة أعمدة، PostgreSQL 15+).

begin;

alter table public.products
  add column if not exists quantity numeric(14, 3) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'products_quantity_check'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_quantity_check check (quantity >= 0);
  end if;
end;
$$;

alter table public.quote_items
  drop constraint if exists quote_items_product_id_organization_id_fkey;
alter table public.quote_items
  add constraint quote_items_product_id_organization_id_fkey
  foreign key (product_id, organization_id)
  references public.products (id, organization_id)
  on delete set null (product_id);

alter table public.sales_invoice_items
  drop constraint if exists sales_invoice_items_product_id_organization_id_fkey;
alter table public.sales_invoice_items
  add constraint sales_invoice_items_product_id_organization_id_fkey
  foreign key (product_id, organization_id)
  references public.products (id, organization_id)
  on delete set null (product_id);

commit;
