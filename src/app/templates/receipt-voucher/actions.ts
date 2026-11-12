"use server";

import { revalidatePath } from "next/cache";
import { amountInWords } from "@/lib/quotes/amount-words";
import { getQuoteWorkspace } from "@/lib/quotes/server";

export type ReceiptVoucherInput = {
  voucherNumber: string;
  issueDate: string;
  customerName: string;
  amount: string;
  reason: string;
};

export type ReceiptVoucherResult =
  | { error: string }
  | { number: number; amountWords: string };

const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export async function saveReceiptVoucher(input: ReceiptVoucherInput): Promise<ReceiptVoucherResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const number = Number(input.voucherNumber);
  if (!Number.isSafeInteger(number) || number <= 0) {
    return { error: "أدخل رقم سند صحيحًا أكبر من صفر." };
  }
  if (!datePattern.test(input.issueDate)) {
    return { error: "أدخل تاريخ سند صحيحًا." };
  }
  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 180) {
    return { error: "أدخل اسم العميل (حرفان على الأقل)." };
  }
  const amount = input.amount.trim();
  if (!amountPattern.test(amount) || Number(amount) <= 0) {
    return { error: "أدخل مبلغًا رقميًا صحيحًا أكبر من صفر، بحد أقصى هللتين." };
  }
  const normalizedAmount = Number(amount).toFixed(2);
  const amountWords = amountInWords(normalizedAmount, "ar", "SAR");
  if (!amountWords) {
    return { error: "تعذر تحويل المبلغ إلى كلمات. المبلغ يُكتب بالريال السعودي." };
  }
  const reason = input.reason.trim();
  if (reason.length > 500) {
    return { error: "نص السبب طويل جدًا (500 حرف كحد أقصى)." };
  }

  const { error } = await context.supabase.from("receipt_vouchers").insert({
    organization_id: context.organizationId,
    voucher_number: number,
    issue_date: input.issueDate,
    customer_name: customerName,
    amount: normalizedAmount,
    amount_words: amountWords,
    reason: reason || null,
  });
  if (error) {
    if (error.code === "23505") {
      return { error: `رقم السند ${number} مستخدم بالفعل. اختر رقمًا آخر.` };
    }
    return { error: `تعذر حفظ السند: ${error.message}` };
  }

  revalidatePath("/templates/receipt-voucher");
  return { number, amountWords };
}
