-- حذف المستندات الصادرة (سند القبض، محضر الاستلام، خطاب الضمان).
-- الحذف مسموح فقط لمن يملك صلاحية documents.delete في الشركة (نفس فحص الكود).
-- نسخ PDF المؤرشفة لا تُحذف من هنا، فهي سجل مرجعي.

drop policy if exists "Members with permission can delete receipt vouchers" on public.receipt_vouchers;
create policy "Members with permission can delete receipt vouchers" on public.receipt_vouchers for delete to authenticated
  using (public.has_permission(receipt_vouchers.organization_id, 'documents.delete'));
grant delete on public.receipt_vouchers to authenticated;

drop policy if exists "Members with permission can delete delivery receipts" on public.delivery_receipts;
create policy "Members with permission can delete delivery receipts" on public.delivery_receipts for delete to authenticated
  using (public.has_permission(delivery_receipts.organization_id, 'documents.delete'));
grant delete on public.delivery_receipts to authenticated;

drop policy if exists "Members with permission can delete warranty letters" on public.warranty_letters;
create policy "Members with permission can delete warranty letters" on public.warranty_letters for delete to authenticated
  using (public.has_permission(warranty_letters.organization_id, 'documents.delete'));
grant delete on public.warranty_letters to authenticated;
