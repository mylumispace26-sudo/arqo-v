-- حذف المستندات الصادرة (سند القبض، محضر الاستلام، خطاب الضمان).
-- نسخة متوافقة مع قاعدة لا تحتوي على دالة has_permission: تعتمد على الدور (role) في org_memberships.
-- الدور owner أو admin أو manager يستطيع الحذف، وفحص الصلاحية الدقيقة documents.delete يبقى في الكود.
-- نسخ PDF المؤرشفة لا تُحذف من هنا، فهي سجل مرجعي.

drop policy if exists "Members with permission can delete receipt vouchers" on public.receipt_vouchers;
create policy "Members with permission can delete receipt vouchers" on public.receipt_vouchers for delete to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = receipt_vouchers.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'manager')));
grant delete on public.receipt_vouchers to authenticated;

drop policy if exists "Members with permission can delete delivery receipts" on public.delivery_receipts;
create policy "Members with permission can delete delivery receipts" on public.delivery_receipts for delete to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = delivery_receipts.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'manager')));
grant delete on public.delivery_receipts to authenticated;

drop policy if exists "Members with permission can delete warranty letters" on public.warranty_letters;
create policy "Members with permission can delete warranty letters" on public.warranty_letters for delete to authenticated
  using (exists (select 1 from public.org_memberships m
    where m.organization_id = warranty_letters.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'manager')));
grant delete on public.warranty_letters to authenticated;
