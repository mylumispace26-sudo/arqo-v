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
