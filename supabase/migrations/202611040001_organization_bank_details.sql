-- Bank transfer details belong to the company, not to whoever created the quote.
-- Additive only: profiles.bank_* columns are left in place (unused) and no data is deleted.

alter table public.organizations
  add column if not exists bank_name text
    check (bank_name is null or char_length(bank_name) <= 160),
  add column if not exists bank_account_name text
    check (bank_account_name is null or char_length(bank_account_name) <= 160),
  add column if not exists bank_account_number text
    check (bank_account_number is null or char_length(bank_account_number) <= 64),
  add column if not exists bank_iban text
    check (bank_iban is null or bank_iban ~ '^[A-Z]{2}[0-9A-Z]{13,32}$');

-- One-time carry-over from the company creator's profile, only where the company has nothing yet.
update public.organizations organization
set bank_name = profile.bank_name,
    bank_account_name = profile.bank_account_name,
    bank_account_number = profile.bank_account_number,
    bank_iban = case
      when upper(replace(profile.bank_iban, ' ', '')) ~ '^[A-Z]{2}[0-9A-Z]{13,32}$'
        then upper(replace(profile.bank_iban, ' ', ''))
    end
from public.profiles profile
where profile.id = organization.created_by
  and organization.bank_name is null
  and organization.bank_account_name is null
  and organization.bank_account_number is null
  and organization.bank_iban is null
  and coalesce(profile.bank_name, profile.bank_account_name, profile.bank_account_number, profile.bank_iban) is not null;

create or replace function public.update_organization_bank_details(bank_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  organization_id_value uuid;
  bank_name_value text := nullif(btrim(coalesce(bank_data ->> 'bank_name', '')), '');
  account_name_value text := nullif(btrim(coalesce(bank_data ->> 'bank_account_name', '')), '');
  account_number_value text := nullif(btrim(coalesce(bank_data ->> 'bank_account_number', '')), '');
  iban_value text := nullif(upper(regexp_replace(coalesce(bank_data ->> 'bank_iban', ''), '\s', '', 'g')), '');
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if jsonb_typeof(bank_data) is distinct from 'object' then
    raise exception 'Invalid bank details' using errcode = '22023';
  end if;

  select membership.organization_id into organization_id_value
  from public.org_memberships membership
  where membership.user_id = current_user_id
    and membership.role in ('owner', 'admin');

  if organization_id_value is null then
    raise exception 'Company profile not found or permission denied' using errcode = '42501';
  end if;

  if char_length(coalesce(bank_name_value, '')) > 160
     or char_length(coalesce(account_name_value, '')) > 160
     or char_length(coalesce(account_number_value, '')) > 64
     or (iban_value is not null and iban_value !~ '^[A-Z]{2}[0-9A-Z]{13,32}$') then
    raise exception 'Invalid bank details' using errcode = '22023';
  end if;

  update public.organizations
  set bank_name = bank_name_value,
      bank_account_name = account_name_value,
      bank_account_number = account_number_value,
      bank_iban = iban_value,
      updated_at = now()
  where id = organization_id_value;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id
  )
  values (
    organization_id_value, current_user_id, 'organization_bank_details_updated',
    'organization', organization_id_value::text
  );
end;
$$;

revoke all on function public.update_organization_bank_details(jsonb) from public, anon;
grant execute on function public.update_organization_bank_details(jsonb) to authenticated;

-- Quotes now snapshot the company's bank account. The signatory keeps the creator's name;
-- bank keys stay under "signatory" so existing quote documents keep rendering unchanged.
create or replace function public.snapshot_quote_company_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  organization_details jsonb;
  bank_details jsonb;
  settings_details jsonb;
  letterhead_details jsonb;
  signatory_details jsonb;
begin
  select
    jsonb_strip_nulls(jsonb_build_object(
      'trade_name', organization.trade_name,
      'tax_number', organization.tax_number,
      'commercial_registration', organization.commercial_registration,
      'national_address', organization.national_address,
      'city', organization.city,
      'country', organization.country
    )),
    jsonb_strip_nulls(jsonb_build_object(
      'bank_name', organization.bank_name,
      'bank_account_name', organization.bank_account_name,
      'bank_account_number', organization.bank_account_number,
      'bank_iban', organization.bank_iban
    ))
  into organization_details, bank_details
  from public.organizations organization
  where organization.id = new.organization_id;

  select jsonb_strip_nulls(jsonb_build_object(
    'name_en', settings.company_name_en
  )), settings.letterhead
  into settings_details, letterhead_details
  from public.quote_settings settings
  where settings.organization_id = new.organization_id;

  select jsonb_strip_nulls(jsonb_build_object('name', profile.full_name))
  into signatory_details
  from public.profiles profile
  where profile.id = new.created_by;

  new.company_snapshot := new.company_snapshot
    || coalesce(organization_details, '{}'::jsonb)
    || coalesce(settings_details, '{}'::jsonb)
    || jsonb_build_object('letterhead', coalesce(letterhead_details, '{}'::jsonb))
    || jsonb_build_object(
      'signatory',
      coalesce(signatory_details, '{}'::jsonb) || coalesce(bank_details, '{}'::jsonb)
    );
  return new;
end;
$$;
