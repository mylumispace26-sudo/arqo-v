// قواعد المصروفات: الصلاحيات، الحسابات المالية، حالة الدفع، والتحقق من المدخلات.
// تطابق قيود قاعدة البيانات في 202611030001_expenses.sql. الحماية الفعلية في الخادم وقاعدة البيانات.

// المستخدم الفعلي كما يعيده الخادم: الدور للمالك فقط، والصلاحيات هي المعيار.
export type ExpenseActor = {
  role?: string | null;
  permissions?: readonly string[] | null;
};

function can(actor: ExpenseActor | null | undefined, key: string) {
  if (!actor) return false;
  if (actor.role === "owner") return true;
  return (actor.permissions ?? []).includes(key);
}

export const expenseSources = ["manual", "purchase_invoice", "pdf_analysis"] as const;
export type ExpenseSource = (typeof expenseSources)[number];

export const paymentStatuses = ["unpaid", "partially_paid", "paid"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export function canViewExpenses(actor: ExpenseActor | null | undefined) {
  return can(actor, "expenses.view");
}

// إضافة مصروف جديد: expenses.create (مطابق لسياسة Members can add expenses).
export function canCreateExpense(actor: ExpenseActor | null | undefined) {
  return can(actor, "expenses.create");
}

// التعديل والاعتماد والأرشفة وتسجيل الدفعات وإدارة التصنيفات: expenses.edit.
export function canManageExpense(actor: ExpenseActor | null | undefined) {
  return can(actor, "expenses.edit");
}

export function canDeleteExpense(): false {
  // لا حذف للمصروفات في أي دور؛ الأرشفة فقط.
  return false;
}

export type MoneyInput = { subtotal: string; taxRate: string };

// يحسب الضريبة والإجمالي بدقة الهللة. يرجع null إن كانت القيم غير صالحة.
export function calculateExpenseAmounts({ subtotal, taxRate }: MoneyInput) {
  const base = toCents(subtotal);
  const rate = Number(taxRate);
  if (base === null || !Number.isFinite(rate) || rate < 0 || rate > 100) return null;
  const tax = Math.round((base * rate) / 100);
  return {
    subtotal: fromCents(base),
    taxAmount: fromCents(tax),
    totalAmount: fromCents(base + tax),
  };
}

// حالة الدفع من المبلغ المدفوع والإجمالي.
export function paymentStatusFor(total: number, paid: number): PaymentStatus {
  if (paid <= 0) return "unpaid";
  if (paid >= total) return "paid";
  return "partially_paid";
}

export function remainingAmount(total: number, paid: number) {
  return Math.max(0, fromCents(toCents(String(total)) ?? 0) - fromCents(toCents(String(paid)) ?? 0));
}

// يتحقق من دفعة جديدة: موجبة، لا تتجاوز المتبقي، وتاريخ صالح.
export function validatePayment({ amount, remaining, paymentDate }: { amount: string; remaining: number; paymentDate: string }) {
  const cents = toCents(amount);
  if (cents === null || cents <= 0) return "مبلغ الدفعة يجب أن يكون رقمًا موجبًا.";
  if (cents > (toCents(String(remaining)) ?? 0)) return "مبلغ الدفعة يتجاوز المتبقي على المصروف.";
  if (!isIsoDate(paymentDate)) return "تاريخ الدفعة غير صالح.";
  return null;
}

// تحويل النص إلى هللات (أعداد صحيحة) لتجنب أخطاء الكسور العشرية.
export function toCents(value: string): number | null {
  const normalized = value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٬|,|\s/g, "")
    .replace(/٫/g, ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function fromCents(cents: number) {
  return Math.round(cents) / 100;
}

export function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export type ExpenseFormInput = {
  name: string;
  categoryId: string;
  description: string;
  expenseDate: string;
  dueDate: string;
  subtotal: string;
  taxRate: string;
  supplierId: string;
  beneficiaryName: string;
  referenceNumber: string;
  notes: string;
  currencyCode: string;
};

export type ExpenseFormErrors = Partial<Record<keyof ExpenseFormInput, string>>;

// التحقق من نموذج المصروف قبل الحفظ.
export function validateExpenseForm(input: ExpenseFormInput): { ok: true; errors: Record<string, never> } | { ok: false; errors: ExpenseFormErrors } {
  const errors: ExpenseFormErrors = {};
  const name = input.name.trim();
  if (name.length < 2 || name.length > 180) errors.name = "اسم المصروف مطلوب (من حرفين إلى 180 حرفًا).";
  if (!isIsoDate(input.expenseDate)) errors.expenseDate = "تاريخ المصروف غير صالح.";
  if (input.dueDate && !isIsoDate(input.dueDate)) errors.dueDate = "تاريخ الاستحقاق غير صالح.";
  if (input.dueDate && isIsoDate(input.expenseDate) && input.dueDate < input.expenseDate) {
    errors.dueDate = "تاريخ الاستحقاق قبل تاريخ المصروف.";
  }
  if (toCents(input.subtotal) === null) errors.subtotal = "المبلغ قبل الضريبة غير صالح.";
  const rate = Number(input.taxRate || "0");
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) errors.taxRate = "نسبة الضريبة يجب أن تكون بين 0 و100.";
  if (!/^[A-Z]{3}$/.test(input.currencyCode.trim().toUpperCase())) errors.currencyCode = "رمز العملة يجب أن يكون ثلاثة أحرف.";
  if (input.description.length > 5000) errors.description = "الوصف أطول من 5000 حرف.";
  if (input.notes.length > 5000) errors.notes = "الملاحظات أطول من 5000 حرف.";
  if (input.beneficiaryName.length > 180) errors.beneficiaryName = "اسم المستفيد أطول من 180 حرفًا.";
  if (input.referenceNumber.length > 100) errors.referenceNumber = "رقم المرجع أطول من 100 حرف.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, errors: {} };
}
