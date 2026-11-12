create table public.invoice_archive_pdf_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sales_invoice_id uuid,
  purchase_invoice_id uuid,
  file_path text not null check (char_length(file_path) between 1 and 500),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  constraint invoice_archive_pdf_attachments_one_invoice check (
    (sales_invoice_id is not null and purchase_invoice_id is null)
    or (sales_invoice_id is null and purchase_invoice_id is not null)
  ),
  foreign key (sales_invoice_id, organization_id)
    references public.sales_invoices (id, organization_id) on delete cascade,
  foreign key (purchase_invoice_id, organization_id)
    references public.purchase_invoices (id, organization_id) on delete cascade
);

create unique index invoice_archive_pdf_attachments_sales_hash_idx
  on public.invoice_archive_pdf_attachments (sales_invoice_id, file_sha256)
  where sales_invoice_id is not null;

create unique index invoice_archive_pdf_attachments_purchase_hash_idx
  on public.invoice_archive_pdf_attachments (purchase_invoice_id, file_sha256)
  where purchase_invoice_id is not null;

create index invoice_archive_pdf_attachments_org_created_idx
  on public.invoice_archive_pdf_attachments (organization_id, created_at desc);

alter table public.invoice_archive_pdf_attachments enable row level security;

create policy "Company members can view archived invoice PDFs"
  on public.invoice_archive_pdf_attachments for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Company operators can add archived invoice PDFs"
  on public.invoice_archive_pdf_attachments for insert to authenticated
  with check (
    public.has_org_permission(organization_id, 'manage_operations')
    and uploaded_by = (select auth.uid())
  );
