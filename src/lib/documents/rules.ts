// قواعد أرشيف ملفات الفواتير: التحقق من الملف، ومراجعة البيانات قبل الاعتماد، ومفتاح اكتشاف التكرار.

export const INVOICE_FILE_MAX_BYTES = 10 * 1024 * 1024;

export type InvoiceKind = "sales" | "purchase";
export const invoiceKinds: InvoiceKind[] = ["sales", "purchase"];

export function isPdfUpload(file: { name: string; type: string; size: number }, header: Uint8Array) {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return false;
  if (file.size <= 0 || file.size > INVOICE_FILE_MAX_BYTES) return false;
  // التحقق من ترويسة الملف نفسه، لا من الاسم أو نوع المتصفح وحده.
  return header.length >= 4 && header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46;
}

export type InvoiceReviewInput = {
  kind: string;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  counterparty_name: string;
  counterparty_tax_number: string;
  counterparty_commercial_registration: string;
  currency_code: string;
  subtotal: string;
  tax_total: string;
  grand_total: string;
  paid_total: string;
  payment_status: string;
  notes: string;
};

export type InvoiceReviewResult =
  | { ok: true; value: Record<string, string | number | null>; errors: Record<string, never> }
  | { ok: false; errors: Partial<Record<keyof InvoiceReviewInput, string>> };

function amount(value: string) {
  const normalized = value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٬|,|\s/g, "")
    .replace(/٫/g, ".");
  return /^\d+(\.\d+)?$/.test(normalized) ? Number(normalized).toFixed(2) : "";
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// الاعتماد يتطلب الحقول الأساسية. الحفظ كمسودة مراجعة يسمح بالنقص حتى يكمله المستخدم.
export function validateInvoiceReview(input: InvoiceReviewInput, { approve }: { approve: boolean }): InvoiceReviewResult {
  const errors: Partial<Record<keyof InvoiceReviewInput, string>> = {};
  const kind = input.kind === "purchase" ? "purchase" : input.kind === "sales" ? "sales" : "";
  if (!kind) errors.kind = "اختر نوع الفاتورة: مبيعات أو مشتريات.";

  const invoiceNumber = input.invoice_number.trim();
  if (invoiceNumber.length > 100) errors.invoice_number = "رقم الفاتورة أطول من 100 حرف.";
  if (approve && !invoiceNumber) errors.invoice_number = "رقم الفاتورة مطلوب للاعتماد.";

  const issueDate = input.issue_date.trim();
  if (issueDate && !isIsoDate(issueDate)) errors.issue_date = "تاريخ الإصدار غير صالح.";
  if (approve && !issueDate) errors.issue_date = "تاريخ الإصدار مطلوب للاعتماد.";

  const dueDate = input.due_date.trim();
  if (dueDate && !isIsoDate(dueDate)) errors.due_date = "تاريخ الاستحقاق غير صالح.";
  if (dueDate && issueDate && isIsoDate(issueDate) && dueDate < issueDate) {
    errors.due_date = "تاريخ الاستحقاق قبل تاريخ الإصدار.";
  }

  const counterparty = input.counterparty_name.trim();
  if (counterparty.length > 180) errors.counterparty_name = "الاسم أطول من 180 حرفًا.";
  if (approve && counterparty.length < 2) errors.counterparty_name = "اسم العميل أو المورد مطلوب للاعتماد.";

  const currency = (input.currency_code || "SAR").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency_code = "رمز العملة يجب أن يكون ثلاثة أحرف.";

  const parsed = {
    subtotal: input.subtotal.trim() ? amount(input.subtotal) : "",
    tax_total: input.tax_total.trim() ? amount(input.tax_total) : "",
    grand_total: input.grand_total.trim() ? amount(input.grand_total) : "",
    paid_total: input.paid_total.trim() ? amount(input.paid_total) : "0.00",
  };
  if (input.subtotal.trim() && !parsed.subtotal) errors.subtotal = "المجموع قبل الضريبة غير صالح.";
  if (input.tax_total.trim() && !parsed.tax_total) errors.tax_total = "الضريبة غير صالحة.";
  if (input.grand_total.trim() && !parsed.grand_total) errors.grand_total = "الإجمالي غير صالح.";
  if (approve && !parsed.grand_total) errors.grand_total = "إجمالي الفاتورة مطلوب للاعتماد.";
  if (!parsed.paid_total) errors.paid_total = "المبلغ المدفوع غير صالح.";

  const paymentStatus = input.payment_status.trim();
  if (paymentStatus && !["paid", "partially_paid", "unpaid"].includes(paymentStatus)) {
    errors.payment_status = "حالة السداد غير صالحة.";
  }

  if (input.counterparty_tax_number.trim().length > 80) errors.counterparty_tax_number = "الرقم الضريبي أطول من 80 حرفًا.";
  if (input.counterparty_commercial_registration.trim().length > 80) {
    errors.counterparty_commercial_registration = "السجل التجاري أطول من 80 حرفًا.";
  }
  if (input.notes.length > 5000) errors.notes = "الملاحظات أطول من 5000 حرف.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    errors: {},
    value: {
      kind,
      invoice_number: invoiceNumber || null,
      issue_date: issueDate || null,
      due_date: dueDate || null,
      counterparty_name: counterparty || null,
      counterparty_tax_number: input.counterparty_tax_number.trim() || null,
      counterparty_commercial_registration: input.counterparty_commercial_registration.trim() || null,
      currency_code: currency,
      subtotal: parsed.subtotal || null,
      tax_total: parsed.tax_total || null,
      grand_total: parsed.grand_total || null,
      paid_total: parsed.paid_total,
      payment_status: paymentStatus || null,
      notes: input.notes.trim() || null,
    },
  };
}

// مفتاح اكتشاف التكرار: النوع ورقم الفاتورة والطرف الآخر والإجمالي.
export function duplicateKey(input: {
  kind: string;
  invoice_number: string | null;
  counterparty_name: string | null;
  grand_total: string | number | null;
}) {
  if (!input.invoice_number || !input.counterparty_name || input.grand_total === null) return null;
  return [
    input.kind,
    input.invoice_number.trim().toLowerCase(),
    input.counterparty_name.trim().toLowerCase(),
    Number(input.grand_total).toFixed(2),
  ].join("|");
}
