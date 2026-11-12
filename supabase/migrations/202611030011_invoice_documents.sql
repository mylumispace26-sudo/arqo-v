-- Consolidated legacy source: 202611020009_invoice_documents.sql
-- أرشيف ملفات الفواتير (PDF): فاتورة مبيعات أو مشتريات مرفوعة كملف، مع بياناتها بعد المراجعة.
-- لا يغيّر جداول المبيعات والمشتريات الحالية؛ الفاتورة المعتمدة هنا تُعرض بجانبها في الأرشيف الموحد.
-- الملف الأصلي يُحفظ دائمًا في bucket خاص. لا حذف لملفات الفواتير من الواجهة.
-- يعتمد على: 202610310001_initial_workspace.sql (is_org_member, has_org_permission).

create table public.invoice_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('sales', 'purchase')),
  review_status text not null default 'pending_review'
    check (review_status in ('pending_review', 'approved')),
  file_path text not null check (char_length(file_path) between 1 and 500),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  file_size_bytes integer not null check (file_size_bytes > 0),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  invoice_number text check (invoice_number is null or char_length(btrim(invoice_number)) between 1 and 100),
  issue_date date,
  due_date date,
  counterparty_name text check (counterparty_name is null or char_length(btrim(counterparty_name)) <= 180),
  counterparty_tax_number text check (counterparty_tax_number is null or char_length(counterparty_tax_number) <= 80),
  counterparty_commercial_registration text check (counterparty_commercial_registration is null or char_length(counterparty_commercial_registration) <= 80),
  currency_code text not null default 'SAR' check (currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(18, 2) check (subtotal is null or subtotal >= 0),
  tax_total numeric(18, 2) check (tax_total is null or tax_total >= 0),
  grand_total numeric(18, 2) check (grand_total is null or grand_total >= 0),
  paid_total numeric(18, 2) not null default 0 check (paid_total >= 0),
  outstanding_total numeric(18, 2)
    generated always as (greatest(coalesce(grand_total, 0) - paid_total, 0)) stored,
  payment_status text check (payment_status is null or payment_status in ('paid', 'partially_paid', 'unpaid')),
  notes text check (notes is null or char_length(notes) <= 5000),
  extraction_source text not null default 'manual' check (extraction_source in ('manual', 'ai')),
  extracted_data jsonb not null default '{}'::jsonb check (jsonb_typeof(extracted_data) = 'object'),
  duplicate_of uuid,
  created_by uuid not null references auth.users (id),
  reviewed_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (organization_id, file_sha256),
  unique (id, organization_id),
  foreign key (duplicate_of, organization_id)
    references public.invoice_documents (id, organization_id)
    on delete set null (duplicate_of),
  constraint invoice_documents_approved_fields check (
    review_status = 'pending_review' or (invoice_number is not null and grand_total is not null and issue_date is not null)
  )
);

create index invoice_documents_org_kind_date_idx
  on public.invoice_documents (organization_id, kind, issue_date desc);
create index invoice_documents_org_number_idx
  on public.invoice_documents (organization_id, lower(invoice_number));

alter table public.invoice_documents enable row level security;

create policy "Company members can view invoice documents"
  on public.invoice_documents for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can add invoice documents"
  on public.invoice_documents for insert to authenticated
  with check (public.has_org_permission(organization_id, 'manage_operations') and created_by = (select auth.uid()));

create policy "Company operators can review invoice documents"
  on public.invoice_documents for update to authenticated
  using (public.has_org_permission(organization_id, 'manage_operations'))
  with check (public.has_org_permission(organization_id, 'manage_operations'));

-- المجلد الأول في مسار الملف هو معرف الشركة.
create function public.invoice_document_organization_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(object_name))[1])::uuid
  end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoice-documents', 'invoice-documents', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

create policy "Company members can read invoice files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'invoice-documents'
    and public.is_org_member(public.invoice_document_organization_id(name))
  );

create policy "Company operators can upload invoice files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'invoice-documents'
    and public.has_org_permission(public.invoice_document_organization_id(name), 'manage_operations')
  );

-- لا توجد سياسة حذف للملفات: الملف الأصلي يبقى دائمًا.
