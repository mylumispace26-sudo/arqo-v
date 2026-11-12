-- Consolidated legacy source: 202611010006_customer_management.sql
alter table public.customers
  add column if not exists customer_type text not null default 'business'
    check (customer_type in ('individual', 'business')),
  add column if not exists is_active boolean not null default true,
  add column if not exists trade_name text,
  add column if not exists website text,
  add column if not exists country text,
  add column if not exists city text,
  add column if not exists commercial_registration text,
  add column if not exists national_address text,
  add column if not exists notes text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists source_system text not null default 'manual'
    check (source_system in ('manual', 'daftra', 'other')),
  add column if not exists source_customer_id text
    check (source_customer_id is null or char_length(source_customer_id) between 1 and 180);

create index if not exists customers_organization_status_name_idx
  on public.customers (organization_id, is_active, name);

create unique index if not exists customers_organization_source_customer_idx
  on public.customers (organization_id, source_system, source_customer_id);

create table if not exists public.customer_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  author_user_id uuid references auth.users (id) on delete set null,
  content text not null check (char_length(btrim(content)) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete cascade
);

create index if not exists customer_notes_org_customer_created_idx
  on public.customer_notes (organization_id, customer_id, created_at desc);

alter table public.customer_notes enable row level security;

create policy "Company members can view customer notes"
  on public.customer_notes for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can manage customer notes"
  on public.customer_notes for all to authenticated
  using (public.has_org_permission(organization_id, 'manage_operations'))
  with check (public.has_org_permission(organization_id, 'manage_operations'));

alter table public.sales_invoices
  add column if not exists source_customer_id text
    check (source_customer_id is null or char_length(source_customer_id) between 1 and 180);

create function public.link_imported_sales_invoice_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  external_customer_id text;
  candidate_count integer;
begin
  external_customer_id := nullif(btrim(coalesce(new.source_raw ->> '_source_customer_id', '')), '');
  if char_length(coalesce(external_customer_id, '')) > 180 then
    external_customer_id := null;
  end if;
  if external_customer_id is null and tg_op = 'UPDATE' then
    new.source_customer_id := old.source_customer_id;
    if new.customer_id is null then
      new.customer_id := old.customer_id;
    end if;
    return new;
  end if;
  new.source_customer_id := external_customer_id;

  if new.customer_id is not null then
    return new;
  end if;

  if external_customer_id is not null then
    select count(*), (array_agg(customer.id))[1]
      into candidate_count, new.customer_id
    from public.customers customer
    where customer.organization_id = new.organization_id
      and customer.source_system = new.source
      and customer.source_customer_id = external_customer_id;

    if candidate_count = 1 then
      new.customer_snapshot := new.customer_snapshot ||
        jsonb_strip_nulls(jsonb_build_object('source_customer_id', external_customer_id));
      return new;
    end if;
    if candidate_count > 1 then
      new.customer_id := null;
      return new;
    end if;
  end if;

  select count(*), (array_agg(customer.id))[1]
    into candidate_count, new.customer_id
  from public.customers customer
  where customer.organization_id = new.organization_id
    and (
      (
        nullif(btrim(coalesce(new.customer_snapshot ->> 'tax_number', '')), '') is not null
        and customer.tax_number = btrim(new.customer_snapshot ->> 'tax_number')
      )
      or (
        nullif(btrim(coalesce(new.customer_snapshot ->> 'email', '')), '') is not null
        and lower(btrim(customer.email)) = lower(btrim(new.customer_snapshot ->> 'email'))
      )
      or (
        nullif(btrim(coalesce(new.customer_snapshot ->> 'phone', '')), '') is not null
        and btrim(customer.phone) = btrim(new.customer_snapshot ->> 'phone')
      )
    );

  if candidate_count <> 1 then
    new.customer_id := null;
  end if;
  new.customer_snapshot := new.customer_snapshot ||
    jsonb_strip_nulls(jsonb_build_object('source_customer_id', external_customer_id));
  return new;
end;
$$;

create trigger link_imported_sales_invoice_customer
  before insert or update of customer_id, source, source_raw, customer_snapshot
  on public.sales_invoices
  for each row execute function public.link_imported_sales_invoice_customer();

create function public.snapshot_quote_customer_details()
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

create trigger snapshot_quote_customer_details
  before insert or update of customer_id, customer_snapshot
  on public.quotes
  for each row execute function public.snapshot_quote_customer_details();

create or replace function public.get_customer_transaction_summaries(
  target_organization_id uuid
)
returns table (
  customer_id uuid,
  quote_count bigint,
  sales_invoice_count bigint,
  invoice_currency_code text,
  invoice_total numeric,
  paid_total numeric,
  outstanding_total numeric,
  last_interaction date
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(target_organization_id) then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  return query
  with quote_summary as (
    select quote.customer_id, count(*)::bigint as quote_count, max(quote.issue_date) as last_date
    from public.quotes quote
    where quote.organization_id = target_organization_id
      and quote.customer_id is not null
    group by quote.customer_id
  ),
  invoice_summary as (
    select
      invoice.customer_id,
      count(*)::bigint as invoice_count,
      count(distinct invoice.currency_code)::integer as currency_count,
      min(invoice.currency_code) as currency_code,
      sum(invoice.source_grand_total) as invoice_total,
      sum(invoice.source_paid_total) as paid_total,
      sum(greatest(invoice.source_grand_total - invoice.source_paid_total, 0)) as outstanding_total,
      max(invoice.issue_date) as last_date
    from public.sales_invoices invoice
    where invoice.organization_id = target_organization_id
      and invoice.customer_id is not null
    group by invoice.customer_id
  )
  select
    customer.id,
    coalesce(quote_summary.quote_count, 0),
    coalesce(invoice_summary.invoice_count, 0),
    case when invoice_summary.currency_count = 1 then invoice_summary.currency_code else null end,
    case when invoice_summary.currency_count = 1 then invoice_summary.invoice_total else null end,
    case when invoice_summary.currency_count = 1 then invoice_summary.paid_total else null end,
    case when invoice_summary.currency_count = 1 then invoice_summary.outstanding_total else null end,
    greatest(quote_summary.last_date, invoice_summary.last_date)
  from public.customers customer
  left join quote_summary on quote_summary.customer_id = customer.id
  left join invoice_summary on invoice_summary.customer_id = customer.id
  where customer.organization_id = target_organization_id;
end;
$$;

grant execute on function public.get_customer_transaction_summaries(uuid) to authenticated;
