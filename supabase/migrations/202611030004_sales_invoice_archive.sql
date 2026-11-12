-- Consolidated legacy source: 202611010002_sales_invoice_archive.sql
create table public.sales_import_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  source text not null check (source in ('daftra', 'other')),
  file_name text not null check (char_length(file_name) between 1 and 255),
  status text not null default 'processing'
    check (status in ('processing', 'completed', 'completed_with_errors', 'failed')),
  total_rows integer not null default 0 check (total_rows >= 0),
  imported_rows integer not null default 0 check (imported_rows >= 0),
  updated_rows integer not null default 0 check (updated_rows >= 0),
  failed_rows integer not null default 0 check (failed_rows >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_by uuid not null references auth.users (id),
  unique (id, organization_id)
);

create index sales_import_batches_org_started_idx
  on public.sales_import_batches (organization_id, started_at desc);

create table public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  source text not null check (source in ('daftra', 'other')),
  source_invoice_id text not null check (char_length(btrim(source_invoice_id)) between 1 and 180),
  invoice_number text not null check (char_length(btrim(invoice_number)) between 1 and 100),
  source_status text not null default '',
  issue_date date not null,
  due_date date,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  customer_id uuid,
  customer_snapshot jsonb not null,
  source_subtotal numeric(18, 2) not null default 0 check (source_subtotal >= 0),
  source_discount_total numeric(18, 2) not null default 0 check (source_discount_total >= 0),
  source_taxable_total numeric(18, 2) not null default 0 check (source_taxable_total >= 0),
  source_tax_total numeric(18, 2) not null default 0 check (source_tax_total >= 0),
  source_grand_total numeric(18, 2) not null check (source_grand_total >= 0),
  source_paid_total numeric(18, 2) not null default 0 check (source_paid_total >= 0),
  notes text,
  source_document_url text check (
    source_document_url is null or
    (char_length(source_document_url) <= 2048 and source_document_url ~ '^https://')
  ),
  source_raw jsonb not null default '{}'::jsonb,
  last_import_batch_id uuid not null,
  source_updated_at timestamptz,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, source, source_invoice_id),
  unique (id, organization_id),
  foreign key (customer_id, organization_id)
    references public.customers (id, organization_id),
  foreign key (last_import_batch_id, organization_id)
    references public.sales_import_batches (id, organization_id)
);

create index sales_invoices_org_issue_date_idx
  on public.sales_invoices (organization_id, issue_date desc);
create index sales_invoices_org_customer_idx
  on public.sales_invoices (organization_id, customer_id);
create index sales_invoices_org_due_date_idx
  on public.sales_invoices (organization_id, due_date)
  where source_grand_total > source_paid_total;

create table public.sales_invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  product_id uuid,
  position integer not null check (position >= 0),
  source_item_id text,
  name_snapshot text not null check (char_length(btrim(name_snapshot)) between 1 and 180),
  sku_snapshot text,
  description_snapshot text,
  unit_snapshot text not null default 'قطعة',
  quantity numeric(18, 4) not null check (quantity > 0),
  unit_price numeric(18, 4) not null check (unit_price >= 0),
  discount_type text not null default 'fixed'
    check (discount_type in ('percent', 'fixed')),
  discount_value numeric(18, 4) not null default 0 check (discount_value >= 0),
  tax_rate numeric(7, 4) not null default 0 check (tax_rate between 0 and 100),
  subtotal numeric(18, 2) not null check (subtotal >= 0),
  discount_amount numeric(18, 2) not null check (discount_amount >= 0),
  taxable_amount numeric(18, 2) not null check (taxable_amount >= 0),
  tax_amount numeric(18, 2) not null check (tax_amount >= 0),
  total_amount numeric(18, 2) not null check (total_amount >= 0),
  source_raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (invoice_id, organization_id)
    references public.sales_invoices (id, organization_id) on delete cascade,
  foreign key (product_id, organization_id)
    references public.products (id, organization_id)
);

create index sales_invoice_items_invoice_position_idx
  on public.sales_invoice_items (invoice_id, position);
create index sales_invoice_items_org_product_idx
  on public.sales_invoice_items (organization_id, product_id)
  where product_id is not null;

create table public.sales_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  source text not null check (source in ('daftra', 'other')),
  source_payment_id text,
  payment_date date,
  amount numeric(18, 2) not null check (amount > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  payment_method text,
  source_raw jsonb not null default '{}'::jsonb,
  imported_at timestamptz not null default now(),
  foreign key (invoice_id, organization_id)
    references public.sales_invoices (id, organization_id) on delete cascade
);

create unique index sales_invoice_payments_source_id_idx
  on public.sales_invoice_payments (organization_id, source, source_payment_id)
  where source_payment_id is not null;
create index sales_invoice_payments_invoice_date_idx
  on public.sales_invoice_payments (invoice_id, payment_date);

create table public.sales_invoice_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  source text not null check (source in ('daftra', 'other')),
  source_attachment_id text,
  file_name text not null check (char_length(file_name) between 1 and 255),
  content_type text,
  source_url text not null check (
    char_length(source_url) <= 2048 and source_url ~ '^https://'
  ),
  created_at timestamptz not null default now(),
  foreign key (invoice_id, organization_id)
    references public.sales_invoices (id, organization_id) on delete cascade
);

create table public.sales_invoice_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  import_batch_id uuid,
  actor_user_id uuid references auth.users (id) on delete set null,
  event_type text not null check (event_type in ('imported', 'source_updated')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (invoice_id, organization_id)
    references public.sales_invoices (id, organization_id) on delete cascade,
  foreign key (import_batch_id, organization_id)
    references public.sales_import_batches (id, organization_id)
);

create index sales_invoice_events_invoice_created_idx
  on public.sales_invoice_events (invoice_id, created_at desc);

create table public.sales_import_errors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  batch_id uuid not null,
  row_number integer not null check (row_number > 0),
  source_invoice_id text,
  message text not null,
  source_raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (batch_id, organization_id)
    references public.sales_import_batches (id, organization_id) on delete cascade
);

create index sales_import_errors_batch_row_idx
  on public.sales_import_errors (batch_id, row_number);

create function public.get_sales_invoice_stats(
  target_organization_id uuid,
  period_start date,
  period_end date
)
returns table (
  invoice_count bigint,
  sales_total numeric,
  paid_count bigint,
  unpaid_count bigint,
  partially_paid_count bigint,
  overdue_count bigint,
  outstanding_total numeric,
  collected_total numeric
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
  if period_start is null or period_end is null or period_end < period_start then
    raise exception 'Invalid reporting period' using errcode = '22023';
  end if;

  return query
  select
    count(*)::bigint,
    coalesce(sum(invoice.source_grand_total), 0)::numeric,
    count(*) filter (
      where lower(btrim(invoice.source_status)) not in (
        'draft', 'مسودة', 'unissued', 'cancelled', 'canceled', 'void', 'voided',
        'ملغاة', 'ملغي', 'ملغى'
      )
      and invoice.source_grand_total > 0
      and invoice.source_paid_total >= invoice.source_grand_total
    )::bigint,
    count(*) filter (
      where lower(btrim(invoice.source_status)) not in (
        'draft', 'مسودة', 'unissued', 'cancelled', 'canceled', 'void', 'voided',
        'ملغاة', 'ملغي', 'ملغى'
      )
      and invoice.source_paid_total = 0
      and (invoice.due_date is null or invoice.due_date >= current_date)
    )::bigint,
    count(*) filter (
      where lower(btrim(invoice.source_status)) not in (
        'draft', 'مسودة', 'unissued', 'cancelled', 'canceled', 'void', 'voided',
        'ملغاة', 'ملغي', 'ملغى'
      )
      and invoice.source_paid_total > 0
      and invoice.source_paid_total < invoice.source_grand_total
    )::bigint,
    count(*) filter (
      where lower(btrim(invoice.source_status)) not in (
        'draft', 'مسودة', 'unissued', 'cancelled', 'canceled', 'void', 'voided',
        'ملغاة', 'ملغي', 'ملغى'
      )
      and invoice.due_date < current_date
      and invoice.source_paid_total < invoice.source_grand_total
    )::bigint,
    coalesce(sum(greatest(
      invoice.source_grand_total - invoice.source_paid_total, 0
    )), 0)::numeric,
    coalesce(sum(invoice.source_paid_total), 0)::numeric
  from public.sales_invoices invoice
  where invoice.organization_id = target_organization_id
    and invoice.issue_date between period_start and period_end
    and lower(btrim(invoice.source_status)) not in (
      'draft', 'مسودة', 'unissued', 'cancelled', 'canceled', 'void', 'voided',
      'ملغاة', 'ملغي', 'ملغى'
    );
end;
$$;

create view public.sales_invoice_archive
with (security_invoker = true)
as
select
  invoice.*,
  case
    when lower(btrim(invoice.source_status)) in (
      'draft', 'مسودة', 'unissued'
    ) then 'draft'
    when lower(btrim(invoice.source_status)) in (
      'cancelled', 'canceled', 'void', 'voided', 'ملغاة', 'ملغي', 'ملغى'
    ) then 'cancelled'
    when invoice.source_paid_total >= invoice.source_grand_total
      and invoice.source_grand_total > 0 then 'paid'
    when invoice.source_paid_total > 0 then 'partially_paid'
    when invoice.due_date < current_date
      and invoice.source_paid_total < invoice.source_grand_total then 'overdue'
    else 'unpaid'
  end as derived_status,
  greatest(invoice.source_grand_total - invoice.source_paid_total, 0)::numeric(18, 2)
    as outstanding_total
from public.sales_invoices invoice;

create function public.import_sales_invoice_batch(
  target_organization_id uuid,
  target_source text,
  target_file_name text,
  invoice_data jsonb
)
returns table (
  batch_id uuid,
  imported_count integer,
  updated_count integer,
  failed_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  actor_role text;
  new_batch_id uuid;
  invoice jsonb;
  line jsonb;
  payment jsonb;
  attachment jsonb;
  invoice_id_value uuid;
  was_existing boolean;
  row_number_value integer := 0;
  imported_value integer := 0;
  updated_value integer := 0;
  failed_value integer := 0;
  line_position integer;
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
  paid_total numeric(18, 2);
  failure_message text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select membership.role into actor_role
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = current_user_id;

  if actor_role is null or actor_role not in ('owner', 'admin', 'manager', 'member') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if target_source not in ('daftra', 'other')
     or char_length(btrim(target_file_name)) not between 1 and 255
     or jsonb_typeof(invoice_data) <> 'array'
     or jsonb_array_length(invoice_data) < 1
     or jsonb_array_length(invoice_data) > 500 then
    raise exception 'Invalid import batch' using errcode = '22023';
  end if;

  insert into public.sales_import_batches (
    organization_id, source, file_name, total_rows, created_by
  )
  values (
    target_organization_id, target_source, left(btrim(target_file_name), 255),
    jsonb_array_length(invoice_data), current_user_id
  )
  returning id into new_batch_id;

  for invoice in select value from jsonb_array_elements(invoice_data)
  loop
    row_number_value := row_number_value + 1;
    begin
      if jsonb_typeof(invoice) <> 'object'
         or char_length(btrim(coalesce(invoice ->> 'source_invoice_id', ''))) not between 1 and 180
         or char_length(btrim(coalesce(invoice ->> 'invoice_number', ''))) not between 1 and 100
         or char_length(btrim(coalesce(invoice ->> 'customer_name', ''))) not between 1 and 180
         or char_length(coalesce(invoice ->> 'source_status', '')) > 100
         or invoice ->> 'issue_date' !~ '^\d{4}-\d{2}-\d{2}$'
         or coalesce(invoice ->> 'currency_code', '') !~ '^[A-Z]{3}$'
         or jsonb_typeof(coalesce(invoice -> 'items', '[]'::jsonb)) <> 'array'
         or jsonb_array_length(coalesce(invoice -> 'items', '[]'::jsonb)) > 500
         or jsonb_typeof(coalesce(invoice -> 'payments', '[]'::jsonb)) <> 'array'
         or jsonb_array_length(coalesce(invoice -> 'payments', '[]'::jsonb)) > 100
         or jsonb_typeof(coalesce(invoice -> 'attachments', '[]'::jsonb)) <> 'array'
         or jsonb_array_length(coalesce(invoice -> 'attachments', '[]'::jsonb)) > 20 then
        raise exception 'بيانات الفاتورة أو أحد الحقول الأساسية غير صالح.';
      end if;

      perform (invoice ->> 'issue_date')::date;
      if nullif(invoice ->> 'due_date', '') is not null then
        if invoice ->> 'due_date' !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception 'تاريخ الاستحقاق غير صالح.';
        end if;
        perform (invoice ->> 'due_date')::date;
      end if;
      if nullif(invoice ->> 'source_updated_at', '') is not null then
        perform (invoice ->> 'source_updated_at')::timestamptz;
      end if;

      if nullif(invoice ->> 'customer_id', '') is not null and not exists (
        select 1 from public.customers customer
        where customer.id = (invoice ->> 'customer_id')::uuid
          and customer.organization_id = target_organization_id
      ) then
        raise exception 'العميل المرتبط لا ينتمي لملف الشركة.';
      end if;

      if jsonb_typeof(coalesce(invoice -> 'source_raw', '{}'::jsonb)) <> 'object' then
        raise exception 'البيانات المصدرية الخام غير صالحة.';
      end if;

      select exists (
        select 1
        from public.sales_invoices existing
        where existing.organization_id = target_organization_id
          and existing.source = target_source
          and existing.source_invoice_id = btrim(invoice ->> 'source_invoice_id')
      ) into was_existing;

      paid_total := coalesce(nullif(invoice ->> 'source_paid_total', '')::numeric, 0);
      if paid_total < 0 then
        raise exception 'المبلغ المدفوع لا يمكن أن يكون سالبًا.';
      end if;

      insert into public.sales_invoices (
        organization_id, source, source_invoice_id, invoice_number,
        source_status, issue_date, due_date, currency_code,
        customer_id, customer_snapshot, source_subtotal, source_discount_total,
        source_taxable_total, source_tax_total, source_grand_total,
        source_paid_total, notes, source_document_url, source_raw,
        last_import_batch_id, source_updated_at
      )
      values (
        target_organization_id, target_source, btrim(invoice ->> 'source_invoice_id'),
        btrim(invoice ->> 'invoice_number'), left(coalesce(invoice ->> 'source_status', ''), 100),
        (invoice ->> 'issue_date')::date, nullif(invoice ->> 'due_date', '')::date,
        invoice ->> 'currency_code',
        nullif(invoice ->> 'customer_id', '')::uuid,
        jsonb_build_object(
          'name', left(btrim(invoice ->> 'customer_name'), 180),
          'email', nullif(left(coalesce(invoice ->> 'customer_email', ''), 320), ''),
          'phone', nullif(left(coalesce(invoice ->> 'customer_phone', ''), 40), ''),
          'address', nullif(left(coalesce(invoice ->> 'customer_address', ''), 1000), ''),
          'tax_number', nullif(left(coalesce(invoice ->> 'customer_tax_number', ''), 80), '')
        ),
        coalesce(nullif(invoice ->> 'source_subtotal', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_discount_total', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_taxable_total', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_tax_total', '')::numeric, 0),
        (invoice ->> 'source_grand_total')::numeric,
        paid_total,
        nullif(left(coalesce(invoice ->> 'notes', ''), 10000), ''),
        nullif(invoice ->> 'source_document_url', ''),
        coalesce(invoice -> 'source_raw', '{}'::jsonb),
        new_batch_id,
        nullif(invoice ->> 'source_updated_at', '')::timestamptz
      )
      on conflict (organization_id, source, source_invoice_id)
      do update set
        invoice_number = excluded.invoice_number,
        source_status = excluded.source_status,
        issue_date = excluded.issue_date,
        due_date = excluded.due_date,
        currency_code = excluded.currency_code,
        customer_id = excluded.customer_id,
        customer_snapshot = excluded.customer_snapshot,
        source_subtotal = excluded.source_subtotal,
        source_discount_total = excluded.source_discount_total,
        source_taxable_total = excluded.source_taxable_total,
        source_tax_total = excluded.source_tax_total,
        source_grand_total = excluded.source_grand_total,
        source_paid_total = excluded.source_paid_total,
        notes = excluded.notes,
        source_document_url = excluded.source_document_url,
        source_raw = excluded.source_raw,
        last_import_batch_id = excluded.last_import_batch_id,
        source_updated_at = excluded.source_updated_at,
        updated_at = now()
      returning id into invoice_id_value;

      delete from public.sales_invoice_items
      where invoice_id = invoice_id_value and organization_id = target_organization_id;
      delete from public.sales_invoice_payments
      where invoice_id = invoice_id_value and organization_id = target_organization_id;
      delete from public.sales_invoice_attachments
      where invoice_id = invoice_id_value and organization_id = target_organization_id;

      line_position := 0;
      for line in select value from jsonb_array_elements(coalesce(invoice -> 'items', '[]'::jsonb))
      loop
        line_position := line_position + 1;
        if char_length(btrim(coalesce(line ->> 'name', ''))) not between 1 and 180
           or char_length(coalesce(line ->> 'unit', '')) > 40
           or jsonb_typeof(coalesce(line -> 'source_raw', '{}'::jsonb)) <> 'object' then
          raise exception 'بيانات البند رقم % غير صالحة.', line_position;
        end if;

        line_quantity := (line ->> 'quantity')::numeric;
        line_unit_price := (line ->> 'unit_price')::numeric;
        line_discount_type := coalesce(nullif(line ->> 'discount_type', ''), 'fixed');
        line_discount_value := coalesce(nullif(line ->> 'discount_value', '')::numeric, 0);
        line_tax_rate := coalesce(nullif(line ->> 'tax_rate', '')::numeric, 0);
        if line_quantity <= 0 or line_quantity > 999999999999
           or line_unit_price < 0 or line_discount_value < 0
           or line_tax_rate < 0 or line_tax_rate > 100
           or line_discount_type not in ('percent', 'fixed')
           or (line_discount_type = 'percent' and line_discount_value > 100) then
          raise exception 'قيم الكمية أو السعر أو الخصم أو الضريبة في البند رقم % غير صالحة.', line_position;
        end if;

        if nullif(line ->> 'product_id', '') is not null and not exists (
          select 1 from public.products product
          where product.id = (line ->> 'product_id')::uuid
            and product.organization_id = target_organization_id
        ) then
          raise exception 'المنتج المرتبط في البند رقم % لا ينتمي لملف الشركة.', line_position;
        end if;

        line_subtotal := round(line_quantity * line_unit_price, 2);
        line_discount := case
          when line_discount_type = 'percent'
            then round(line_subtotal * line_discount_value / 100, 2)
          else round(line_discount_value, 2)
        end;
        if line_discount > line_subtotal then
          raise exception 'خصم البند رقم % أكبر من قيمة البند.', line_position;
        end if;
        line_taxable := line_subtotal - line_discount;
        line_tax := round(line_taxable * line_tax_rate / 100, 2);
        line_total := line_taxable + line_tax;

        insert into public.sales_invoice_items (
          organization_id, invoice_id, product_id, position, source_item_id,
          name_snapshot, sku_snapshot, description_snapshot, unit_snapshot,
          quantity, unit_price, discount_type, discount_value, tax_rate,
          subtotal, discount_amount, taxable_amount, tax_amount, total_amount,
          source_raw
        )
        values (
          target_organization_id, invoice_id_value,
          nullif(line ->> 'product_id', '')::uuid, line_position - 1,
          nullif(left(coalesce(line ->> 'source_item_id', ''), 180), ''),
          btrim(line ->> 'name'), nullif(left(coalesce(line ->> 'sku', ''), 100), ''),
          nullif(left(coalesce(line ->> 'description', ''), 2000), ''),
          coalesce(nullif(btrim(line ->> 'unit'), ''), 'قطعة'),
          line_quantity, line_unit_price, line_discount_type, line_discount_value,
          line_tax_rate, line_subtotal, line_discount, line_taxable, line_tax,
          line_total, coalesce(line -> 'source_raw', '{}'::jsonb)
        );
      end loop;

      for payment in select value from jsonb_array_elements(coalesce(invoice -> 'payments', '[]'::jsonb))
      loop
        if (payment ->> 'amount')::numeric <= 0 then
          raise exception 'مبلغ الدفعة غير صالح.';
        end if;
        if nullif(payment ->> 'payment_date', '') is not null then
          if payment ->> 'payment_date' !~ '^\d{4}-\d{2}-\d{2}$' then
            raise exception 'تاريخ الدفعة غير صالح.';
          end if;
          perform (payment ->> 'payment_date')::date;
        end if;
        insert into public.sales_invoice_payments (
          organization_id, invoice_id, source, source_payment_id,
          payment_date, amount, currency_code, payment_method, source_raw
        )
        values (
          target_organization_id, invoice_id_value, target_source,
          nullif(left(coalesce(payment ->> 'source_payment_id', ''), 180), ''),
          nullif(payment ->> 'payment_date', '')::date,
          (payment ->> 'amount')::numeric,
          coalesce(payment ->> 'currency_code', invoice ->> 'currency_code'),
          nullif(left(coalesce(payment ->> 'payment_method', ''), 80), ''),
          coalesce(payment -> 'source_raw', '{}'::jsonb)
        );
      end loop;

      for attachment in select value from jsonb_array_elements(coalesce(invoice -> 'attachments', '[]'::jsonb))
      loop
        if char_length(btrim(coalesce(attachment ->> 'file_name', ''))) not between 1 and 255
           or coalesce(attachment ->> 'source_url', '') !~ '^https://'
           or char_length(attachment ->> 'source_url') > 2048 then
          raise exception 'بيانات مرفق الفاتورة غير صالحة.';
        end if;
        insert into public.sales_invoice_attachments (
          organization_id, invoice_id, source, source_attachment_id,
          file_name, content_type, source_url
        )
        values (
          target_organization_id, invoice_id_value, target_source,
          nullif(left(coalesce(attachment ->> 'source_attachment_id', ''), 180), ''),
          btrim(attachment ->> 'file_name'),
          nullif(left(coalesce(attachment ->> 'content_type', ''), 120), ''),
          attachment ->> 'source_url'
        );
      end loop;

      insert into public.sales_invoice_events (
        organization_id, invoice_id, import_batch_id, actor_user_id,
        event_type, details
      )
      values (
        target_organization_id, invoice_id_value, new_batch_id, current_user_id,
        case when was_existing then 'source_updated' else 'imported' end,
        jsonb_build_object(
          'source', target_source,
          'invoice_number', btrim(invoice ->> 'invoice_number'),
          'row_number', row_number_value,
          'source_status', coalesce(invoice ->> 'source_status', '')
        )
      );

      if was_existing then
        updated_value := updated_value + 1;
      else
        imported_value := imported_value + 1;
      end if;
    exception when others then
      get stacked diagnostics failure_message = message_text;
      failed_value := failed_value + 1;
      insert into public.sales_import_errors (
        organization_id, batch_id, row_number, source_invoice_id,
        message, source_raw
      )
      values (
        target_organization_id, new_batch_id, row_number_value,
        nullif(left(coalesce(invoice ->> 'source_invoice_id', ''), 180), ''),
        left(failure_message, 1000),
        case when jsonb_typeof(coalesce(invoice -> 'source_raw', '{}'::jsonb)) = 'object'
          then invoice -> 'source_raw' else '{}'::jsonb end
      );
    end;
  end loop;

  update public.sales_import_batches batch
  set imported_rows = imported_value,
      updated_rows = updated_value,
      failed_rows = failed_value,
      status = case
        when failed_value = row_number_value then 'failed'
        when failed_value > 0 then 'completed_with_errors'
        else 'completed'
      end,
      completed_at = now()
  where batch.id = new_batch_id
    and batch.organization_id = target_organization_id;

  return query select new_batch_id, imported_value, updated_value, failed_value;
end;
$$;

alter table public.sales_import_batches enable row level security;
alter table public.sales_invoices enable row level security;
alter table public.sales_invoice_items enable row level security;
alter table public.sales_invoice_payments enable row level security;
alter table public.sales_invoice_attachments enable row level security;
alter table public.sales_invoice_events enable row level security;
alter table public.sales_import_errors enable row level security;

create policy "Company members can view sales import batches"
  on public.sales_import_batches for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view imported sales invoices"
  on public.sales_invoices for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view imported sales invoice items"
  on public.sales_invoice_items for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view imported sales invoice payments"
  on public.sales_invoice_payments for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view imported sales invoice attachments"
  on public.sales_invoice_attachments for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view sales invoice events"
  on public.sales_invoice_events for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company members can view sales import errors"
  on public.sales_import_errors for select to authenticated
  using (public.is_org_member(organization_id));

revoke all on function public.import_sales_invoice_batch(uuid, text, text, jsonb) from public;
grant execute on function public.import_sales_invoice_batch(uuid, text, text, jsonb)
  to authenticated;
revoke all on function public.get_sales_invoice_stats(uuid, date, date) from public;
grant execute on function public.get_sales_invoice_stats(uuid, date, date)
  to authenticated;
