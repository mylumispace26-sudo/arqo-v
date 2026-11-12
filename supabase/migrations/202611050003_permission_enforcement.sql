-- إنفاذ الصلاحيات الدقيقة في كل الوظائف والسياسات، وإزالة فحوصات الأدوار القديمة (C1).
-- يستبدل manage_operations العام بصلاحيات مستقلة لكل جدول وعملية (C2).
-- يعتمد على 202611050002_team_access.sql (has_permission والكتالوج). لا يُطبَّق تلقائيًا.
-- تم توليد جزء الوظائف بنسخ آخر تعريف لكل وظيفة وتغيير كتلة الفحص فقط (انظر gen-permissions.cjs).

begin;

-- =====================================================
-- 1. الوظائف
-- =====================================================

-- save_quote_draft (من 202611030003_quotes_and_catalog.sql)
create or replace function public.save_quote_draft(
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

  if not public.has_permission(target_organization_id, case when target_quote_id is null then 'quotes.create' else 'quotes.edit' end) then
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

-- change_quote_status (من 202611040002_quote_three_statuses.sql)
create or replace function public.change_quote_status(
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
  quote_row public.quotes%rowtype;
  previous_status text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if next_status not in ('draft', 'sent', 'approved') then
    raise exception 'Unknown quote status' using errcode = '22023';
  end if;

  if not public.has_permission(target_organization_id, 'quotes.edit') then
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

  if quote_row.archived_at is not null then
    raise exception 'Archived quotes cannot change status' using errcode = '42501';
  end if;

  previous_status := quote_row.status;
  if next_status = previous_status then
    return;
  end if;

  if (previous_status = 'approved' or next_status = 'approved')
     and not public.has_permission(target_organization_id, 'quotes.approve') then
    raise exception 'Insufficient permission for this status change' using errcode = '42501';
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

-- delete_quote_draft (من 202611030003_quotes_and_catalog.sql)
create or replace function public.delete_quote_draft(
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
  quote_number_value text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'quotes.delete') then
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

-- delete_quote (من 202611030010_quote_workflow.sql)
create or replace function public.delete_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  delete_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(delete_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الحذف مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  if not public.has_permission(target_organization_id, 'quotes.delete') then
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

  if quote_row.status <> 'draft' then
    raise exception 'Only draft quotes can be deleted. Archive the quote instead.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.deleted', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(delete_reason)
    )
  );

  -- المسودة لم تُرسل بعد؛ بنودها وسجلها يُحذفان معها بقيود الحذف المتتالي.
  delete from public.quotes
  where id = target_quote_id
    and organization_id = target_organization_id;
end;
$$;

-- archive_quote (من 202611030010_quote_workflow.sql)
create or replace function public.archive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  archive_reason_value text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(archive_reason_value, ''))) not between 3 and 500 then
    raise exception 'سبب الأرشفة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  if not public.has_permission(target_organization_id, 'quotes.delete') then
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

  if quote_row.archived_at is not null then
    raise exception 'Quote is already archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = now(),
      archived_by = current_user_id,
      archive_reason = btrim(archive_reason_value),
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'archived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(archive_reason_value))
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.archived', 'quote',
    target_quote_id::text,
    jsonb_build_object(
      'quote_number', quote_row.quote_number,
      'status', quote_row.status,
      'reason', btrim(archive_reason_value)
    )
  );
end;
$$;

-- unarchive_quote (من 202611030010_quote_workflow.sql)
create or replace function public.unarchive_quote(
  target_quote_id uuid,
  target_organization_id uuid,
  restore_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  quote_row public.quotes%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(restore_reason, ''))) not between 3 and 500 then
    raise exception 'سبب الاستعادة مطلوب (من 3 إلى 500 حرف).' using errcode = '22023';
  end if;

  if not public.has_permission(target_organization_id, 'quotes.edit') then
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

  if quote_row.archived_at is null then
    raise exception 'Quote is not archived' using errcode = '22023';
  end if;

  update public.quotes
  set archived_at = null,
      archived_by = null,
      archive_reason = null,
      updated_at = now()
  where id = target_quote_id;

  insert into public.quote_events (
    quote_id, organization_id, actor_user_id, event_type, details
  )
  values (
    target_quote_id, target_organization_id, current_user_id, 'unarchived',
    jsonb_build_object('status', quote_row.status, 'reason', btrim(restore_reason), 'archived_reason', quote_row.archive_reason)
  );

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, details
  )
  values (
    target_organization_id, current_user_id, 'quote.unarchived', 'quote',
    target_quote_id::text,
    jsonb_build_object('quote_number', quote_row.quote_number, 'status', quote_row.status, 'reason', btrim(restore_reason))
  );
end;
$$;

-- import_sales_invoice_batch (من 202611030004_sales_invoice_archive.sql)
create or replace function public.import_sales_invoice_batch(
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

  if not public.has_permission(target_organization_id, 'sales.create') then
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

-- import_purchase_invoice_batch (من 202611030006_purchase_invoice_archive.sql)
create or replace function public.import_purchase_invoice_batch(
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
  new_batch_id uuid;
  invoice jsonb;
  line jsonb;
  payment jsonb;
  attachment jsonb;
  supplier_id_value uuid;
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
  failure_message text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'purchases.create') then
    raise exception 'Insufficient permission' using errcode = '42501';
  end if;

  if target_source not in ('daftra', 'other')
     or char_length(btrim(target_file_name)) not between 1 and 255
     or jsonb_typeof(invoice_data) <> 'array'
     or jsonb_array_length(invoice_data) < 1
     or jsonb_array_length(invoice_data) > 500 then
    raise exception 'Invalid import batch' using errcode = '22023';
  end if;

  insert into public.purchase_import_batches (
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
         or char_length(btrim(coalesce(invoice ->> 'supplier_name', ''))) not between 2 and 180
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

      if jsonb_typeof(coalesce(invoice -> 'source_raw', '{}'::jsonb)) <> 'object' then
        raise exception 'البيانات المصدرية الخام غير صالحة.';
      end if;

      -- المورد يُنشأ مرة واحدة لكل اسم داخل ملف الشركة فقط.
      insert into public.suppliers (organization_id, name, email, phone, tax_number, address)
      values (
        target_organization_id,
        left(btrim(invoice ->> 'supplier_name'), 180),
        nullif(left(coalesce(invoice ->> 'supplier_email', ''), 320), ''),
        nullif(left(coalesce(invoice ->> 'supplier_phone', ''), 40), ''),
        nullif(left(coalesce(invoice ->> 'supplier_tax_number', ''), 80), ''),
        nullif(left(coalesce(invoice ->> 'supplier_address', ''), 1000), '')
      )
      on conflict (organization_id, lower(btrim(name)))
      do update set updated_at = now()
      returning id into supplier_id_value;

      select exists (
        select 1
        from public.purchase_invoices existing
        where existing.organization_id = target_organization_id
          and existing.source = target_source
          and existing.source_invoice_id = btrim(invoice ->> 'source_invoice_id')
      ) into was_existing;

      insert into public.purchase_invoices (
        organization_id, source, source_invoice_id, invoice_number,
        source_status, issue_date, due_date, currency_code,
        supplier_id, supplier_snapshot, source_subtotal, source_discount_total,
        source_taxable_total, source_tax_total, source_grand_total,
        source_paid_total, notes, source_document_url, source_raw,
        last_import_batch_id, source_updated_at
      )
      values (
        target_organization_id, target_source, btrim(invoice ->> 'source_invoice_id'),
        btrim(invoice ->> 'invoice_number'), left(coalesce(invoice ->> 'source_status', ''), 100),
        (invoice ->> 'issue_date')::date, nullif(invoice ->> 'due_date', '')::date,
        invoice ->> 'currency_code',
        supplier_id_value,
        jsonb_build_object(
          'name', left(btrim(invoice ->> 'supplier_name'), 180),
          'email', nullif(left(coalesce(invoice ->> 'supplier_email', ''), 320), ''),
          'phone', nullif(left(coalesce(invoice ->> 'supplier_phone', ''), 40), ''),
          'address', nullif(left(coalesce(invoice ->> 'supplier_address', ''), 1000), ''),
          'tax_number', nullif(left(coalesce(invoice ->> 'supplier_tax_number', ''), 80), '')
        ),
        coalesce(nullif(invoice ->> 'source_subtotal', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_discount_total', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_taxable_total', '')::numeric, 0),
        coalesce(nullif(invoice ->> 'source_tax_total', '')::numeric, 0),
        (invoice ->> 'source_grand_total')::numeric,
        coalesce(nullif(invoice ->> 'source_paid_total', '')::numeric, 0),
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
        supplier_id = excluded.supplier_id,
        supplier_snapshot = excluded.supplier_snapshot,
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

      delete from public.purchase_invoice_items
      where invoice_id = invoice_id_value and organization_id = target_organization_id;
      delete from public.purchase_invoice_payments
      where invoice_id = invoice_id_value and organization_id = target_organization_id;
      delete from public.purchase_invoice_attachments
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

        insert into public.purchase_invoice_items (
          organization_id, invoice_id, position, source_item_id,
          name_snapshot, sku_snapshot, description_snapshot, unit_snapshot,
          quantity, unit_price, discount_type, discount_value, tax_rate,
          subtotal, discount_amount, taxable_amount, tax_amount, total_amount,
          source_raw
        )
        values (
          target_organization_id, invoice_id_value, line_position - 1,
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
        insert into public.purchase_invoice_payments (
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
        insert into public.purchase_invoice_attachments (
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

      insert into public.purchase_invoice_events (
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
      insert into public.purchase_import_errors (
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

  update public.purchase_import_batches batch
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

-- update_organization_profile (من 202611030005_profiles_and_company_settings.sql)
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

-- update_organization_bank_details (من 202611040001_organization_bank_details.sql)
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
    and membership.status = 'active'
    and public.has_permission(membership.organization_id, 'company.manage');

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

-- can_write_quote_images (من 202611030012_quote_images_and_profile_bank.sql)
create or replace function public.can_write_quote_images(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.org_memberships membership
    where membership.organization_id = target_organization_id
      and membership.user_id = (select auth.uid())
      and membership.status = 'active'
      and public.has_permission(target_organization_id, 'quotes.edit')
  );
$$;

-- create_organization (من 202611030002_identity_and_organizations.sql)
create or replace function public.create_organization(
  organization_name text,
  organization_slug text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_organization_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required'
      using errcode = '28000';
  end if;

  if char_length(btrim(organization_name)) not between 2 and 120 then
    raise exception 'Organization name must contain 2 to 120 characters'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.org_memberships membership
    where membership.user_id = current_user_id
      and membership.status <> 'removed'
  ) then
    raise exception 'User already has a company profile'
      using errcode = 'P0001';
  end if;

  if organization_slug !~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$' then
    raise exception 'Invalid organization slug'
      using errcode = '22023';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (
    btrim(organization_name),
    organization_slug,
    current_user_id
  )
  returning id into new_organization_id;

  -- العضوية المنتهية تُعاد استخدامها (user_id فريد)، فلا يُنشأ صف ثانٍ.
  insert into public.org_memberships (
    organization_id,
    user_id,
    role,
    status,
    permissions,
    created_by
  )
  values (
    new_organization_id,
    current_user_id,
    'owner',
    'active',
    public.team_permission_catalog(),
    current_user_id
  )
  on conflict (user_id) do update
  set organization_id = excluded.organization_id,
      role = 'owner',
      previous_role = null,
      status = 'active',
      permissions = excluded.permissions,
      full_name = '',
      job_title = '',
      created_by = excluded.created_by,
      created_at = now(),
      updated_at = now();

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id
  )
  values (
    new_organization_id,
    current_user_id,
    'organization_created',
    'organization',
    new_organization_id::text
  );

  return new_organization_id;
end;
$$;

-- create_organization_profile (من 202611030005_profiles_and_company_settings.sql)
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

-- =====================================================
-- سياسات القراءة حسب الوحدة (بدل is_org_member)
-- =====================================================

drop policy if exists "Company members can view customers" on public.customers;
create policy "Company members can view customers" on public.customers for select to authenticated
  using (public.has_permission(organization_id, 'customers.view'));

drop policy if exists "Company members can view customer notes" on public.customer_notes;
create policy "Company members can view customer notes" on public.customer_notes for select to authenticated
  using (public.has_permission(organization_id, 'customers.view'));

drop policy if exists "Company members can view products" on public.products;
create policy "Company members can view products" on public.products for select to authenticated
  using (public.has_permission(organization_id, 'products.view'));

drop policy if exists "Company members can view product categories" on public.product_categories;
create policy "Company members can view product categories" on public.product_categories for select to authenticated
  using (public.has_permission(organization_id, 'products.view'));

drop policy if exists "Company members can view quote settings" on public.quote_settings;
create policy "Company members can view quote settings" on public.quote_settings for select to authenticated
  using (public.has_permission(organization_id, 'quotes.view'));

drop policy if exists "Company members can view quotes" on public.quotes;
create policy "Company members can view quotes" on public.quotes for select to authenticated
  using (public.has_permission(organization_id, 'quotes.view'));

drop policy if exists "Company members can view quote items" on public.quote_items;
create policy "Company members can view quote items" on public.quote_items for select to authenticated
  using (public.has_permission(organization_id, 'quotes.view'));

drop policy if exists "Company members can view quote events" on public.quote_events;
create policy "Company members can view quote events" on public.quote_events for select to authenticated
  using (public.has_permission(organization_id, 'quotes.view'));

drop policy if exists "Company members can view sales import batches" on public.sales_import_batches;
create policy "Company members can view sales import batches" on public.sales_import_batches for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view imported sales invoices" on public.sales_invoices;
create policy "Company members can view imported sales invoices" on public.sales_invoices for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view imported sales invoice items" on public.sales_invoice_items;
create policy "Company members can view imported sales invoice items" on public.sales_invoice_items for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view imported sales invoice payments" on public.sales_invoice_payments;
create policy "Company members can view imported sales invoice payments" on public.sales_invoice_payments for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view imported sales invoice attachments" on public.sales_invoice_attachments;
create policy "Company members can view imported sales invoice attachments" on public.sales_invoice_attachments for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view sales invoice events" on public.sales_invoice_events;
create policy "Company members can view sales invoice events" on public.sales_invoice_events for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view sales import errors" on public.sales_import_errors;
create policy "Company members can view sales import errors" on public.sales_import_errors for select to authenticated
  using (public.has_permission(organization_id, 'sales.view'));

drop policy if exists "Company members can view suppliers" on public.suppliers;
create policy "Company members can view suppliers" on public.suppliers for select to authenticated
  using (public.has_permission(organization_id, 'suppliers.view'));

drop policy if exists "Company members can view purchase import batches" on public.purchase_import_batches;
create policy "Company members can view purchase import batches" on public.purchase_import_batches for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase invoices" on public.purchase_invoices;
create policy "Company members can view purchase invoices" on public.purchase_invoices for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase invoice items" on public.purchase_invoice_items;
create policy "Company members can view purchase invoice items" on public.purchase_invoice_items for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase invoice payments" on public.purchase_invoice_payments;
create policy "Company members can view purchase invoice payments" on public.purchase_invoice_payments for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase invoice attachments" on public.purchase_invoice_attachments;
create policy "Company members can view purchase invoice attachments" on public.purchase_invoice_attachments for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase invoice events" on public.purchase_invoice_events;
create policy "Company members can view purchase invoice events" on public.purchase_invoice_events for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view purchase import errors" on public.purchase_import_errors;
create policy "Company members can view purchase import errors" on public.purchase_import_errors for select to authenticated
  using (public.has_permission(organization_id, 'purchases.view'));

drop policy if exists "Company members can view invoice documents" on public.invoice_documents;
create policy "Company members can view invoice documents" on public.invoice_documents for select to authenticated
  using (public.has_permission(organization_id, 'documents.view'));

drop policy if exists "Company members can view archived invoice PDFs" on public.invoice_archive_pdf_attachments;
create policy "Company members can view archived invoice PDFs" on public.invoice_archive_pdf_attachments for select to authenticated
  using (public.has_permission(organization_id, 'documents.view'));

drop policy if exists "Members can view expense categories" on public.expense_categories;
create policy "Members can view expense categories" on public.expense_categories for select to authenticated
  using (public.has_permission(organization_id, 'expenses.view'));

drop policy if exists "Members can view expenses" on public.expenses;
create policy "Members can view expenses" on public.expenses for select to authenticated
  using (public.has_permission(organization_id, 'expenses.view'));

drop policy if exists "Members can view expense payments" on public.expense_payments;
create policy "Members can view expense payments" on public.expense_payments for select to authenticated
  using (public.has_permission(organization_id, 'expenses.view'));

drop policy if exists "Members can view expense attachments" on public.expense_attachments;
create policy "Members can view expense attachments" on public.expense_attachments for select to authenticated
  using (public.has_permission(organization_id, 'expenses.view'));

drop policy if exists "Members can view expense events" on public.expense_events;
create policy "Members can view expense events" on public.expense_events for select to authenticated
  using (public.has_permission(organization_id, 'expenses.view'));

-- =====================================================
-- سياسات الكتابة حسب الجدول والعملية (بدل manage_operations)
-- =====================================================

drop policy if exists "Company operators can manage product categories" on public.product_categories;
create policy "Company staff can create product categories" on public.product_categories for insert to authenticated
  with check (public.has_permission(organization_id, 'products.create'));
create policy "Company staff can edit product categories" on public.product_categories for update to authenticated
  using (public.has_permission(organization_id, 'products.edit'))
  with check (public.has_permission(organization_id, 'products.edit'));
create policy "Company staff can delete product categories" on public.product_categories for delete to authenticated
  using (public.has_permission(organization_id, 'products.delete'));

drop policy if exists "Company operators can manage customer notes" on public.customer_notes;
create policy "Company staff can create customer notes" on public.customer_notes for insert to authenticated
  with check (public.has_permission(organization_id, 'customers.create'));
create policy "Company staff can edit customer notes" on public.customer_notes for update to authenticated
  using (public.has_permission(organization_id, 'customers.edit'))
  with check (public.has_permission(organization_id, 'customers.edit'));
create policy "Company staff can delete customer notes" on public.customer_notes for delete to authenticated
  using (public.has_permission(organization_id, 'customers.delete'));

drop policy if exists "Company operators can add invoice documents" on public.invoice_documents;
create policy "Company staff can add invoice documents" on public.invoice_documents for insert to authenticated
  with check (public.has_permission(organization_id, 'documents.create') and created_by = (select auth.uid()));

drop policy if exists "Company operators can review invoice documents" on public.invoice_documents;
create policy "Company staff can review invoice documents" on public.invoice_documents for update to authenticated
  using (public.has_permission(organization_id, 'documents.edit'))
  with check (public.has_permission(organization_id, 'documents.edit'));

drop policy if exists "Company operators can add archived invoice PDFs" on public.invoice_archive_pdf_attachments;
create policy "Company staff can add archived invoice PDFs" on public.invoice_archive_pdf_attachments for insert to authenticated
  with check (
    public.has_permission(organization_id, 'documents.create')
    and uploaded_by = (select auth.uid())
  );

drop policy if exists "Company owners can manage quote settings" on public.quote_settings;
create policy "Company owners can manage quote settings" on public.quote_settings for update to authenticated
  using (public.has_permission(organization_id, 'company.manage'))
  with check (public.has_permission(organization_id, 'company.manage'));

drop policy if exists "Managers can manage expense categories" on public.expense_categories;
create policy "Expense managers can create categories" on public.expense_categories for insert to authenticated
  with check (public.has_permission(organization_id, 'expenses.edit'));
create policy "Expense managers can edit categories" on public.expense_categories for update to authenticated
  using (public.has_permission(organization_id, 'expenses.edit'))
  with check (public.has_permission(organization_id, 'expenses.edit'));
create policy "Expense managers can delete categories" on public.expense_categories for delete to authenticated
  using (public.has_permission(organization_id, 'expenses.edit'));

drop policy if exists "Members can add expenses" on public.expenses;
create policy "Members can add expenses" on public.expenses for insert to authenticated
  with check (
    public.has_permission(organization_id, 'expenses.create')
    and created_by = (select auth.uid())
    and review_status = 'pending'
    and archived_at is null
  );

drop policy if exists "Managers can edit expenses" on public.expenses;
create policy "Managers can edit expenses" on public.expenses for update to authenticated
  using (public.has_permission(organization_id, 'expenses.edit'))
  with check (public.has_permission(organization_id, 'expenses.edit'));

drop policy if exists "Managers can record expense payments" on public.expense_payments;
create policy "Managers can record expense payments" on public.expense_payments for insert to authenticated
  with check (
    public.has_permission(organization_id, 'expenses.edit')
    and created_by = (select auth.uid())
  );

drop policy if exists "Members can add expense attachments" on public.expense_attachments;
create policy "Members can add expense attachments" on public.expense_attachments for insert to authenticated
  with check (
    public.has_permission(organization_id, 'expenses.create')
    and created_by = (select auth.uid())
  );

drop policy if exists "Members can add expense events" on public.expense_events;
create policy "Members can add expense events" on public.expense_events for insert to authenticated
  with check (
    (public.has_permission(organization_id, 'expenses.create') or public.has_permission(organization_id, 'expenses.edit'))
    and (actor_user_id = (select auth.uid()) or actor_user_id is null)
  );

-- =====================================================
-- التخزين: الصور والملفات حسب الوحدة
-- =====================================================

drop policy if exists "Company members can read product images" on storage.objects;
create policy "Company members can read product images" on storage.objects for select to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_permission(public.product_image_organization_id(name), 'products.view')
  );

drop policy if exists "Company operators can upload product images" on storage.objects;
create policy "Company staff can upload product images" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and public.has_permission(public.product_image_organization_id(name), 'products.create')
  );

drop policy if exists "Company operators can replace product images" on storage.objects;
create policy "Company staff can replace product images" on storage.objects for update to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_permission(public.product_image_organization_id(name), 'products.edit')
  )
  with check (
    bucket_id = 'product-images'
    and public.has_permission(public.product_image_organization_id(name), 'products.edit')
  );

drop policy if exists "Company operators can delete product images" on storage.objects;
create policy "Company staff can delete product images" on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_permission(public.product_image_organization_id(name), 'products.delete')
  );

drop policy if exists "Company members can read invoice files" on storage.objects;
create policy "Company members can read invoice files" on storage.objects for select to authenticated
  using (
    bucket_id = 'invoice-documents'
    and public.has_permission(public.invoice_document_organization_id(name), 'documents.view')
  );

drop policy if exists "Company operators can upload invoice files" on storage.objects;
create policy "Company staff can upload invoice files" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'invoice-documents'
    and public.has_permission(public.invoice_document_organization_id(name), 'documents.create')
  );

drop policy if exists "Company members can read quote item images" on storage.objects;
create policy "Company members can read quote item images" on storage.objects for select to authenticated
  using (
    bucket_id = 'quote-item-images'
    and public.has_permission(public.quote_item_image_organization_id(name), 'quotes.view')
  );

drop policy if exists "Members can read expense attachment files" on storage.objects;
create policy "Members can read expense attachment files" on storage.objects for select to authenticated
  using (
    bucket_id = 'expense-attachments'
    and public.has_permission(public.expense_attachment_organization_id(name), 'expenses.view')
  );

drop policy if exists "Members can upload expense attachment files" on storage.objects;
create policy "Members can upload expense attachment files" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'expense-attachments'
    and public.has_permission(public.expense_attachment_organization_id(name), 'expenses.create')
  );

drop policy if exists "Company owners can upload their company logo" on storage.objects;
create policy "Company owners can upload their company logo" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.status = 'active'
        and public.has_permission(membership.organization_id, 'company.manage')
    )
    and (storage.filename(name)) like 'logo-%'
  );

drop policy if exists "Company owners can replace their company logo" on storage.objects;
create policy "Company owners can replace their company logo" on storage.objects for update to authenticated
  using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.status = 'active'
        and public.has_permission(membership.organization_id, 'company.manage')
    )
    and (storage.filename(name)) like 'logo-%'
  )
  with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.status = 'active'
        and public.has_permission(membership.organization_id, 'company.manage')
    )
    and (storage.filename(name)) like 'logo-%'
  );

drop policy if exists "Company owners can remove their company logo" on storage.objects;
create policy "Company owners can remove their company logo" on storage.objects for delete to authenticated
  using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (
      select membership.organization_id::text
      from public.org_memberships membership
      where membership.user_id = (select auth.uid())
        and membership.status = 'active'
        and public.has_permission(membership.organization_id, 'company.manage')
    )
    and (storage.filename(name)) like 'logo-%'
  );

-- =====================================================
-- إزالة الدوال القديمة بعد أن لم يبق أي اعتماد عليها
-- =====================================================

drop function if exists public.expense_actor_role(uuid);
drop function if exists public.set_org_member_role(uuid, uuid, text);
drop function if exists public.add_org_member_by_email(uuid, text, text);
drop function if exists public.has_org_permission(uuid, text);

commit;
