-- إصلاح أعمدة البنك في الملف الشخصي.
-- يعتمد على: 202611010003_profiles_and_company_settings.sql (جدول profiles) و 202611020007_quote_letterhead.sql.
--
-- السبب: دالة snapshot_quote_company_details (في 202611020003 و 202611020007) تقرأ profiles.bank_name
-- وبقية أعمدة البنك. إن لم توجد هذه الأعمدة تفشل كل عملية حفظ لعرض سعر، لأن الدالة تعمل عند الإدراج والتعديل.
--
-- هذا الترحيل يضيف الأعمدة فقط، بصيغة آمنة لإعادة التشغيل (if not exists)، ولا يغيّر الدالة ولا البيانات.
-- لا يحذف شيئًا، ولا يعدّل أي صف موجود.

alter table public.profiles
  add column if not exists bank_name text
    check (bank_name is null or char_length(bank_name) <= 160),
  add column if not exists bank_account_name text
    check (bank_account_name is null or char_length(bank_account_name) <= 160),
  add column if not exists bank_account_number text
    check (bank_account_number is null or char_length(bank_account_number) <= 64),
  add column if not exists bank_iban text
    check (bank_iban is null or char_length(bank_iban) <= 34);
