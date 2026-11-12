-- تسجيل دفعات المصروفات في دالة واحدة داخل معاملة واحدة.
-- القواعد:
--   * لا دفعة على مصروف قيد الاعتماد (يجب أن يكون review_status = approved).
--   * لا دفعة على مصروف مؤرشف أو مسوّى بالكامل (payment_status = paid).
--   * الدفعة لا تتجاوز المتبقي. الإجمالي المدفوع لا يتجاوز قيمة المصروف.
--   * قفل صف المصروف (FOR UPDATE) يسلسل الطلبات المتزامنة على المصروف نفسه.
--   * request_id يمنع تكرار الدفعة عند إعادة الإرسال (نقرة مزدوجة أو إعادة محاولة).
--   * الهوية والشركة من الخادم: auth.uid() والعضوية والصلاحية expenses.edit.

alter table public.expense_payments add column if not exists request_id uuid;

create unique index if not exists expense_payments_request_key
  on public.expense_payments (organization_id, request_id)
  where request_id is not null;

create or replace function public.record_expense_payment(
  target_expense_id uuid,
  target_organization_id uuid,
  payment_amount numeric,
  payment_date date,
  payment_method text default null,
  reference_number text default null,
  notes text default null,
  request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  exp record;
  existing_payment record;
  new_payment_id uuid;
  new_paid numeric(18, 2);
  new_status text;
  remaining_before numeric(18, 2);
begin
  if actor is null then
    raise exception 'EXP_AUTH_REQUIRED' using errcode = '28000';
  end if;

  if not public.has_permission(target_organization_id, 'expenses.edit') then
    raise exception 'EXP_FORBIDDEN' using errcode = '42501';
  end if;

  if payment_amount is null or payment_amount <= 0 or scale(payment_amount) > 2 then
    raise exception 'EXP_BAD_AMOUNT' using errcode = '22023';
  end if;

  if payment_date is null then
    raise exception 'EXP_BAD_DATE' using errcode = '22023';
  end if;

  -- قفل المصروف أولًا: كل الطلبات على المصروف نفسه تمر واحدًا تلو الآخر.
  select e.* into exp
  from public.expenses e
  where e.id = target_expense_id
    and e.organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'EXP_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- التكرار: بعد القفل، إن وُجدت دفعة بالمعرّف نفسه فهذا إعادة إرسال.
  if request_id is not null then
    select p.id, p.amount into existing_payment
    from public.expense_payments p
    where p.organization_id = target_organization_id
      and p.request_id = record_expense_payment.request_id;
    if found then
      return jsonb_build_object(
        'status', 'duplicate',
        'payment_id', existing_payment.id,
        'paid_total', exp.paid_total,
        'remaining', exp.total_amount - exp.paid_total,
        'payment_status', exp.payment_status
      );
    end if;
  end if;

  if exp.archived_at is not null then
    raise exception 'EXP_ARCHIVED' using errcode = '23514';
  end if;

  if exp.review_status <> 'approved' then
    raise exception 'EXP_NOT_APPROVED' using errcode = '23514';
  end if;

  if exp.payment_status = 'paid' or exp.paid_total >= exp.total_amount then
    raise exception 'EXP_SETTLED' using errcode = '23514';
  end if;

  remaining_before := exp.total_amount - exp.paid_total;
  if payment_amount > remaining_before then
    raise exception 'EXP_OVER_REMAINING' using errcode = '23514';
  end if;

  insert into public.expense_payments (
    organization_id, expense_id, amount, payment_date, payment_method,
    reference_number, notes, created_by, request_id
  ) values (
    target_organization_id, exp.id, payment_amount, payment_date,
    nullif(btrim(record_expense_payment.payment_method), ''),
    nullif(btrim(record_expense_payment.reference_number), ''),
    nullif(btrim(record_expense_payment.notes), ''),
    actor, record_expense_payment.request_id
  )
  returning id into new_payment_id;

  new_paid := exp.paid_total + payment_amount;
  new_status := case
    when new_paid >= exp.total_amount then 'paid'
    when new_paid > 0 then 'partially_paid'
    else 'unpaid'
  end;

  update public.expenses
  set paid_total = new_paid,
      payment_status = new_status,
      updated_by = actor,
      updated_at = now()
  where id = exp.id;

  insert into public.expense_events (organization_id, expense_id, event_type, actor_user_id, details)
  values (
    target_organization_id, exp.id, 'payment_recorded', actor,
    jsonb_build_object('amount', payment_amount, 'paid_total', new_paid, 'payment_id', new_payment_id)
  );

  return jsonb_build_object(
    'status', 'recorded',
    'payment_id', new_payment_id,
    'paid_total', new_paid,
    'remaining', exp.total_amount - new_paid,
    'payment_status', new_status
  );
end;
$$;

revoke all on function public.record_expense_payment(uuid, uuid, numeric, date, text, text, text, uuid) from public, anon;
grant execute on function public.record_expense_payment(uuid, uuid, numeric, date, text, text, text, uuid) to authenticated;
