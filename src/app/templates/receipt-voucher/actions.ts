"use server";

import { revalidatePath } from "next/cache";
import { amountInWords } from "@/lib/quotes/amount-words";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { assertListedCustomer } from "@/lib/templates/customers-server";

export type ReceiptVoucherInput = {
  voucherNumber: string;
  issueDate: string;
  customerName: string;
  amount: string;
  reason: string;
};

export type ReceiptVoucherResult =
  | { error: string }
  | { id: string; number: number; amountWords: string; organizationId: string };

const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f-]{36}$/i;

function validateReceiptInput(input: ReceiptVoucherInput) {
  const number = Number(input.voucherNumber);
  if (!Number.isSafeInteger(number) || number <= 0) {
    return { ok: false as const, error: "أدخل رقم سند صحيحًا أكبر من صفر." };
  }
  if (!datePattern.test(input.issueDate)) {
    return { ok: false as const, error: "أدخل تاريخ سند صحيحًا." };
  }
  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 180) {
    return { ok: false as const, error: "أدخل اسم العميل (حرفان على الأقل)." };
  }
  const amount = input.amount.trim();
  if (!amountPattern.test(amount) || Number(amount) <= 0) {
    return { ok: false as const, error: "أدخل مبلغًا رقميًا صحيحًا أكبر من صفر، بحد أقصى هللتين." };
  }
  const normalizedAmount = Number(amount).toFixed(2);
  const amountWords = amountInWords(normalizedAmount, "ar", "SAR");
  if (!amountWords) {
    return { ok: false as const, error: "تعذر تحويل المبلغ إلى كلمات. المبلغ يُكتب بالريال السعودي." };
  }
  const reason = input.reason.trim();
  if (reason.length > 500) {
    return { ok: false as const, error: "نص السبب طويل جدًا (500 حرف كحد أقصى)." };
  }
  return {
    ok: true as const,
    number,
    row: {
      voucher_number: number,
      issue_date: input.issueDate,
      customer_name: customerName,
      amount: normalizedAmount,
      amount_words: amountWords,
      reason: reason || null,
    },
    amountWords,
  } as const;
}

export async function saveReceiptVoucher(input: ReceiptVoucherInput): Promise<ReceiptVoucherResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const validated = validateReceiptInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("receipt_vouchers")
    .insert({ ...validated.row, organization_id: context.organizationId })
    .select("id")
    .single();
  if (error || !data) {
    if (error?.code === "23505") {
      return { error: `رقم السند ${validated.number} مستخدم بالفعل. اختر رقمًا آخر.` };
    }
    return { error: `تعذر حفظ السند: ${error?.message ?? "خطأ غير معروف"}` };
  }

  revalidatePath("/templates/receipt-voucher");
  revalidatePath("/templates");
  return {
    id: data.id,
    number: validated.number,
    amountWords: validated.amountWords,
    organizationId: context.organizationId,
  };
}

export async function updateReceiptVoucher(
  id: string,
  input: ReceiptVoucherInput,
): Promise<{ error: string } | { ok: true; organizationId: string }> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية تعديل المستندات." };
  }
  if (!uuidPattern.test(id)) {
    return { error: "المستند غير موجود." };
  }

  const validated = validateReceiptInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("receipt_vouchers")
    .update(validated.row)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) {
    if (error.code === "23505") {
      return { error: `رقم السند ${validated.number} مستخدم بالفعل. اختر رقمًا آخر.` };
    }
    return { error: `تعذر تعديل السند: ${error.message}` };
  }
  if (!data || data.length === 0) {
    return { error: "المستند غير موجود أو ليس لديك صلاحية تعديله." };
  }

  revalidatePath("/templates");
  return { ok: true, organizationId: context.organizationId };
}
