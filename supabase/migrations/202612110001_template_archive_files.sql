-- أرشيف النماذج: ملف PDF لكل نسخة من كل مستند (سند قبض، محضر استلام، خطاب ضمان).
-- عند تعديل مستند تُحفظ نسخة جديدة (revision) ولا تُحذف النسخ السابقة، فتبقى سجلاً مرجعياً.
-- نسخة متوافقة مع قاعدة لا تحتوي على دالة has_permission: تتحقق من العضوية مباشرة من org_memberships.

create table if not exists public.template_document_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  document_type text not null check (document_type in ('receipt_voucher', 'delivery_receipt', 'warranty_letter')),
  document_id uuid not null,
  revision integer not null check (revision > 0),
  pdf_path text not null check (char_length(pdf_path) between 1 and 500),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (document_type, document_id, revision)
);

alter table public.template_document_files enable row level security;

drop policy if exists "Company members can view template files" on public.template_document_files;
create policy "Company members can view template files" on public.template_document_files for select to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = template_document_files.organization_id and m.user_id = (select auth.uid())));

drop policy if exists "Company members can add template files" on public.template_document_files;
create policy "Company members can add template files" on public.template_document_files for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (select 1 from public.org_memberships m
    where m.organization_id = template_document_files.organization_id and m.user_id = (select auth.uid())));

revoke all on public.template_document_files from anon;
grant select, insert on public.template_document_files to authenticated;

-- تعديل المستندات الصادرة: لكل عضو في الشركة (كما هي سياسات الإنشاء الحالية).
drop policy if exists "Company members can update receipt vouchers" on public.receipt_vouchers;
create policy "Company members can update receipt vouchers" on public.receipt_vouchers for update to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = receipt_vouchers.organization_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.org_memberships m
    where m.organization_id = receipt_vouchers.organization_id and m.user_id = (select auth.uid())));
grant update on public.receipt_vouchers to authenticated;

drop policy if exists "Company members can update delivery receipts" on public.delivery_receipts;
create policy "Company members can update delivery receipts" on public.delivery_receipts for update to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = delivery_receipts.organization_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.org_memberships m
    where m.organization_id = delivery_receipts.organization_id and m.user_id = (select auth.uid())));
grant update on public.delivery_receipts to authenticated;

drop policy if exists "Company members can update warranty letters" on public.warranty_letters;
create policy "Company members can update warranty letters" on public.warranty_letters for update to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = warranty_letters.organization_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.org_memberships m
    where m.organization_id = warranty_letters.organization_id and m.user_id = (select auth.uid())));
grant update on public.warranty_letters to authenticated;

-- مخزن الملفات (خاص). المسار: <organization_id>/<document_type>/<document_id>-r<revision>.pdf
insert into storage.buckets (id, name, public)
values ('template-archive', 'template-archive', false)
on conflict (id) do nothing;

drop policy if exists "Company members can read template archive files" on storage.objects;
create policy "Company members can read template archive files" on storage.objects for select to authenticated
  using (bucket_id = 'template-archive' and exists (select 1 from public.org_memberships m
    where m.organization_id = ((storage.foldername(name))[1])::uuid and m.user_id = (select auth.uid())));

drop policy if exists "Company members can upload template archive files" on storage.objects;
create policy "Company members can upload template archive files" on storage.objects for insert to authenticated
  with check (bucket_id = 'template-archive' and exists (select 1 from public.org_memberships m
    where m.organization_id = ((storage.foldername(name))[1])::uuid and m.user_id = (select auth.uid())));
