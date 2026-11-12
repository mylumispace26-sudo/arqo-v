-- Consolidated legacy source: 202611030001_expenses.sql
-- قسم المصروفات: تصنيفات، مصروفات، دفعات (سجل لا يُعدَّل)، مرفقات (تخزين خاص)، سجل أحداث.
-- لا يعدّل أي جدول موجود ولا يحذف بيانات. لا يُطبَّق إلا بعد موافقة صاحب المشروع.
-- يعتمد على: 202610310001_initial_workspace.sql (organizations, org_memberships, audit_logs, is_org_member)
--            و202611010004_purchase_invoice_archive.sql (suppliers, purchase_invoices).
--
-- الصلاحيات (تُفرض هنا في قاعدة البيانات، لا في الواجهة فقط):
--   owner / admin / manager : إنشاء وتعديل واعتماد وأرشفة المصروفات وتسجيل الدفعات وإدارة التصنيفات.
--   member                  : عرض المصروفات وإضافة مصروف جديد فقط.
-- لا يوجد حذف للمصروفات ولا للدفعات ولا لسجل الأحداث ولا للمرفقات.

-- ---------------------------------------------------------------------------
-- دور المستخدم الحالي داخل الشركة (لاستخدامه في سياسات RLS)
-- ---------------------------------------------------------------------------
create function public.expense_actor_role(target_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select membership.role
  from public.org_memberships membership
  where membership.organization_id = target_organization_id
    and membership.user_id = (select auth.uid());
$$;

revoke all on function public.expense_actor_role(uuid) from public;
grant execute on function public.expense_actor_role(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- التصنيفات
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create unique index expense_categories_org_name_idx
  on public.expense_categories (organization_id, lower(btrim(name)));

-- عدّاد أرقام المصروفات لكل شركة (يمنع التكرار حتى مع الإدخال المتزامن).
create table public.expense_counters (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  next_number bigint not null default 1 check (next_number > 0)
);

-- ---------------------------------------------------------------------------
-- المصروفات
-- ---------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  expense_number text not null check (char_length(expense_number) between 1 and 40),
  name text not null check (char_length(btrim(name)) between 2 and 180),
  category_id uuid,
  description text check (description is null or char_length(description) <= 5000),
  expense_date date not null,
  due_date date,
  currency_code text not null default 'SAR' check (currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(18, 2) not null check (subtotal >= 0),
  tax_rate numeric(7, 4) not null default 0 check (tax_rate between 0 and 100),
  tax_amount numeric(18, 2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(18, 2) not null check (total_amount >= 0),
  paid_total numeric(18, 2) not null default 0 check (paid_total >= 0),
  remaining_total numeric(18, 2) generated always as (greatest(total_amount - paid_total, 0)) stored,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partially_paid', 'paid')),
  supplier_id uuid,
  beneficiary_name text check (beneficiary_name is null or char_length(btrim(beneficiary_name)) <= 180),
  reference_number text check (reference_number is null or char_length(reference_number) <= 100),
  notes text check (notes is null or char_length(notes) <= 5000),
  source text not null default 'manual' check (source in ('manual', 'purchase_invoice', 'pdf_analysis')),
  source_invoice_id uuid,
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved')),
  archived_at timestamptz,
  archived_by uuid references auth.users (id) on delete set null,
  archive_reason text check (archive_reason is null or char_length(btrim(archive_reason)) between 3 and 500),
  created_by uuid not null references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, expense_number),
  constraint expenses_total_matches check (total_amount = subtotal + tax_amount),
  constraint expenses_paid_within_total check (paid_total <= total_amount),
  constraint expenses_due_after_date check (due_date is null or due_date >= expense_date),
  constraint expenses_archive_consistency check ((archived_at is null) = (archive_reason is null)),
  constraint expenses_category_fk foreign key (category_id, organization_id)
    references public.expense_categories (id, organization_id),
  constraint expenses_supplier_fk foreign key (supplier_id, organization_id)
    references public.suppliers (id, organization_id) on delete set null (supplier_id),
  constraint expenses_source_invoice_fk foreign key (source_invoice_id, organization_id)
    references public.purchase_invoices (id, organization_id)
);

-- فاتورة مشتريات واحدة لا تُربط بأكثر من مصروف واحد.
create unique index expenses_org_source_invoice_idx
  on public.expenses (organization_id, source_invoice_id)
  where source_invoice_id is not null;

create index expenses_org_date_idx on public.expenses (organization_id, expense_date desc);
create index expenses_org_category_idx on public.expenses (organization_id, category_id);
create index expenses_org_supplier_idx on public.expenses (organization_id, supplier_id);
create index expenses_org_status_idx on public.expenses (organization_id, payment_status);

-- ---------------------------------------------------------------------------
-- الدفعات: سجل لا يُعدَّل ولا يُحذف
-- ---------------------------------------------------------------------------
create table public.expense_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  expense_id uuid not null,
  amount numeric(18, 2) not null check (amount > 0),
  payment_date date not null,
  payment_method text check (payment_method is null or char_length(payment_method) <= 80),
  reference_number text check (reference_number is null or char_length(reference_number) <= 100),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (expense_id, organization_id)
    references public.expenses (id, organization_id) on delete restrict
);

create index expense_payments_expense_date_idx on public.expense_payments (expense_id, payment_date desc);

-- ---------------------------------------------------------------------------
-- المرفقات: ملفات في تخزين خاص، لا تُحذف من الواجهة
-- ---------------------------------------------------------------------------
create table public.expense_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  expense_id uuid not null,
  kind text not null check (kind in ('invoice_pdf', 'receipt_image', 'other')),
  file_path text not null check (char_length(file_path) between 1 and 500),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  content_type text not null check (char_length(content_type) <= 120),
  size_bytes integer not null check (size_bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (organization_id, sha256, expense_id),
  foreign key (expense_id, organization_id)
    references public.expenses (id, organization_id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- سجل الأحداث: إنشاء، تعديل، اعتماد، دفعة، أرشفة، ربط فاتورة
-- ---------------------------------------------------------------------------
create table public.expense_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  expense_id uuid not null,
  event_type text not null check (event_type in (
    'created', 'updated', 'approved', 'payment_recorded', 'attachment_added', 'archived', 'linked_invoice'
  )),
  actor_user_id uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (expense_id, organization_id)
    references public.expenses (id, organization_id) on delete restrict
);

create index expense_events_expense_created_idx on public.expense_events (expense_id, created_at desc);

-- ---------------------------------------------------------------------------
-- ترقيم تلقائي فريد لكل شركة + التصنيفات الافتراضية
-- ---------------------------------------------------------------------------
create function public.assign_expense_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reserved bigint;
begin
  insert into public.expense_counters (organization_id, next_number)
  values (new.organization_id, 2)
  on conflict (organization_id) do update
    set next_number = public.expense_counters.next_number + 1
  returning next_number - 1 into reserved;

  new.expense_number := 'EXP-' || lpad(reserved::text, 6, '0');
  return new;
end;
$$;

create trigger assign_expense_number
  before insert on public.expenses
  for each row
  when (new.expense_number is null or new.expense_number = '')
  execute function public.assign_expense_number();

create function public.seed_expense_categories(target_organization_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.expense_categories (organization_id, name, is_default)
  values
    (target_organization_id, 'الإيجار', true),
    (target_organization_id, 'الرواتب والأجور', true),
    (target_organization_id, 'الكهرباء والمياه', true),
    (target_organization_id, 'الاتصالات والإنترنت', true),
    (target_organization_id, 'النقل والشحن', true),
    (target_organization_id, 'التسويق والإعلانات', true),
    (target_organization_id, 'الصيانة', true),
    (target_organization_id, 'الأدوات والمستلزمات المكتبية', true),
    (target_organization_id, 'البرامج والاشتراكات', true),
    (target_organization_id, 'الضيافة', true),
    (target_organization_id, 'الرسوم الحكومية', true),
    (target_organization_id, 'المصروفات التشغيلية', true),
    (target_organization_id, 'مصروفات أخرى', true)
  on conflict do nothing;
$$;

revoke all on function public.seed_expense_categories(uuid) from public;

-- تعبئة التصنيفات للشركات الموجودة (إضافة صفوف جديدة فقط)، ولكل شركة جديدة لاحقًا.
select public.seed_expense_categories(organization.id) from public.organizations organization;

create function public.seed_expense_categories_for_new_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_expense_categories(new.id);
  return new;
end;
$$;

create trigger seed_expense_categories_for_new_company
  after insert on public.organizations
  for each row execute function public.seed_expense_categories_for_new_company();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.expense_categories enable row level security;
alter table public.expense_counters enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payments enable row level security;
alter table public.expense_attachments enable row level security;
alter table public.expense_events enable row level security;

create policy "Members can view expense categories"
  on public.expense_categories for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Managers can manage expense categories"
  on public.expense_categories for all to authenticated
  using (public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager'))
  with check (public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager'));

-- العدّاد يُدار بالتريغر فقط.
create policy "No direct access to expense counters"
  on public.expense_counters for select to authenticated
  using (false);

create policy "Members can view expenses"
  on public.expenses for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Members can add expenses"
  on public.expenses for insert to authenticated
  with check (
    public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager', 'member')
    and created_by = (select auth.uid())
    and review_status = 'pending'
    and archived_at is null
  );

create policy "Managers can edit expenses"
  on public.expenses for update to authenticated
  using (public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager'))
  with check (public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager'));

-- لا سياسة حذف للمصروفات: الأرشفة فقط.

create policy "Members can view expense payments"
  on public.expense_payments for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Managers can record expense payments"
  on public.expense_payments for insert to authenticated
  with check (
    public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager')
    and created_by = (select auth.uid())
  );

-- لا سياسات تحديث أو حذف للدفعات.

create policy "Members can view expense attachments"
  on public.expense_attachments for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Members can add expense attachments"
  on public.expense_attachments for insert to authenticated
  with check (
    public.expense_actor_role(organization_id) in ('owner', 'admin', 'manager', 'member')
    and created_by = (select auth.uid())
  );

create policy "Members can view expense events"
  on public.expense_events for select to authenticated
  using (public.is_org_member(organization_id));

create policy "Members can add expense events"
  on public.expense_events for insert to authenticated
  with check (
    public.is_org_member(organization_id)
    and (actor_user_id = (select auth.uid()) or actor_user_id is null)
  );

-- ---------------------------------------------------------------------------
-- التخزين الخاص للمرفقات (لا توجد سياسة حذف)
-- ---------------------------------------------------------------------------
create function public.expense_attachment_organization_id(object_name text)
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
values (
  'expense-attachments', 'expense-attachments', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy "Members can read expense attachment files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'expense-attachments'
    and public.is_org_member(public.expense_attachment_organization_id(name))
  );

create policy "Members can upload expense attachment files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'expense-attachments'
    and public.expense_actor_role(public.expense_attachment_organization_id(name)) in ('owner', 'admin', 'manager', 'member')
  );

-- لا سياسات تعديل أو حذف لملفات المرفقات.
