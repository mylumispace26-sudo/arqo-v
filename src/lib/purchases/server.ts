import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { listArchivedInvoicePdfs } from "@/lib/documents/server";

export type PurchaseInvoiceRow = {
  id: string;
  source: "daftra" | "other";
  source_invoice_id: string;
  invoice_number: string;
  source_status: string;
  derived_status: string;
  issue_date: string;
  due_date: string | null;
  currency_code: string;
  supplier_id: string | null;
  supplier_snapshot: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    tax_number?: string | null;
  };
  source_subtotal: string | number;
  source_discount_total: string | number;
  source_taxable_total: string | number;
  source_tax_total: string | number;
  source_grand_total: string | number;
  source_paid_total: string | number;
  outstanding_total: string | number;
  notes: string | null;
  source_document_url: string | null;
  last_import_batch_id: string;
  imported_at: string;
  source_updated_at: string | null;
};

export type PurchaseStats = {
  invoice_count: number;
  purchase_total: string | number;
  paid_count: number;
  unpaid_count: number;
  partially_paid_count: number;
  overdue_count: number;
  outstanding_total: string | number;
  paid_total: string | number;
};

export type PurchaseSort = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";

const invoiceColumns =
  "id, source, source_invoice_id, invoice_number, source_status, derived_status, issue_date, due_date, currency_code, supplier_id, supplier_snapshot, source_subtotal, source_discount_total, source_taxable_total, source_tax_total, source_grand_total, source_paid_total, outstanding_total, notes, source_document_url, last_import_batch_id, imported_at, source_updated_at";

export async function getPurchaseInvoiceList({
  periodStart,
  periodEnd,
  supplierId,
  sort,
}: {
  periodStart: string;
  periodEnd: string;
  supplierId?: string;
  sort: PurchaseSort;
}) {
  const context = await getQuoteWorkspace();
  const order =
    sort === "amount_desc"
      ? { column: "source_grand_total", ascending: false }
      : sort === "amount_asc"
        ? { column: "source_grand_total", ascending: true }
        : { column: "issue_date", ascending: sort === "date_asc" };

  const [invoiceResult, supplierResult, batchResult, statsResult] = await Promise.all([
    (() => {
      let query = context.supabase
        .from("purchase_invoice_archive")
        .select(invoiceColumns)
        .eq("organization_id", context.organizationId)
        .gte("issue_date", periodStart)
        .lte("issue_date", periodEnd)
        .order(order.column, { ascending: order.ascending })
        .limit(1000);
      if (supplierId) query = query.eq("supplier_id", supplierId);
      return query;
    })(),
    context.supabase
      .from("suppliers")
      .select("id, name")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(1000),
    context.supabase
      .from("purchase_import_batches")
      .select("id, source, file_name, status, total_rows, imported_rows, updated_rows, failed_rows, started_at")
      .eq("organization_id", context.organizationId)
      .order("started_at", { ascending: false })
      .limit(10),
    context.supabase.rpc("get_purchase_invoice_stats", {
      target_organization_id: context.organizationId,
      period_start: periodStart,
      period_end: periodEnd,
    }),
  ]);

  const results = [invoiceResult, supplierResult, batchResult, statsResult];
  if (results.some((result) => result.error && isQuotesSchemaMissing(result.error))) {
    return {
      ...context,
      schemaMissing: true as const,
      invoices: [] as PurchaseInvoiceRow[],
      suppliers: [] as { id: string; name: string }[],
      batches: [],
      stats: emptyStats(),
    };
  }
  for (const [label, result] of [
    ["الفواتير", invoiceResult],
    ["الموردين", supplierResult],
    ["سجل الاستيراد", batchResult],
    ["الإحصائيات", statsResult],
  ] as const) {
    if (result.error) throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
  }

  const statsRow = Array.isArray(statsResult.data) ? statsResult.data[0] : statsResult.data;
  return {
    ...context,
    schemaMissing: false as const,
    invoices: (invoiceResult.data ?? []) as PurchaseInvoiceRow[],
    suppliers: supplierResult.data ?? [],
    batches: batchResult.data ?? [],
    stats: (statsRow ?? emptyStats()) as PurchaseStats,
  };
}

export async function getPurchaseInvoiceDetails(invoiceId: string) {
  const context = await getQuoteWorkspace();
  const { data: invoice, error } = await context.supabase
    .from("purchase_invoice_archive")
    .select(`${invoiceColumns}, source_raw`)
    .eq("id", invoiceId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) {
    return { ...emptyInvoiceDetails(context), schemaMissing: true as const };
  }
  if (error) throw new Error(`تعذر تحميل فاتورة المشتريات: ${error.message}`);
  if (!invoice) return { ...emptyInvoiceDetails(context), schemaMissing: false as const };

  const [itemsResult, paymentsResult, attachmentsResult, eventsResult, batchResult, pdfAttachments] =
    await Promise.all([
      context.supabase
        .from("purchase_invoice_items")
        .select("*")
        .eq("invoice_id", invoiceId)
        .eq("organization_id", context.organizationId)
        .order("position"),
      context.supabase
        .from("purchase_invoice_payments")
        .select("*")
        .eq("invoice_id", invoiceId)
        .eq("organization_id", context.organizationId)
        .order("payment_date", { ascending: false }),
      context.supabase
        .from("purchase_invoice_attachments")
        .select("*")
        .eq("invoice_id", invoiceId)
        .eq("organization_id", context.organizationId),
      context.supabase
        .from("purchase_invoice_events")
        .select("id, event_type, details, created_at, import_batch_id")
        .eq("invoice_id", invoiceId)
        .eq("organization_id", context.organizationId)
        .order("created_at", { ascending: false })
        .limit(100),
      context.supabase
        .from("purchase_import_batches")
        .select("id, source, file_name, status, started_at, completed_at")
        .eq("id", invoice.last_import_batch_id)
        .eq("organization_id", context.organizationId)
        .maybeSingle(),
      listArchivedInvoicePdfs(context, "purchase", invoiceId),
    ]);
  for (const [label, result] of [
    ["بنود الفاتورة", itemsResult],
    ["الدفعات", paymentsResult],
    ["المرفقات", attachmentsResult],
    ["سجل الفاتورة", eventsResult],
    ["دفعة الاستيراد", batchResult],
  ] as const) {
    if (result.error) throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
  }

  return {
    ...context,
    schemaMissing: false as const,
    invoice: invoice as PurchaseInvoiceRow & { source_raw: Record<string, string> },
    items: itemsResult.data ?? [],
    payments: paymentsResult.data ?? [],
    attachments: attachmentsResult.data ?? [],
    events: eventsResult.data ?? [],
    batch: batchResult.data,
    pdfAttachments: pdfAttachments.attachments,
    pdfAttachmentsSchemaMissing: pdfAttachments.schemaMissing,
  };
}

// ملف المورد: بياناته الحالية وسجل فواتيره المستوردة كما وردت من دفترة.
export async function getSupplierFile(supplierId: string) {
  const context = await getQuoteWorkspace();
  const { data: supplier, error: supplierError } = await context.supabase
    .from("suppliers")
    .select("id, name, email, phone, tax_number, address, created_at")
    .eq("id", supplierId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (supplierError && isQuotesSchemaMissing(supplierError)) {
    return { ...emptySupplierFile(context), schemaMissing: true as const };
  }
  if (supplierError) throw new Error(`تعذر تحميل ملف المورد: ${supplierError.message}`);
  if (!supplier) return { ...emptySupplierFile(context), schemaMissing: false as const };

  const { data: invoices, error: invoiceError } = await context.supabase
    .from("purchase_invoice_archive")
    .select(invoiceColumns)
    .eq("supplier_id", supplierId)
    .eq("organization_id", context.organizationId)
    .order("issue_date", { ascending: false })
    .limit(1000);
  if (invoiceError) throw new Error(`تعذر تحميل فواتير المورد: ${invoiceError.message}`);

  const rows = (invoices ?? []) as PurchaseInvoiceRow[];
  const totals = rows.reduce(
    (sum, invoice) => ({
      purchases: sum.purchases + Number(invoice.source_grand_total),
      outstanding: sum.outstanding + Number(invoice.outstanding_total),
      paid: sum.paid + Number(invoice.source_paid_total),
    }),
    { purchases: 0, outstanding: 0, paid: 0 },
  );

  return {
    ...context,
    schemaMissing: false as const,
    supplier,
    invoices: rows,
    totals,
  };
}

// نفس شكل النتيجة الناجحة حتى تعمل الصفحات مع كل الحالات دون تحويلات إضافية.
function emptyInvoiceDetails<T extends object>(context: T) {
  return {
    ...context,
    invoice: null,
    items: [] as never[],
    payments: [] as never[],
    attachments: [] as never[],
    events: [] as never[],
    batch: null,
  };
}

function emptySupplierFile<T extends object>(context: T) {
  return {
    ...context,
    supplier: null,
    invoices: [] as never[],
    totals: { purchases: 0, outstanding: 0, paid: 0 },
  };
}

function emptyStats(): PurchaseStats {
  return {
    invoice_count: 0,
    purchase_total: 0,
    paid_count: 0,
    unpaid_count: 0,
    partially_paid_count: 0,
    overdue_count: 0,
    outstanding_total: 0,
    paid_total: 0,
  };
}
