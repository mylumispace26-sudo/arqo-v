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
