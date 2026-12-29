-- عقود صيانة البضائع المباعة: سجل ثابت لكل عقد صادر.
-- نسخة متوافقة مع قاعدة لا تحتوي على دالة has_permission: تتحقق من العضوية مباشرة من org_memberships.

create table if not exists public.maintenance_contracts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  contract_number text not null default '' check (char_length(contract_number) <= 60),
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 180),
  customer_address text not null default '' check (char_length(customer_address) <= 300),
  customer_phone text not null default '' check (char_length(customer_phone) <= 40),
  customer_email text not null default '' check (char_length(customer_email) <= 120),
  invoice_number text not null default '' check (char_length(invoice_number) <= 60),
  start_date date,
  end_date date,
  sales_representative text not null default '' check (char_length(sales_representative) <= 120),
  annual_visits smallint check (annual_visits is null or annual_visits between 1 and 52),
  contract_value numeric(14, 2) check (contract_value is null or contract_value >= 0),
  payment_method text not null default '' check (char_length(payment_method) <= 120),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  company_address text not null default '' check (char_length(company_address) <= 300),
  company_email text not null default '' check (char_length(company_email) <= 120),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.maintenance_contracts enable row level security;

drop policy if exists "Company members can view maintenance contracts" on public.maintenance_contracts;
create policy "Company members can view maintenance contracts" on public.maintenance_contracts for select to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = maintenance_contracts.organization_id and m.user_id = (select auth.uid())));

drop policy if exists "Company members can create maintenance contracts" on public.maintenance_contracts;
create policy "Company members can create maintenance contracts" on public.maintenance_contracts for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (select 1 from public.org_memberships m
    where m.organization_id = maintenance_contracts.organization_id and m.user_id = (select auth.uid())));

drop policy if exists "Company members can update maintenance contracts" on public.maintenance_contracts;
create policy "Company members can update maintenance contracts" on public.maintenance_contracts for update to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = maintenance_contracts.organization_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.org_memberships m
    where m.organization_id = maintenance_contracts.organization_id and m.user_id = (select auth.uid())));

drop policy if exists "Company members can delete maintenance contracts" on public.maintenance_contracts;
create policy "Company members can delete maintenance contracts" on public.maintenance_contracts for delete to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = maintenance_contracts.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'manager')));

revoke all on public.maintenance_contracts from anon;
grant select, insert, update, delete on public.maintenance_contracts to authenticated;

-- أرشيف النماذج يقبل عقود الصيانة أيضًا
alter table public.template_document_files
  drop constraint if exists template_document_files_document_type_check;
alter table public.template_document_files
  add constraint template_document_files_document_type_check
  check (document_type in ('receipt_voucher', 'delivery_receipt', 'warranty_letter', 'maintenance_contract'));
