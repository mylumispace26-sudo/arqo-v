-- خطابات الضمان للأجهزة الطبية: سجل ثابت لكل خطاب صادر.
create table if not exists public.warranty_letters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 180),
  invoice_number text not null check (char_length(btrim(invoice_number)) between 1 and 60),
  invoice_date date not null,
  issue_date date not null,
  device_name text not null check (char_length(btrim(device_name)) between 2 and 200),
  serial_number text not null check (char_length(btrim(serial_number)) between 1 and 80),
  warranty_years smallint not null check (warranty_years between 1 and 10),
  maintenance_years smallint not null check (maintenance_years between 1 and 10),
  signatory_name text not null check (char_length(btrim(signatory_name)) between 2 and 120),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.warranty_letters enable row level security;

drop policy if exists "Company members can view warranty letters" on public.warranty_letters;
create policy "Company members can view warranty letters" on public.warranty_letters for select to authenticated
  using (public.has_permission(organization_id, 'documents.view'));

drop policy if exists "Company members can create warranty letters" on public.warranty_letters;
create policy "Company members can create warranty letters" on public.warranty_letters for insert to authenticated
  with check (public.has_permission(organization_id, 'documents.create') and created_by = auth.uid());

revoke all on public.warranty_letters from anon;
grant select, insert on public.warranty_letters to authenticated;
