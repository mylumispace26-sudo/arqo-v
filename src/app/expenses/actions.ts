"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import {
  calculateExpenseAmounts,
  canCreateExpense,
  isIsoDate,
  canManageExpense,
  paymentStatusFor,
  toCents,
  fromCents,
  validateExpenseForm,
  type ExpenseFormInput,
} from "@/lib/expenses/rules";

export type ExpenseState = {
  error?: string;
  id?: string;
  success?: string;
  fieldErrors?: Record<string, string>;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const attachmentBucket = "expense-attachments";
const attachmentTypes: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const attachmentMaxBytes = 10 * 1024 * 1024;

function readForm(formData: FormData): ExpenseFormInput {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    name: text("name"),
    categoryId: text("category_id"),
    description: text("description"),
    expenseDate: text("expense_date"),
    dueDate: text("due_date"),
    subtotal: text("subtotal"),
    taxRate: text("tax_rate") || "0",
    supplierId: text("supplier_id"),
    beneficiaryName: text("beneficiary_name"),
    referenceNumber: text("reference_number"),
    notes: text("notes"),
    currencyCode: (text("currency_code") || "SAR").toUpperCase(),
  };
}

// إنشاء مصروف: الجميع عدا المشاهد. الرقم يُولَّد في قاعدة البيانات، والحالة قيد الاعتماد دائمًا.
export async function createExpense(_previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canCreateExpense(context)) return { error: "لا تملك صلاحية إضافة مصروفات في هذه الشركة." };

  const input = readForm(formData);
  const validation = validateExpenseForm(input);
  if (!validation.ok) return { error: "راجع الحقول المحددة.", fieldErrors: validation.errors };
  const amounts = calculateExpenseAmounts({ subtotal: input.subtotal, taxRate: input.taxRate });
  if (!amounts) return { error: "المبالغ غير صالحة." };

  const sourceInvoiceId = String(formData.get("source_invoice_id") ?? "");
  const source = sourceInvoiceId ? "purchase_invoice" : "manual";
  if (sourceInvoiceId) {
    if (!uuidPattern.test(sourceInvoiceId)) return { error: "الفاتورة المرتبطة غير صالحة." };
    const { data: existing, error: existingError } = await context.supabase
      .from("expenses")
      .select("id")
      .eq("organization_id", context.organizationId)
      .eq("source_invoice_id", sourceInvoiceId)
      .limit(1);
    if (existingError) return { error: `تعذر فحص الربط: ${existingError.message}` };
    if (existing?.length) return { error: "هذه الفاتورة مرتبطة بمصروف موجود بالفعل. لا يُسجَّل المبلغ مرتين.", id: existing[0].id };
  }

  const { data: created, error } = await context.supabase
    .from("expenses")
    .insert({
      organization_id: context.organizationId,
      expense_number: "",
      name: input.name.trim(),
      category_id: input.categoryId || null,
      description: input.description.trim() || null,
      expense_date: input.expenseDate,
      due_date: input.dueDate || null,
      currency_code: input.currencyCode,
      subtotal: amounts.subtotal,
      tax_rate: Number(input.taxRate || "0"),
      tax_amount: amounts.taxAmount,
      total_amount: amounts.totalAmount,
      supplier_id: input.supplierId || null,
      beneficiary_name: input.beneficiaryName.trim() || null,
      reference_number: input.referenceNumber.trim() || null,
      notes: input.notes.trim() || null,
      source,
      source_invoice_id: sourceInvoiceId || null,
      created_by: context.user.id,
      updated_by: context.user.id,
    })
    .select("id")
    .single();
  if (error) return { error: `تعذر حفظ المصروف: ${error.message}` };

  await logExpenseEvent(context, created.id, "created", { source, total: amounts.totalAmount });
  if (sourceInvoiceId) await logExpenseEvent(context, created.id, "linked_invoice", { invoice_id: sourceInvoiceId });
  revalidatePath("/expenses");
  return { id: created.id, success: "تم حفظ المصروف." };
}

// تعديل المصروف: للمالك والمدير والمسؤول والمدير المسؤول. لا يعدّل الدفعات.
export async function updateExpense(id: string, _previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canManageExpense(context)) return { error: "تعديل المصروفات للمالك والمدير والمسؤول فقط." };
  if (!uuidPattern.test(id)) return { error: "معرّف المصروف غير صالح." };

  const input = readForm(formData);
  const validation = validateExpenseForm(input);
  if (!validation.ok) return { error: "راجع الحقول المحددة.", fieldErrors: validation.errors };
  const amounts = calculateExpenseAmounts({ subtotal: input.subtotal, taxRate: input.taxRate });
  if (!amounts) return { error: "المبالغ غير صالحة." };

  const { data: current, error: currentError } = await context.supabase
    .from("expenses")
    .select("paid_total, archived_at")
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (currentError) return { error: `تعذر تحميل المصروف: ${currentError.message}` };
  if (!current) return { error: "المصروف غير موجود." };
  if (current.archived_at) return { error: "المصروف مؤرشف. استعده قبل التعديل." };
  if ((toCents(String(current.paid_total)) ?? 0) > (toCents(String(amounts.totalAmount)) ?? 0)) {
    return { error: "الإجمالي الجديد أقل من المبلغ المدفوع. راجع الدفعات أولًا." };
  }

  const { error } = await context.supabase
    .from("expenses")
    .update({
      name: input.name.trim(),
      category_id: input.categoryId || null,
      description: input.description.trim() || null,
      expense_date: input.expenseDate,
      due_date: input.dueDate || null,
      currency_code: input.currencyCode,
      subtotal: amounts.subtotal,
      tax_rate: Number(input.taxRate || "0"),
      tax_amount: amounts.taxAmount,
      total_amount: amounts.totalAmount,
      supplier_id: input.supplierId || null,
      beneficiary_name: input.beneficiaryName.trim() || null,
      reference_number: input.referenceNumber.trim() || null,
      notes: input.notes.trim() || null,
      payment_status: paymentStatusFor(amounts.totalAmount, Number(current.paid_total)),
      updated_by: context.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", context.organizationId);
  if (error) return { error: `تعذر تحديث المصروف: ${error.message}` };

  await logExpenseEvent(context, id, "updated", { total: amounts.totalAmount });
  revalidatePath("/expenses");
  revalidatePath(`/expenses/${id}`);
  return { id, success: "تم تحديث المصروف." };
}

// تسجيل دفعة: كل القواعد (الاعتماد، الأرشفة، التسوية، المتبقي، الصلاحية، القفل، التكرار) داخل دالة قاعدة البيانات.
// الواجهة تعرض الخطأ فقط. أي تحقق هنا تكرار للحماية وليس بديلًا عنها.
const paymentErrorMessages: Record<string, string> = {
  EXP_FORBIDDEN: "تسجيل الدفعات للمالك والمدير والمسؤول فقط.",
  EXP_AUTH_REQUIRED: "انتهت الجلسة. سجّل الدخول مجددًا.",
  EXP_NOT_FOUND: "المصروف غير موجود.",
  EXP_BAD_AMOUNT: "مبلغ الدفعة يجب أن يكون رقمًا موجبًا بحد أقصى هللتين.",
  EXP_BAD_DATE: "تاريخ الدفعة غير صالح.",
  EXP_ARCHIVED: "المصروف مؤرشف، لا تُسجَّل عليه دفعات.",
  EXP_NOT_APPROVED: "لا تُسجَّل دفعات قبل اعتماد المصروف.",
  EXP_SETTLED: "المصروف مسوّى بالكامل، لا تُسجَّل دفعات إضافية.",
  EXP_OVER_REMAINING: "مبلغ الدفعة يتجاوز المتبقي على المصروف.",
};

export async function recordExpensePayment(id: string, _previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canManageExpense(context)) return { error: "تسجيل الدفعات للمالك والمدير والمسؤول فقط." };
  if (!uuidPattern.test(id)) return { error: "معرّف المصروف غير صالح." };

  const amountCents = toCents(String(formData.get("amount") ?? ""));
  if (amountCents === null || amountCents <= 0) return { error: "مبلغ الدفعة يجب أن يكون رقمًا موجبًا بحد أقصى هللتين." };
  const paymentDate = String(formData.get("payment_date") ?? "");
  if (!isIsoDate(paymentDate)) return { error: "تاريخ الدفعة غير صالح." };
  const requestId = String(formData.get("request_id") ?? "");
  if (!uuidPattern.test(requestId)) return { error: "طلب الدفعة غير صالح. أعد تحميل الصفحة." };

  const { data, error } = await context.supabase.rpc("record_expense_payment", {
    target_expense_id: id,
    target_organization_id: context.organizationId,
    payment_amount: fromCents(amountCents),
    payment_date: paymentDate,
    payment_method: String(formData.get("payment_method") ?? "").trim() || null,
    reference_number: String(formData.get("reference_number") ?? "").trim() || null,
    notes: String(formData.get("notes") ?? "").trim() || null,
    request_id: requestId,
  });

  if (error) {
    const code = Object.keys(paymentErrorMessages).find((key) => error.message?.includes(key));
    if (code) return { error: paymentErrorMessages[code] };
    console.error(`[expenses] تعذر تسجيل الدفعة: ${error.code ?? "unknown"}`);
    return { error: "تعذر تسجيل الدفعة. حاول مرة أخرى." };
  }

  const result = data as { status: string; paid_total: number; remaining: number; payment_status: string };
  if (result.status === "recorded") {
    const { error: auditError } = await context.supabase.rpc("record_audit_event", {
      target_organization_id: context.organizationId,
      event_action: "expense.payment_recorded",
      event_entity_type: "expense",
      event_entity_id: id,
      event_details: { amount: fromCents(amountCents), paid_total: result.paid_total },
    });
    if (auditError) console.error(`[audit] تعذر تسجيل حدث الدفعة: ${auditError.code ?? "unknown"}`);
  }

  revalidatePath("/expenses");
  revalidatePath(`/expenses/${id}`);
  return {
    id,
    success:
      result.payment_status === "paid"
        ? "تم تسجيل الدفعة وتمت تسوية المصروف بالكامل."
        : result.status === "duplicate"
          ? "هذه الدفعة مسجلة بالفعل، لم تُكرَّر."
          : "تم تسجيل الدفعة.",
  };
}

// اعتماد المصروف: المالك والمدير والمسؤول والمدير المسؤول.
export async function approveExpense(id: string): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canManageExpense(context)) return { error: "الاعتماد للمالك والمدير والمسؤول فقط." };
  if (!uuidPattern.test(id)) return { error: "معرّف المصروف غير صالح." };
  const { error } = await context.supabase
    .from("expenses")
    .update({ review_status: "approved", updated_by: context.user.id, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", context.organizationId);
  if (error) return { error: `تعذر الاعتماد: ${error.message}` };
  await logExpenseEvent(context, id, "approved", {});
  revalidatePath("/expenses");
  revalidatePath(`/expenses/${id}`);
  return { id, success: "تم اعتماد المصروف." };
}

// الأرشفة بدل الحذف. السبب مطلوب ويُسجَّل.
export async function archiveExpense(id: string, _previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canManageExpense(context)) return { error: "الأرشفة للمالك والمدير والمسؤول فقط." };
  if (!uuidPattern.test(id)) return { error: "معرّف المصروف غير صالح." };
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3 || reason.length > 500) return { error: "اكتب سبب الأرشفة (من 3 إلى 500 حرف)." };
  const { error } = await context.supabase
    .from("expenses")
    .update({
      archived_at: new Date().toISOString(),
      archived_by: context.user.id,
      archive_reason: reason,
      updated_by: context.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .is("archived_at", null);
  if (error) return { error: `تعذر الأرشفة: ${error.message}` };
  await logExpenseEvent(context, id, "archived", { reason });
  revalidatePath("/expenses");
  revalidatePath(`/expenses/${id}`);
  return { id, success: "تمت أرشفة المصروف." };
}

export async function saveExpenseCategory(_previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canManageExpense(context)) return { error: "إدارة التصنيفات للمالك والمدير والمسؤول فقط." };
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  // خانة غير مؤشرة لا ترسل قيمة، لذا النشط يحتاج قيمة صريحة "1".
  const active = formData.get("is_active") === "1";
  if (name.length < 2 || name.length > 120) return { error: "اسم التصنيف من حرفين إلى 120 حرفًا." };
  if (id && !uuidPattern.test(id)) return { error: "معرّف التصنيف غير صالح." };

  const query = id
    ? context.supabase
        .from("expense_categories")
        .update({ name, is_active: active, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("organization_id", context.organizationId)
    : context.supabase.from("expense_categories").insert({ organization_id: context.organizationId, name, is_active: true });
  const { error } = await query;
  if (error) {
    if (error.code === "23505") return { error: "يوجد تصنيف بهذا الاسم بالفعل." };
    return { error: `تعذر حفظ التصنيف: ${error.message}` };
  }
  revalidatePath("/expenses/categories");
  revalidatePath("/expenses");
  return { success: "تم حفظ التصنيف." };
}

// رفع مرفق: يُحفظ في تخزين خاص باسم يحمل بصمة الملف. لا يوجد حذف للمرفقات.
export async function uploadExpenseAttachment(id: string, _previous: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const context = await getQuoteWorkspace();
  if (!canCreateExpense(context)) return { error: "لا تملك صلاحية إضافة مرفقات." };
  if (!uuidPattern.test(id)) return { error: "معرّف المصروف غير صالح." };
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "اختر ملفًا." };
  const extension = attachmentTypes[file.type];
  if (!extension) return { error: "نوع الملف غير مدعوم. استخدم PDF أو JPG أو PNG أو WebP." };
  if (file.size <= 0 || file.size > attachmentMaxBytes) return { error: "حجم الملف يجب ألا يتجاوز 10 ميغابايت." };

  const kind = String(formData.get("kind") ?? "other");
  if (!["invoice_pdf", "receipt_image", "other"].includes(kind)) return { error: "نوع المرفق غير صالح." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const path = `${context.organizationId}/${id}/${sha256}.${extension}`;
  const { error: uploadError } = await context.supabase.storage
    .from(attachmentBucket)
    .upload(path, bytes, { contentType: file.type, upsert: false });
  if (uploadError && !/exist/i.test(uploadError.message)) return { error: `تعذر رفع الملف: ${uploadError.message}` };

  const { error } = await context.supabase.from("expense_attachments").insert({
    organization_id: context.organizationId,
    expense_id: id,
    kind,
    file_path: path,
    file_name: file.name.slice(0, 255),
    content_type: file.type,
    size_bytes: file.size,
    sha256,
    created_by: context.user.id,
  });
  if (error) {
    if (error.code === "23505") return { error: "هذا الملف مرفق بالمصروف من قبل." };
    return { error: `تعذر حفظ المرفق: ${error.message}` };
  }
  await logExpenseEvent(context, id, "attachment_added", { kind, file_name: file.name });
  revalidatePath(`/expenses/${id}`);
  return { id, success: "تم إرفاق الملف." };
}

type Context = Awaited<ReturnType<typeof getQuoteWorkspace>>;

async function logExpenseEvent(context: Context, expenseId: string, eventType: string, details: Record<string, unknown>) {
  await context.supabase.from("expense_events").insert({
    organization_id: context.organizationId,
    expense_id: expenseId,
    event_type: eventType,
    actor_user_id: context.user.id,
    details,
  });
  // سجل التدقيق يُكتب عبر الدالة الآمنة فقط (record_audit_event).
  // فشل التسجيل لا يُخفى: يُسجَّل في خادم التطبيق برمز الخطأ فقط، دون بيانات السجل.
  const { error: auditError } = await context.supabase.rpc("record_audit_event", {
    target_organization_id: context.organizationId,
    event_action: `expense.${eventType}`,
    event_entity_type: "expense",
    event_entity_id: expenseId,
    event_details: details,
  });
  if (auditError) {
    console.error(`[audit] تعذر تسجيل حدث المصروف ${eventType}: ${auditError.code ?? "unknown"}`);
  }
}
