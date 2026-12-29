-- ترقيم عقود الصيانة تلقائيًا لكل شركة حسب ترتيب الإصدار: MI 0001، MI 0002، ...
-- العداد يُحدَّث داخل قاعدة البيانات عند كل إدراج، فلا يتكرر الرقم حتى لو حُفظ عقدان في الوقت نفسه.

create table if not exists public.maintenance_contract_counters (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  next_number bigint not null default 1 check (next_number > 0)
);

alter table public.maintenance_contract_counters enable row level security;
revoke all on public.maintenance_contract_counters from anon, authenticated;

create or replace function public.assign_maintenance_contract_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reserved bigint;
begin
  if new.contract_number is null or btrim(new.contract_number) = '' then
    insert into public.maintenance_contract_counters as counters (organization_id, next_number)
    values (new.organization_id, 2)
    on conflict (organization_id)
      do update set next_number = counters.next_number + 1
    returning next_number - 1 into reserved;

    new.contract_number := 'MI ' || lpad(reserved::text, 4, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists maintenance_contracts_assign_number on public.maintenance_contracts;
create trigger maintenance_contracts_assign_number
  before insert on public.maintenance_contracts
  for each row execute function public.assign_maintenance_contract_number();
