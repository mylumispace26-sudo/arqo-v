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
