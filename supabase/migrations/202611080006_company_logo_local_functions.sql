-- الشعار: إلزام https للإنتاج مع السماح بعنوان التخزين المحلي للتطوير (127.0.0.1 أو localhost عبر http) فقط.
CREATE OR REPLACE FUNCTION public.create_organization_profile(organization_slug text, company_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  new_organization_id uuid;
  current_user_id uuid := (select auth.uid());
  company_name text := btrim(coalesce(company_data ->> 'name', ''));
  contact_email_value text := nullif(lower(btrim(coalesce(company_data ->> 'contact_email', ''))), '');
  website_value text := nullif(btrim(coalesce(company_data ->> 'website', '')), '');
  logo_url_value text := nullif(btrim(coalesce(company_data ->> 'logo_url', '')), '');
  currency_value text := upper(coalesce(nullif(btrim(company_data ->> 'currency_code'), ''), 'SAR'));
  language_value text := coalesce(nullif(company_data ->> 'document_language', ''), 'ar');
  timezone_value text := coalesce(nullif(btrim(company_data ->> 'timezone'), ''), 'Asia/Riyadh');
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from auth.users
    where id = current_user_id and email_confirmed_at is not null
  ) then
    raise exception 'Email confirmation required' using errcode = '42501';
  end if;

  if jsonb_typeof(company_data) <> 'object'
     or char_length(company_name) not between 2 and 120 then
    raise exception 'Invalid company profile' using errcode = '22023';
  end if;

  if organization_slug !~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$' then
    raise exception 'Invalid organization slug' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.org_memberships membership
    where membership.user_id = current_user_id
      and membership.status <> 'removed'
  ) then
    raise exception 'User already has a company profile' using errcode = 'P0001';
  end if;

  if contact_email_value is not null
     and (char_length(contact_email_value) > 320
       or contact_email_value !~ '^[^[:space:]@]+@[^[:space:]@]+$') then
    raise exception 'Invalid company email' using errcode = '22023';
  end if;

  if website_value is not null
     and (char_length(website_value) > 2048 or website_value !~ '^https://') then
    raise exception 'Invalid company website' using errcode = '22023';
  end if;

  if logo_url_value is not null
     and (char_length(logo_url_value) > 2048 or logo_url_value !~ '^(https://|http://(127\.0\.0\.1|localhost)(:[0-9]+)?/)') then
    raise exception 'Invalid company logo URL' using errcode = '22023';
  end if;

  if currency_value !~ '^[A-Z]{3}$' or language_value not in ('ar', 'en')
     or char_length(timezone_value) not between 1 and 100
     or not exists (
       select 1 from pg_catalog.pg_timezone_names
       where name = timezone_value
     ) then
    raise exception 'Invalid company preferences' using errcode = '22023';
  end if;

  new_organization_id :=
    public.create_organization(company_name, organization_slug);

  update public.organizations
  set trade_name = nullif(btrim(coalesce(company_data ->> 'trade_name', '')), ''),
      logo_url = logo_url_value,
      business_type = nullif(btrim(coalesce(company_data ->> 'business_type', '')), ''),
      business_description = nullif(btrim(coalesce(company_data ->> 'business_description', '')), ''),
      country = nullif(btrim(coalesce(company_data ->> 'country', '')), ''),
      city = nullif(btrim(coalesce(company_data ->> 'city', '')), ''),
      address = nullif(btrim(coalesce(company_data ->> 'address', '')), ''),
      contact_phone = nullif(btrim(coalesce(company_data ->> 'contact_phone', '')), ''),
      contact_email = contact_email_value,
      website = website_value,
      tax_number = nullif(btrim(coalesce(company_data ->> 'tax_number', '')), ''),
      commercial_registration = nullif(btrim(coalesce(company_data ->> 'commercial_registration', '')), ''),
      national_address = nullif(btrim(coalesce(company_data ->> 'national_address', '')), ''),
      currency_code = currency_value,
      document_language = language_value,
      timezone = timezone_value,
      updated_at = now()
  where id = new_organization_id;

  update public.quote_settings
  set currency_code = currency_value,
      company_email = contact_email_value,
      company_phone = nullif(btrim(coalesce(company_data ->> 'contact_phone', '')), ''),
      company_address = nullif(btrim(coalesce(company_data ->> 'address', '')), ''),
      logo_url = logo_url_value,
      updated_at = now()
  where organization_id = new_organization_id;

  return new_organization_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_organization_profile(company_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  organization_id_value uuid;
  company_name text := btrim(coalesce(company_data ->> 'name', ''));
  contact_email_value text := nullif(lower(btrim(coalesce(company_data ->> 'contact_email', ''))), '');
  website_value text := nullif(btrim(coalesce(company_data ->> 'website', '')), '');
  logo_url_value text := nullif(btrim(coalesce(company_data ->> 'logo_url', '')), '');
  currency_value text := upper(coalesce(nullif(btrim(company_data ->> 'currency_code'), ''), 'SAR'));
  language_value text := coalesce(nullif(company_data ->> 'document_language', ''), 'ar');
  timezone_value text := coalesce(nullif(btrim(company_data ->> 'timezone'), ''), 'Asia/Riyadh');
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from auth.users
    where id = current_user_id and email_confirmed_at is not null
  ) then
    raise exception 'Email confirmation required' using errcode = '42501';
  end if;

  if jsonb_typeof(company_data) <> 'object'
     or char_length(company_name) not between 2 and 120 then
    raise exception 'Invalid company profile' using errcode = '22023';
  end if;

  select membership.organization_id into organization_id_value
  from public.org_memberships membership
  where membership.user_id = current_user_id
    and membership.status = 'active'
    and public.has_permission(membership.organization_id, 'company.manage');

  if organization_id_value is null then
    raise exception 'Company profile not found or permission denied' using errcode = '42501';
  end if;

  if contact_email_value is not null
     and (char_length(contact_email_value) > 320
       or contact_email_value !~ '^[^[:space:]@]+@[^[:space:]@]+$') then
    raise exception 'Invalid company email' using errcode = '22023';
  end if;

  if website_value is not null
     and (char_length(website_value) > 2048 or website_value !~ '^https://') then
    raise exception 'Invalid company website' using errcode = '22023';
  end if;

  if logo_url_value is not null
     and (char_length(logo_url_value) > 2048 or logo_url_value !~ '^(https://|http://(127\.0\.0\.1|localhost)(:[0-9]+)?/)') then
    raise exception 'Invalid company logo URL' using errcode = '22023';
  end if;

  if currency_value !~ '^[A-Z]{3}$' or language_value not in ('ar', 'en')
     or char_length(timezone_value) not between 1 and 100
     or not exists (
       select 1 from pg_catalog.pg_timezone_names
       where name = timezone_value
     ) then
    raise exception 'Invalid company preferences' using errcode = '22023';
  end if;

  update public.organizations
  set name = company_name,
      trade_name = nullif(btrim(coalesce(company_data ->> 'trade_name', '')), ''),
      logo_url = logo_url_value,
      business_type = nullif(btrim(coalesce(company_data ->> 'business_type', '')), ''),
      business_description = nullif(btrim(coalesce(company_data ->> 'business_description', '')), ''),
      country = nullif(btrim(coalesce(company_data ->> 'country', '')), ''),
      city = nullif(btrim(coalesce(company_data ->> 'city', '')), ''),
      address = nullif(btrim(coalesce(company_data ->> 'address', '')), ''),
      contact_phone = nullif(btrim(coalesce(company_data ->> 'contact_phone', '')), ''),
      contact_email = contact_email_value,
      website = website_value,
      tax_number = nullif(btrim(coalesce(company_data ->> 'tax_number', '')), ''),
      commercial_registration = nullif(btrim(coalesce(company_data ->> 'commercial_registration', '')), ''),
      national_address = nullif(btrim(coalesce(company_data ->> 'national_address', '')), ''),
      currency_code = currency_value,
      document_language = language_value,
      timezone = timezone_value,
      updated_at = now()
  where id = organization_id_value;

  update public.quote_settings
  set currency_code = currency_value,
      company_email = contact_email_value,
      company_phone = nullif(btrim(coalesce(company_data ->> 'contact_phone', '')), ''),
      company_address = nullif(btrim(coalesce(company_data ->> 'address', '')), ''),
      logo_url = logo_url_value,
      updated_at = now()
  where organization_id = organization_id_value;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id
  )
  values (
    organization_id_value, current_user_id, 'organization_profile_updated',
    'organization', organization_id_value::text
  );
end;
$function$;

