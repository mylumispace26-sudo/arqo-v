-- Consolidated legacy source: 202611010001_quotes_and_catalog.sql
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 180),
  email text,
  phone text,
  tax_number text,
  address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create index customers_organization_name_idx
  on public.customers (organization_id, name);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sku text,
  barcode text,
  name_ar text not null check (char_length(btrim(name_ar)) between 1 and 180),
  name_en text,
  description text,
  unit text not null default 'قطعة',
  sale_price numeric(18, 4) not null default 0 check (sale_price >= 0),
  tax_rate numeric(7, 4) check (tax_rate between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create unique index products_organization_sku_idx
  on public.products (organization_id, lower(sku))
  where sku is not null and btrim(sku) <> '';

create unique index products_organization_barcode_idx
  on public.products (organization_id, barcode)
  where barcode is not null and btrim(barcode) <> '';

create index products_organization_name_idx
  on public.products (organization_id, name_ar);

create table public.quote_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  number_prefix text not null default 'QT'
    check (char_length(number_prefix) between 1 and 12),
  next_number bigint not null default 1 check (next_number > 0),
  number_padding smallint not null default 5 check (number_padding between 1 and 12),
  currency_code text not null default 'SAR'
    check (currency_code ~ '^[A-Z]{3}$'),
  default_tax_rate numeric(7, 4) check (default_tax_rate between 0 and 100),
  default_terms text,
  company_email text check (company_email is null or char_length(company_email) <= 320),
  company_phone text check (company_phone is null or char_length(company_phone) <= 40),
  company_address text check (company_address is null or char_length(company_address) <= 1000),
  logo_url text check (logo_url is null or (char_length(logo_url) <= 2048 and logo_url ~ '^https://')),
  brand_color text not null default '#157565'
    check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  show_sku boolean not null default true,
  show_discount boolean not null default true,
  show_tax boolean not null default true,
  footer text,
  updated_at timestamptz not null default now()
);

insert into public.quote_settings (organization_id)
select id from public.organizations
on conflict (organization_id) do nothing;

create function public.ensure_quote_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.quote_settings (organization_id)
  values (new.id)
  on conflict (organization_id) do nothing;
  return new;
end;
$$;

create trigger on_organization_created_quote_settings
  after insert on public.organizations
  for each row execute procedure public.ensure_quote_settings();

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quote_number text not null,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled')),
  issue_date date not null default current_date,
  expiry_date date,
  customer_id uuid,
  customer_snapshot jsonb not null,
  company_snapshot jsonb not null,
  title text not null default '',
  notes text,
  terms text,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(18, 2) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 2) not null default 0 check (discount_total >= 0),
  taxable_total numeric(18, 2) not null default 0 check (taxable_total >= 0),
  tax_total numeric(18, 2) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 2) not null default 0 check (grand_total >= 0),
  created_by uuid not null references auth.users (id),
  updated_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, quote_number),
  unique (id, organization_id),
  foreign key (customer_id, organization_id)
    references public.customers (id, organization_id)
);

create index quotes_organization_issue_date_idx
  on public.quotes (organization_id, issue_date desc);
create index quotes_organization_status_idx
  on public.quotes (organization_id, status);
create index quotes_organization_customer_idx
  on public.quotes (organization_id, customer_id);

create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null,
  organization_id uuid not null,
  product_id uuid,
  position integer not null check (position >= 0),
  name_snapshot text not null check (char_length(btrim(name_snapshot)) between 1 and 180),
  description_snapshot text,
  sku_snapshot text,
  unit_snapshot text not null,
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_price numeric(18, 4) not null check (unit_price >= 0),
  discount_type text not null default 'percent'
    check (discount_type in ('percent', 'fixed')),
  discount_value numeric(18, 4) not null default 0 check (discount_value >= 0),
  tax_rate numeric(7, 4) not null default 0 check (tax_rate between 0 and 100),
  subtotal numeric(18, 2) not null check (subtotal >= 0),
  discount_amount numeric(18, 2) not null check (discount_amount >= 0),
  taxable_amount numeric(18, 2) not null check (taxable_amount >= 0),
  tax_amount numeric(18, 2) not null check (tax_amount >= 0),
  total_amount numeric(18, 2) not null check (total_amount >= 0),
  created_at timestamptz not null default now(),
  foreign key (quote_id, organization_id)
    references public.quotes (id, organization_id) on delete cascade,
  foreign key (product_id, organization_id)
    references public.products (id, organization_id)
);

create index quote_items_quote_position_idx
  on public.quote_items (quote_id, position);

create table public.quote_events (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null,
  organization_id uuid not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (quote_id, organization_id)
    references public.quotes (id, organization_id) on delete cascade
);

create index quote_events_quote_created_idx
  on public.quote_events (quote_id, created_at desc);

create function public.save_quote_draft(
  target_quote_id uuid,
  target_organization_id uuid,
  quote_data jsonb,
  item_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  settings_row public.quote_settings%rowtype;
  company_row public.organizations%rowtype;
  customer_row public.customers%rowtype;
  saved_quote_id uuid;
  assigned_quote_number text;
  item jsonb;
  item_position integer := 0;
  line_quantity numeric;
  line_unit_price numeric;
  line_discount_type text;
  line_discount_value numeric;
  line_tax_rate numeric;
  line_subtotal numeric(18, 2);
  line_discount numeric(18, 2);
  line_taxable numeric(18, 2);
  line_tax numeric(18, 2);
  line_total numeric(18, 2);
  product_record public.products%rowtype;
  sum_subtotal numeric(18, 2) := 0;
  sum_discount numeric(18, 2) := 0;
  sum_taxable numeric(18, 2) := 0;
  sum_tax numeric(18, 2) := 0;
  sum_total numeric(18, 2) := 0;
  customer_copy jsonb;
  company_copy jsonb;
  issue_date_value date;
  expiry_date_value date;
  title_value text;
  notes_value text;
  terms_value text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager', 'member') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if jsonb_typeof(item_data) <> 'array'
     or jsonb_array_length(item_data) < 1
     or jsonb_array_length(item_data) > 500 then
    raise exception 'A quote must contain between 1 and 500 items'
      using errcode = '22023';
  end if;

  select * into company_row
  from public.organizations
  where id = target_organization_id;

  if not found then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;

  select * into settings_row
  from public.quote_settings
  where organization_id = target_organization_id
  for update;

  if not found then
    insert into public.quote_settings (organization_id)
    values (target_organization_id)
    returning * into settings_row;
  end if;

  issue_date_value := coalesce(nullif(quote_data ->> 'issue_date', '')::date, current_date);
  expiry_date_value := nullif(quote_data ->> 'expiry_date', '')::date;
  title_value := left(btrim(coalesce(quote_data ->> 'title', '')), 180);
  notes_value := nullif(btrim(coalesce(quote_data ->> 'notes', '')), '');
  terms_value := nullif(btrim(coalesce(quote_data ->> 'terms', settings_row.default_terms, '')), '');

  if expiry_date_value is not null and expiry_date_value < issue_date_value then
    raise exception 'Expiry date cannot be before issue date' using errcode = '22023';
  end if;

  if nullif(quote_data ->> 'customer_id', '') is null then
    raise exception 'Customer is required' using errcode = '22023';
  end if;

  select * into customer_row
  from public.customers
  where id = (quote_data ->> 'customer_id')::uuid
    and organization_id = target_organization_id;

  if not found then
    raise exception 'Customer not found in this company' using errcode = 'P0002';
  end if;

  customer_copy := jsonb_build_object(
    'id', customer_row.id,
    'name', customer_row.name,
    'email', customer_row.email,
    'phone', customer_row.phone,
    'tax_number', customer_row.tax_number,
    'address', customer_row.address
  );
  company_copy := jsonb_build_object(
    'id', company_row.id,
    'name', company_row.name,
    'email', settings_row.company_email,
    'phone', settings_row.company_phone,
    'address', settings_row.company_address,
    'logo_url', settings_row.logo_url,
    'brand_color', settings_row.brand_color,
    'show_sku', settings_row.show_sku,
    'show_discount', settings_row.show_discount,
    'show_tax', settings_row.show_tax,
    'footer', settings_row.footer
  );

  if target_quote_id is null then
    assigned_quote_number := settings_row.number_prefix || '-' ||
      lpad(settings_row.next_number::text, settings_row.number_padding, '0');
    update public.quote_settings
    set next_number = next_number + 1,
        updated_at = now()
    where organization_id = target_organization_id;

    insert into public.quotes (
      organization_id, quote_number, status, issue_date, expiry_date,
      customer_id, customer_snapshot, company_snapshot, title, notes, terms,
      currency_code, created_by, updated_by
    )
    values (
      target_organization_id, assigned_quote_number, 'draft',
      issue_date_value, expiry_date_value, customer_row.id, customer_copy,
      company_copy, title_value, notes_value, terms_value,
      settings_row.currency_code, current_user_id, current_user_id
    )
    returning id into saved_quote_id;
  else
    select quote.id into saved_quote_id
    from public.quotes quote
    where quote.id = target_quote_id
      and quote.organization_id = target_organization_id
      and quote.status = 'draft'
    for update;

    if not found then
      raise exception 'Only a draft quote in this company can be edited'
        using errcode = '42501';
    end if;

    update public.quotes
    set issue_date = issue_date_value,
        expiry_date = expiry_date_value,
        customer_id = customer_row.id,
        customer_snapshot = customer_copy,
        company_snapshot = company_copy,
        title = title_value,
        notes = notes_value,
        terms = terms_value,
        updated_by = current_user_id,
        updated_at = now()
    where id = saved_quote_id;

    delete from public.quote_items where quote_id = saved_quote_id;
  end if;

  for item in select value from jsonb_array_elements(item_data)
  loop
    item_position := item_position + 1;
    line_quantity := (item ->> 'quantity')::numeric;
    line_unit_price := (item ->> 'unit_price')::numeric;
    line_discount_type := coalesce(item ->> 'discount_type', 'percent');
    line_discount_value := coalesce(nullif(item ->> 'discount_value', '')::numeric, 0);
    line_tax_rate := coalesce(nullif(item ->> 'tax_rate', '')::numeric, 0);

    if line_quantity <= 0 or line_quantity > 999999999999
       or line_unit_price < 0 or line_discount_value < 0
       or line_tax_rate < 0 or line_tax_rate > 100
       or line_discount_type not in ('percent', 'fixed') then
      raise exception 'Invalid quote item values' using errcode = '22023';
    end if;

    line_subtotal := round(line_quantity * line_unit_price, 2);
    if line_discount_type = 'percent' then
      if line_discount_value > 100 then
        raise exception 'Percentage discount cannot exceed 100'
          using errcode = '22023';
      end if;
      line_discount := round(line_subtotal * line_discount_value / 100, 2);
    else
      line_discount := round(line_discount_value, 2);
    end if;

    if line_discount > line_subtotal then
      raise exception 'Discount cannot exceed line subtotal' using errcode = '22023';
    end if;

    line_taxable := line_subtotal - line_discount;
    line_tax := round(line_taxable * line_tax_rate / 100, 2);
    line_total := line_taxable + line_tax;

    if nullif(item ->> 'product_id', '') is not null then
      select * into product_record
      from public.products
      where id = (item ->> 'product_id')::uuid
        and organization_id = target_organization_id;
      if not found then
        raise exception 'Product not found in this company' using errcode = 'P0002';
      end if;
    end if;

    if char_length(btrim(coalesce(item ->> 'name', ''))) not between 1 and 180
       or char_length(coalesce(item ->> 'unit', '')) > 40 then
      raise exception 'Invalid item description' using errcode = '22023';
    end if;

    insert into public.quote_items (
      quote_id, organization_id, product_id, position,
      name_snapshot, description_snapshot, sku_snapshot, unit_snapshot,
      quantity, unit_price, discount_type, discount_value, tax_rate,
      subtotal, discount_amount, taxable_amount, tax_amount, total_amount
    )
    values (
      saved_quote_id, target_organization_id,
      nullif(item ->> 'product_id', '')::uuid, item_position,
      btrim(item ->> 'name'), nullif(item ->> 'description', ''),
      nullif(item ->> 'sku', ''), coalesce(nullif(btrim(item ->> 'unit'), ''), 'قطعة'),
      line_quantity, line_unit_price, line_discount_type, line_discount_value,
      line_tax_rate, line_subtotal, line_discount, line_taxable, line_tax, line_total
    );

    sum_subtotal := sum_subtotal + line_subtotal;
    sum_discount := sum_discount + line_discount;
    sum_taxable := sum_taxable + line_taxable;
    sum_tax := sum_tax + line_tax;
    sum_total := sum_total + line_total;
  end loop;

  update public.quotes
  set subtotal = sum_subtotal,
      discount_total = sum_discount,
      taxable_total = sum_taxable,
      tax_total = sum_tax,
      grand_total = sum_total,
      updated_by = current_user_id,
      updated_at = now()
  where id = saved_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    saved_quote_id, target_organization_id, current_user_id,
    case when target_quote_id is null then 'created' else 'draft_updated' end,
    jsonb_build_object(
      'subtotal', sum_subtotal,
      'discount_total', sum_discount,
      'tax_total', sum_tax,
      'grand_total', sum_total
    )
  );

  return saved_quote_id;
end;
$$;

create function public.change_quote_status(
  target_quote_id uuid,
  target_organization_id uuid,
  next_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_row public.quotes%rowtype;
  previous_status text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager', 'member') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select * into quote_row
  from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found' using errcode = 'P0002';
  end if;

  previous_status := quote_row.status;

  if next_status = 'sent' and previous_status = 'draft' then
    null;
  elsif next_status in ('accepted', 'rejected', 'cancelled')
        and previous_status = 'sent' then
    null;
  elsif next_status = 'expired'
        and previous_status = 'sent'
        and quote_row.expiry_date is not null
        and quote_row.expiry_date < current_date then
    null;
  elsif next_status = previous_status then
    return;
  else
    raise exception 'Invalid quote status transition' using errcode = '22023';
  end if;

  update public.quotes
  set status = next_status,
      updated_by = current_user_id,
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'status_changed',
    jsonb_build_object('from', previous_status, 'to', next_status)
  );
end;
$$;

create function public.delete_quote_draft(
  target_quote_id uuid,
  target_organization_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  quote_number_value text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select role into actor_role
  from public.org_memberships
  where organization_id = target_organization_id
    and user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager', 'member') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  select quote.quote_number into quote_number_value
  from public.quotes quote
  where quote.id = target_quote_id
    and quote.organization_id = target_organization_id
    and quote.status = 'draft'
  for update;

  if not found then
    raise exception 'Only a draft quote in this company can be deleted'
      using errcode = '42501';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.deleted', 'quote',
    target_quote_id::text, jsonb_build_object('quote_number', quote_number_value)
  );

  delete from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id
    and status = 'draft';
end;
$$;

create function public.get_quote_stats(target_organization_id uuid)
returns table (
  total_count bigint,
  total_value numeric,
  accepted_count bigint,
  rejected_count bigint,
  open_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(target_organization_id) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  return query
  select
    count(*)::bigint,
    coalesce(sum(quote.grand_total), 0)::numeric,
    count(*) filter (where quote.status = 'accepted')::bigint,
    count(*) filter (where quote.status = 'rejected')::bigint,
    count(*) filter (where quote.status in ('draft', 'sent')
      and not (quote.status = 'sent' and quote.expiry_date < current_date))::bigint
  from public.quotes quote
  where quote.organization_id = target_organization_id;
end;
$$;

alter table public.customers enable row level security;
alter table public.products enable row level security;
alter table public.quote_settings enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
alter table public.quote_events enable row level security;

create policy "Company members can view customers"
  on public.customers for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can manage customers"
  on public.customers for all to authenticated
  using (public.has_org_permission(organization_id, 'manage_operations'))
  with check (public.has_org_permission(organization_id, 'manage_operations'));

create policy "Company members can view products"
  on public.products for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can manage products"
  on public.products for all to authenticated
  using (public.has_org_permission(organization_id, 'manage_operations'))
  with check (public.has_org_permission(organization_id, 'manage_operations'));

create policy "Company members can view quote settings"
  on public.quote_settings for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company owners can manage quote settings"
  on public.quote_settings for update to authenticated
  using (public.has_org_permission(organization_id, 'manage_company'))
  with check (public.has_org_permission(organization_id, 'manage_company'));

create policy "Company members can view quotes"
  on public.quotes for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view quote items"
  on public.quote_items for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view quote events"
  on public.quote_events for select to authenticated
  using (public.is_org_member(organization_id));

revoke all on function public.ensure_quote_settings() from public;
revoke all on function public.save_quote_draft(uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.change_quote_status(uuid, uuid, text) from public;
revoke all on function public.delete_quote_draft(uuid, uuid) from public;
revoke all on function public.get_quote_stats(uuid) from public;
grant execute on function public.save_quote_draft(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.change_quote_status(uuid, uuid, text) to authenticated;
grant execute on function public.delete_quote_draft(uuid, uuid) to authenticated;
grant execute on function public.get_quote_stats(uuid) to authenticated;
