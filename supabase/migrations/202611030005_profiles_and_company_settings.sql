-- Consolidated legacy source: 202611010003_profiles_and_company_settings.sql

alter table public.profiles
  add column phone text check (phone is null or char_length(phone) <= 40),
  add column avatar_path text check (avatar_path is null or char_length(avatar_path) <= 255);

alter table public.organizations
  add column trade_name text check (trade_name is null or char_length(trade_name) <= 160),
  add column logo_url text check (logo_url is null or (char_length(logo_url) <= 2048 and logo_url ~ '^https://')),
  add column business_type text check (business_type is null or char_length(business_type) <= 120),
  add column business_description text check (business_description is null or char_length(business_description) <= 2000),
  add column country text check (country is null or char_length(country) <= 100),
  add column city text check (city is null or char_length(city) <= 100),
  add column address text check (address is null or char_length(address) <= 1000),
  add column contact_phone text check (contact_phone is null or char_length(contact_phone) <= 40),
  add column contact_email text check (contact_email is null or char_length(contact_email) <= 320),
  add column website text check (website is null or char_length(website) <= 2048),
  add column tax_number text check (tax_number is null or char_length(tax_number) <= 80),
  add column commercial_registration text check (commercial_registration is null or char_length(commercial_registration) <= 80),
  add column national_address text check (national_address is null or char_length(national_address) <= 200),
  add column currency_code text not null default 'SAR' check (currency_code ~ '^[A-Z]{3}$'),
  add column document_language text not null default 'ar' check (document_language in ('ar', 'en')),
  add column timezone text not null default 'Asia/Riyadh' check (char_length(timezone) between 1 and 100),
  add column updated_at timestamptz not null default now();

drop policy if exists "Users can view profiles in their organizations"
  on public.profiles;

update public.organizations organization
set contact_email = settings.company_email,
    contact_phone = settings.company_phone,
    address = settings.company_address,
    logo_url = settings.logo_url,
    currency_code = settings.currency_code
from public.quote_settings settings
where settings.organization_id = organization.id;

create or replace function public.create_organization_profile(
  organization_slug text,
  company_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
     and (char_length(logo_url_value) > 2048 or logo_url_value !~ '^https://') then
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
$$;

create or replace function public.update_organization_profile(company_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
    and membership.role in ('owner', 'admin');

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
     and (char_length(logo_url_value) > 2048 or logo_url_value !~ '^https://') then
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
$$;

create function public.update_own_profile(
  full_name_value text,
  phone_value text,
  avatar_path_value text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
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

  if char_length(btrim(full_name_value)) not between 2 and 120
     or char_length(coalesce(phone_value, '')) > 40
     or (avatar_path_value is not null
       and avatar_path_value !~ ('^' || current_user_id::text || '/avatar-[0-9a-f-]{36}$')) then
    raise exception 'Invalid profile details' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = btrim(full_name_value),
      phone = nullif(btrim(coalesce(phone_value, '')), ''),
      avatar_path = avatar_path_value,
      updated_at = now()
  where id = current_user_id;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
end;
$$;

create policy "Users can view their own profile avatar"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can upload their own profile avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.filename(name)) like 'avatar-%'
  );

create policy "Users can replace their own profile avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.filename(name)) like 'avatar-%'
  )
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.filename(name)) like 'avatar-%'
  );

create policy "Users can remove their own profile avatar"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.filename(name)) like 'avatar-%'
  );

create policy "Company owners can upload their company logo"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.role in ('owner', 'admin')
    )
    and (storage.filename(name)) like 'logo-%'
  );

create policy "Company owners can replace their company logo"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.role in ('owner', 'admin')
    )
    and (storage.filename(name)) like 'logo-%'
  )
  with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.role in ('owner', 'admin')
    )
    and (storage.filename(name)) like 'logo-%'
  );

create policy "Company owners can remove their company logo"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.role in ('owner', 'admin')
    )
    and (storage.filename(name)) like 'logo-%'
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-avatars', 'profile-avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('company-logos', 'company-logos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

revoke all on function public.create_organization_profile(text, jsonb) from public;
revoke all on function public.update_organization_profile(jsonb) from public;
revoke all on function public.update_own_profile(text, text, text) from public;
revoke execute on function public.create_organization(text, text) from authenticated;

grant execute on function public.create_organization_profile(text, jsonb) to authenticated;
grant execute on function public.update_organization_profile(jsonb) to authenticated;
grant execute on function public.update_own_profile(text, text, text) to authenticated;
