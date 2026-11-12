-- سندات القبض: سجل ثابت لكل سند صادر. الرقم فريد داخل الشركة، ولا يُعدَّل السند بعد حفظه.
create table if not exists public.receipt_vouchers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  voucher_number bigint not null check (voucher_number > 0),
  issue_date date not null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 180),
  amount numeric(18, 2) not null check (amount > 0),
  amount_words text not null check (char_length(amount_words) between 1 and 400),
  reason text check (reason is null or char_length(reason) <= 500),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (organization_id, voucher_number)
);

alter table public.receipt_vouchers enable row level security;

drop policy if exists "Company members can view receipt vouchers" on public.receipt_vouchers;
create policy "Company members can view receipt vouchers" on public.receipt_vouchers for select to authenticated
  using (public.has_permission(organization_id, 'documents.view'));

drop policy if exists "Company members can create receipt vouchers" on public.receipt_vouchers;
create policy "Company members can create receipt vouchers" on public.receipt_vouchers for insert to authenticated
  with check (public.has_permission(organization_id, 'documents.create') and created_by = auth.uid());

revoke all on public.receipt_vouchers from anon;
grant select, insert on public.receipt_vouchers to authenticated;
