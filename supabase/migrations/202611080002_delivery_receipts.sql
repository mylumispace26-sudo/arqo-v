-- محاضر الاستلام: سجل ثابت لكل محضر صادر، والبنود محفوظة كمصفوفة JSON داخل المحضر نفسه.
create table if not exists public.delivery_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_number text check (invoice_number is null or char_length(invoice_number) <= 60),
  issue_date date not null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 180),
  receiver_name text check (receiver_name is null or char_length(receiver_name) <= 180),
  receiver_id text check (receiver_id is null or char_length(receiver_id) <= 40),
  delivery_place text check (delivery_place is null or char_length(delivery_place) <= 300),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 500),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.delivery_receipts enable row level security;

drop policy if exists "Company members can view delivery receipts" on public.delivery_receipts;
create policy "Company members can view delivery receipts" on public.delivery_receipts for select to authenticated
  using (public.has_permission(organization_id, 'documents.view'));

drop policy if exists "Company members can create delivery receipts" on public.delivery_receipts;
create policy "Company members can create delivery receipts" on public.delivery_receipts for insert to authenticated
  with check (public.has_permission(organization_id, 'documents.create') and created_by = auth.uid());

revoke all on public.delivery_receipts from anon;
grant select, insert on public.delivery_receipts to authenticated;
