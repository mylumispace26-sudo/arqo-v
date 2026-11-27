import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";

export type InvoiceDocumentRow = {
  id: string;
  kind: "sales" | "purchase";
  review_status: "pending_review" | "approved";
  file_path: string;
  file_name: string;
  invoice_number: string | null;
  issue_date: string | null;
  due_date: string | null;
  counterparty_name: string | null;
  counterparty_tax_number: string | null;
  counterparty_commercial_registration: string | null;
  currency_code: string;
  subtotal: string | number | null;
  tax_total: string | number | null;
  grand_total: string | number | null;
  paid_total: string | number;
  outstanding_total: string | number;
  payment_status: string | null;
  notes: string | null;
  extraction_source: "manual" | "ai";
  extracted_data: Record<string, unknown>;
  duplicate_of: string | null;
  created_at: string;
  approved_at: string | null;
};

export type ArchivedInvoicePdfRow = {
  id: string;
  file_name: string;
  created_at: string;
  signed_url: string;
};

const columns =
  "id, kind, review_status, file_path, file_name, invoice_number, issue_date, due_date, counterparty_name, counterparty_tax_number, counterparty_commercial_registration, currency_code, subtotal, tax_total, grand_total, paid_total, outstanding_total, payment_status, notes, extraction_source, extracted_data, duplicate_of, created_at, approved_at";

export async function listArchivedInvoicePdfs(
  context: Awaited<ReturnType<typeof getQuoteWorkspace>>,
  kind: "sales" | "purchase",
  invoiceId: string,
) {
  const invoiceColumn = kind === "sales" ? "sales_invoice_id" : "purchase_invoice_id";
  const { data, error } = await context.supabase
    .from("invoice_archive_pdf_attachments")
    .select("id, file_path, file_name, created_at")
    .eq("organization_id", context.organizationId)
    .eq(invoiceColumn, invoiceId)
    .order("created_at", { ascending: false });

  if (error && isQuotesSchemaMissing(error)) {
    return { schemaMissing: true as const, attachments: [] as ArchivedInvoicePdfRow[] };
  }
  if (error) throw new Error(`تعذر تحميل ملفات PDF المرفقة: ${error.message}`);

  const attachments = await Promise.all(
    (data ?? []).map(async (attachment) => {
      const { data: signed, error: signedError } = await context.supabase.storage
        .from("invoice-documents")
        .createSignedUrl(attachment.file_path, 3600);
      if (signedError || !signed) {
        throw new Error(`تعذر إنشاء رابط ملف ${attachment.file_name}: ${signedError?.message ?? "الرابط غير متاح"}`);
      }
      return {
        id: attachment.id,
        file_name: attachment.file_name,
        created_at: attachment.created_at,
        signed_url: signed.signedUrl,
      };
    }),
  );
  return { schemaMissing: false as const, attachments };
}

export async function listInvoiceDocuments(filters: {
  query: string;
  kind?: "sales" | "purchase";
  status?: "pending_review" | "approved";
  from?: string;
  to?: string;
  minAmount?: string;
  maxAmount?: string;
}) {
  const context = await getQuoteWorkspace();
  let request = context.supabase
    .from("invoice_documents")
    .select(columns)
    .eq("organization_id", context.organizationId)
    .order("issue_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(1000);

  // نزيل الرموز التي لها معنى في فلاتر PostgREST حتى لا يتغير شكل الاستعلام.
  const safe = filters.query.replace(/[,()%*\\]/g, " ").trim().slice(0, 100);
  if (safe) {
    request = request.or(`invoice_number.ilike.%${safe}%,counterparty_name.ilike.%${safe}%`);
  }
  if (filters.kind) request = request.eq("kind", filters.kind);
  if (filters.status) request = request.eq("review_status", filters.status);
  if (filters.from) request = request.gte("issue_date", filters.from);
  if (filters.to) request = request.lte("issue_date", filters.to);
  if (filters.minAmount) request = request.gte("grand_total", filters.minAmount);
  if (filters.maxAmount) request = request.lte("grand_total", filters.maxAmount);

  const { data, error } = await request;
  if (error && isQuotesSchemaMissing(error)) {
    return { ...context, schemaMissing: true as const, documents: [] as InvoiceDocumentRow[] };
  }
  if (error) throw new Error(`تعذر تحميل الأرشيف: ${error.message}`);
  return { ...context, schemaMissing: false as const, documents: (data ?? []) as InvoiceDocumentRow[] };
}

export async function getInvoiceDocument(id: string) {
  const context = await getQuoteWorkspace();
  const { data, error } = await context.supabase
    .from("invoice_documents")
    .select(columns)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) {
    return { ...context, schemaMissing: true as const, document: null, pdfUrl: null };
  }
  if (error) throw new Error(`تعذر تحميل الفاتورة: ${error.message}`);
  if (!data) return { ...context, schemaMissing: false as const, document: null, pdfUrl: null };

  const document = data as InvoiceDocumentRow;
  // الرابط الموقّت للملف الأصلي؛ لا يُحفظ في قاعدة البيانات.
  const { data: signed } = await context.supabase.storage
    .from("invoice-documents")
    .createSignedUrl(document.file_path, 3600);
  return { ...context, schemaMissing: false as const, document, pdfUrl: signed?.signedUrl ?? null };
}
