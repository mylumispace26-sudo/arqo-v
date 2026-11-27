"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { isPdfUpload, validateInvoiceReview, type InvoiceKind } from "@/lib/documents/rules";
import { extractInvoiceDraft } from "@/lib/documents/ai-extract";

const bucket = "invoice-documents";

export type DocumentState = {
  error?: string;
  id?: string;
  duplicateId?: string;
  fieldErrors?: Record<string, string>;
  success?: string;
};

export type ArchivedInvoicePdfState = {
  error?: string;
  success?: string;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function uploadArchivedInvoicePdf(
  _previousState: ArchivedInvoicePdfState,
  formData: FormData,
): Promise<ArchivedInvoicePdfState> {
  const kind = String(formData.get("kind") ?? "");
  const invoiceId = String(formData.get("invoice_id") ?? "");
  if (kind !== "sales" && kind !== "purchase") {
    return { error: "نوع الفاتورة غير صالح." };
  }
  if (!uuidPattern.test(invoiceId)) {
    return { error: "معرّف الفاتورة غير صالح." };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "اختر ملف PDF." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdfUpload(file, bytes.subarray(0, 8))) {
    return { error: "الملف غير صالح. ارفع ملف PDF حقيقيًا لا يتجاوز 10 ميغابايت." };
  }

  const context = await getQuoteWorkspace();
  const invoiceTable = kind === "sales" ? "sales_invoice_archive" : "purchase_invoice_archive";
  const invoiceResult = await context.supabase
    .from(invoiceTable)
    .select("id")
    .eq("id", invoiceId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (invoiceResult.error) {
    return { error: `تعذر التحقق من الفاتورة: ${invoiceResult.error.message}` };
  }
  if (!invoiceResult.data) return { error: "الفاتورة غير موجودة في شركتك." };

  const invoiceColumn = kind === "sales" ? "sales_invoice_id" : "purchase_invoice_id";
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { data: existing, error: existingError } = await context.supabase
    .from("invoice_archive_pdf_attachments")
    .select("id")
    .eq("organization_id", context.organizationId)
    .eq(invoiceColumn, invoiceId)
    .eq("file_sha256", sha256)
    .limit(1);
  if (existingError) return { error: `تعذر فحص الملفات المرفقة: ${existingError.message}` };
  if (existing?.length) return { error: "هذا الملف مرفق بهذه الفاتورة بالفعل." };

  const id = randomUUID();
  const path = `${context.organizationId}/archive/${kind}/${invoiceId}/${id}.pdf`;
  const { error: uploadError } = await context.supabase.storage
    .from(bucket)
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: `تعذر رفع الملف: ${uploadError.message}` };

  const attachment: {
    id: string;
    organization_id: string;
    sales_invoice_id: string | null;
    purchase_invoice_id: string | null;
    file_path: string;
    file_name: string;
    file_size_bytes: number;
    file_sha256: string;
    uploaded_by: string;
  } = kind === "sales"
    ? {
        id,
        organization_id: context.organizationId,
        sales_invoice_id: invoiceId,
        purchase_invoice_id: null,
        file_path: path,
        file_name: file.name.slice(0, 255),
        file_size_bytes: file.size,
        file_sha256: sha256,
        uploaded_by: context.user.id,
      }
    : {
        id,
        organization_id: context.organizationId,
        sales_invoice_id: null,
        purchase_invoice_id: invoiceId,
        file_path: path,
        file_name: file.name.slice(0, 255),
        file_size_bytes: file.size,
        file_sha256: sha256,
        uploaded_by: context.user.id,
      };
  const { error: insertError } = await context.supabase
    .from("invoice_archive_pdf_attachments")
    .insert(attachment);
  if (insertError) {
    return { error: `رُفع الملف لكن تعذر ربطه بالفاتورة: ${insertError.message}` };
  }

  revalidatePath(`/${kind}/${invoiceId}`);
  revalidatePath(`/${kind}`);
  return { success: "تم إرفاق ملف PDF بالفاتورة." };
}

// رفع ملف PDF: يُحفظ الملف الأصلي في تخزين خاص، وتُنشأ مسودة مراجعة فقط. لا تُعتمد الفاتورة هنا.
export async function uploadInvoiceDocument(_previousState: DocumentState, formData: FormData): Promise<DocumentState> {
  const kind = String(formData.get("kind") ?? "");
  if (kind !== "sales" && kind !== "purchase") return { error: "اختر نوع الفاتورة: مبيعات أو مشتريات." };

  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "اختر ملف PDF." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdfUpload(file, bytes.subarray(0, 8))) {
    return { error: "الملف غير صالح. ارفع ملف PDF حقيقيًا لا يتجاوز 10 ميغابايت." };
  }

  const context = await getQuoteWorkspace();
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  const { data: existing, error: existingError } = await context.supabase
    .from("invoice_documents")
    .select("id")
    .eq("organization_id", context.organizationId)
    .eq("file_sha256", sha256)
    .limit(1);
  if (existingError) return { error: `تعذر فحص الملف: ${existingError.message}` };
  if (existing?.length) {
    return { error: "هذا الملف مرفوع من قبل.", duplicateId: existing[0].id };
  }

  let extraction: Awaited<ReturnType<typeof extractInvoiceDraft>>;
  try {
    extraction = await extractInvoiceDraft(bytes, kind);
  } catch {
    extraction = {
      draft: { invoice_number: null, issue_date: null, due_date: null, counterparty_name: null,
        counterparty_tax_number: null, counterparty_commercial_registration: null, currency_code: "SAR",
        subtotal: null, tax_total: null, grand_total: null, paid_total: "0", payment_status: null, notes: null },
      source: "manual", extractedData: { warning: "تعذر التحليل الآلي؛ تم حفظ الملف ويمكنك إدخال البيانات يدويًا." }, warning: "تعذر التحليل الآلي؛ تم حفظ الملف ويمكنك إدخال البيانات يدويًا.",
    };
  }
  const id = randomUUID();
  const path = `${context.organizationId}/${id}.pdf`;
  const { error: uploadError } = await context.supabase.storage
    .from(bucket)
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: `تعذر رفع الملف: ${uploadError.message}` };

  const { error: insertError } = await context.supabase.from("invoice_documents").insert({
    id,
    organization_id: context.organizationId,
    kind: kind as InvoiceKind,
    review_status: "pending_review",
    file_path: path,
    file_name: file.name.slice(0, 255),
    file_size_bytes: file.size,
    file_sha256: sha256,
    ...extraction.draft,
    extraction_source: extraction.source,
    extracted_data: extraction.extractedData,
    created_by: context.user.id,
  });
  if (insertError) return { error: `تعذر حفظ بيانات الملف: ${insertError.message}` };

  revalidatePath("/documents");
  return { id, success: extraction.warning ?? "تم تحليل الفاتورة مبدئيًا. راجع البيانات مقابل PDF ثم احفظها أو اعتمدها." };
}

// حفظ مراجعة المستخدم. الحفظ كمسودة يبقي الفاتورة قيد المراجعة؛ الاعتماد يتطلب البيانات الأساسية.
export async function saveInvoiceReview(_previousState: DocumentState, formData: FormData): Promise<DocumentState> {
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return { error: "معرّف الفاتورة غير صالح." };
  }
  const approve = formData.get("approve") === "1";
  const confirmDuplicate = formData.get("confirm_duplicate") === "1";
  const text = (name: string) => String(formData.get(name) ?? "");

  const validation = validateInvoiceReview(
    {
      kind: text("kind"),
      invoice_number: text("invoice_number"),
      issue_date: text("issue_date"),
      due_date: text("due_date"),
      counterparty_name: text("counterparty_name"),
      counterparty_tax_number: text("counterparty_tax_number"),
      counterparty_commercial_registration: text("counterparty_commercial_registration"),
      currency_code: text("currency_code"),
      subtotal: text("subtotal"),
      tax_total: text("tax_total"),
      grand_total: text("grand_total"),
      paid_total: text("paid_total"),
      payment_status: text("payment_status"),
      notes: text("notes"),
    },
    { approve },
  );
  if (!validation.ok) {
    return { error: "راجع الحقول المحددة.", fieldErrors: validation.errors as Record<string, string> };
  }

  const context = await getQuoteWorkspace();
  const value = validation.value;

  let duplicateOf: string | null = null;
  if (approve && value.invoice_number && value.counterparty_name) {
    const { data: twins, error: twinError } = await context.supabase
      .from("invoice_documents")
      .select("id")
      .eq("organization_id", context.organizationId)
      .eq("kind", value.kind as string)
      .eq("review_status", "approved")
      .ilike("invoice_number", String(value.invoice_number))
      .ilike("counterparty_name", String(value.counterparty_name))
      .neq("id", id)
      .limit(1);
    if (twinError) return { error: `تعذر فحص التكرار: ${twinError.message}` };

    const archiveView = value.kind === "sales" ? "sales_invoice_archive" : "purchase_invoice_archive";
    const { data: archived, error: archiveError } = await context.supabase
      .from(archiveView)
      .select("id")
      .eq("organization_id", context.organizationId)
      .ilike("invoice_number", String(value.invoice_number))
      .limit(1);
    if (archiveError) return { error: `تعذر فحص الأرشيف: ${archiveError.message}` };

    const found = twins?.[0]?.id ?? (archived?.length ? "archive" : null);
    if (found && !confirmDuplicate) {
      return {
        error: "يوجد فاتورة بنفس الرقم في الأرشيف. راجعها، ثم أكد الاعتماد إن كانت فاتورة مختلفة.",
        duplicateId: twins?.[0]?.id,
      };
    }
    duplicateOf = twins?.[0]?.id ?? null;
  }

  if (approve) {
    const { data: sourceDocument, error: sourceError } = await context.supabase
      .from("invoice_documents")
      .select("file_sha256, file_name")
      .eq("id", id)
      .eq("organization_id", context.organizationId)
      .maybeSingle();
    if (sourceError || !sourceDocument) return { error: "تعذر قراءة مرجع ملف الفاتورة قبل ترحيله." };

    const grandTotal = Number(value.grand_total ?? 0);
    const taxTotal = Number(value.tax_total ?? 0);
    const subtotal = Number(value.subtotal ?? Math.max(0, grandTotal - taxTotal));
    const common = {
      source_invoice_id: `pdf-${sourceDocument.file_sha256}`,
      invoice_number: String(value.invoice_number ?? ""),
      source_status: "approved_pdf",
      issue_date: String(value.issue_date ?? ""),
      due_date: String(value.due_date ?? ""),
      currency_code: String(value.currency_code ?? "SAR"),
      source_subtotal: subtotal,
      source_discount_total: 0,
      source_taxable_total: subtotal,
      source_tax_total: taxTotal,
      source_grand_total: grandTotal,
      source_paid_total: Number(value.paid_total ?? 0),
      notes: String(value.notes ?? ""),
      items: [],
      payments: [],
      attachments: [],
      source_raw: { import_method: "pdf_ai_review", document_id: id, file_sha256: sourceDocument.file_sha256 },
    };
    const rpcName = value.kind === "sales" ? "import_sales_invoice_batch" : "import_purchase_invoice_batch";
    const invoice = value.kind === "sales"
      ? [{ ...common, customer_name: String(value.counterparty_name ?? ""), customer_tax_number: String(value.counterparty_tax_number ?? "") }]
      : [{ ...common, supplier_name: String(value.counterparty_name ?? ""), supplier_tax_number: String(value.counterparty_tax_number ?? "") }];
    const { data: imported, error: importError } = await context.supabase.rpc(rpcName, {
      target_organization_id: context.organizationId,
      target_source: "other",
      target_file_name: String(sourceDocument.file_name).slice(0, 255),
      invoice_data: invoice,
    });
    if (importError) return { error: `تعذر ترحيل الفاتورة للحسابات: ${importError.message}` };
    const importResult = Array.isArray(imported) ? imported[0] : imported;
    if (!importResult || importResult.failed_count > 0 || importResult.imported_count + importResult.updated_count < 1) {
      return { error: "لم تُرحّل الفاتورة للحسابات. راجع بياناتها وحاول مجددًا." };
    }
  }

  const { data: saved, error } = await context.supabase
    .from("invoice_documents")
    .update({
      ...value,
      review_status: approve ? "approved" : "pending_review",
      duplicate_of: duplicateOf,
      reviewed_by: context.user.id,
      approved_at: approve ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id")
    .maybeSingle();
  if (error) return { error: `تعذر حفظ المراجعة: ${error.message}` };
  if (!saved) return { error: "الفاتورة غير موجودة أو لا تملك صلاحية تعديلها." };

  revalidatePath("/documents");
  revalidatePath(`/documents/${id}`);
  return { id, success: approve ? "تم اعتماد الفاتورة وترحيل إجماليها إلى سجل المبيعات أو المشتريات." : "تم حفظ المراجعة كمسودة." };
}
