-- تغطية الوظائف المتبقية بعد 202611050003 (انظر تقرير الجرد):
-- 1. وظيفتا قراءة SECURITY DEFINER تتحققان الآن من صلاحية العرض للوحدة بدل العضوية فقط.
-- 2. الوظائف الداخلية (triggers) لا تُستدعى مباشرة من العميل.
-- لا يُطبَّق تلقائيًا. تُولَّد من النصوص الأصلية بأداة gen-coverage.cjs.

begin;

create or replace function public.get_sales_invoice_stats(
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
  if not public.has_permission(target_organization_id, 'sales.view') then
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
  if not public.has_permission(target_organization_id, 'customers.view') then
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

-- الوظائف الداخلية تُنفَّذ بواسطة triggers أو من وظائف SECURITY DEFINER، ولا تحتاج أي دور مباشر للتنفيذ.
revoke all on function public.handle_new_user() from anon, authenticated;
revoke all on function public.assign_expense_number() from anon, authenticated;
revoke all on function public.ensure_quote_settings() from anon, authenticated;
revoke all on function public.link_imported_sales_invoice_customer() from anon, authenticated;
revoke all on function public.snapshot_quote_company_details() from anon, authenticated;
revoke all on function public.snapshot_quote_customer_details() from anon, authenticated;
revoke all on function public.snapshot_quote_item_image() from anon, authenticated;
revoke all on function public.seed_expense_categories(uuid) from anon, authenticated;
revoke all on function public.seed_expense_categories_for_new_company() from anon, authenticated;

commit;
