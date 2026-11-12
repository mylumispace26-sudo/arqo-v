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
