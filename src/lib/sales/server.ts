import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { listArchivedInvoicePdfs } from "@/lib/documents/server";

export type SalesInvoiceRow = {
  id: string;
  source: "daftra" | "other";
  source_invoice_id: string;
  invoice_number: string;
  source_status: string;
  derived_status: string;
  issue_date: string;
  due_date: string | null;
  currency_code: string;
  customer_id: string | null;
  customer_snapshot: {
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

export type SalesStats = {
  invoice_count: number;
  sales_total: string | number;
  paid_count: number;
  unpaid_count: number;
  partially_paid_count: number;
  overdue_count: number;
  outstanding_total: string | number;
  collected_total: string | number;
};

export async function getSalesInvoiceContext() {
  return getQuoteWorkspace();
}

export async function getSalesInvoiceList({
  periodStart,
  periodEnd,
  customerId,
  sort,
}: {
  periodStart: string;
  periodEnd: string;
  customerId?: string;
  sort: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
}) {
  const context = await getQuoteWorkspace();
  const order =
    sort === "amount_desc"
      ? { column: "source_grand_total", ascending: false }
      : sort === "amount_asc"
        ? { column: "source_grand_total", ascending: true }
        : { column: "issue_date", ascending: sort === "date_asc" };
  const [invoiceResult, customerResult, batchResult, statsResult] =
    await Promise.all([
      (() => {
        let query = context.supabase
          .from("sales_invoice_archive")
          .select(
            "id, source, source_invoice_id, invoice_number, source_status, derived_status, issue_date, due_date, currency_code, customer_id, customer_snapshot, source_subtotal, source_discount_total, source_taxable_total, source_tax_total, source_grand_total, source_paid_total, outstanding_total, notes, source_document_url, last_import_batch_id, imported_at, source_updated_at",
          )
          .eq("organization_id", context.organizationId)
          .gte("issue_date", periodStart)
          .lte("issue_date", periodEnd)
          .order(order.column, { ascending: order.ascending })
          .limit(1000);
        if (customerId) query = query.eq("customer_id", customerId);
        return query;
      })(),
      context.supabase
        .from("customers")
        .select("id, name, email, phone")
        .eq("organization_id", context.organizationId)
        .order("name")
        .limit(1000),
      context.supabase
        .from("sales_import_batches")
        .select("id, source, file_name, status, total_rows, imported_rows, updated_rows, failed_rows, started_at")
        .eq("organization_id", context.organizationId)
        .order("started_at", { ascending: false })
        .limit(10),
      context.supabase.rpc("get_sales_invoice_stats", {
        target_organization_id: context.organizationId,
        period_start: periodStart,
        period_end: periodEnd,
      }),
    ]);

  const schemaMissing = [invoiceResult, customerResult, batchResult, statsResult].some(
    (result) => result.error && isQuotesSchemaMissing(result.error),
  );
  if (schemaMissing) {
    return {
      ...context,
      schemaMissing: true as const,
      invoices: [] as SalesInvoiceRow[],
      customers: [],
      batches: [],
      stats: emptyStats(),
    };
  }
  for (const [label, result] of [
    ["الفواتير", invoiceResult],
    ["العملاء", customerResult],
    ["سجل الاستيراد", batchResult],
    ["الإحصائيات", statsResult],
  ] as const) {
    if (result.error) {
      throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
    }
  }

  const statsRow = Array.isArray(statsResult.data)
    ? statsResult.data[0]
    : statsResult.data;
  return {
    ...context,
    schemaMissing: false as const,
    invoices: (invoiceResult.data ?? []) as SalesInvoiceRow[],
    customers: customerResult.data ?? [],
    batches: batchResult.data ?? [],
    stats: (statsRow ?? emptyStats()) as SalesStats,
  };
}

export async function getSalesInvoiceDetails(invoiceId: string) {
  const context = await getQuoteWorkspace();
  const { data: invoice, error } = await context.supabase
    .from("sales_invoice_archive")
    .select("*")
    .eq("id", invoiceId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) {
    return { ...context, schemaMissing: true as const };
  }
  if (error) throw new Error(`تعذر تحميل فاتورة المبيعات: ${error.message}`);
  if (!invoice) return { ...context, schemaMissing: false as const, invoice: null };

  const [
    itemsResult,
    paymentsResult,
    attachmentsResult,
    eventsResult,
    batchResult,
    pdfAttachments,
  ] = await Promise.all([
    context.supabase
      .from("sales_invoice_items")
      .select("*")
      .eq("invoice_id", invoiceId)
      .eq("organization_id", context.organizationId)
      .order("position"),
    context.supabase
      .from("sales_invoice_payments")
      .select("*")
      .eq("invoice_id", invoiceId)
      .eq("organization_id", context.organizationId)
      .order("payment_date", { ascending: false }),
    context.supabase
      .from("sales_invoice_attachments")
      .select("*")
      .eq("invoice_id", invoiceId)
      .eq("organization_id", context.organizationId),
    context.supabase
      .from("sales_invoice_events")
      .select("id, event_type, details, created_at, import_batch_id")
      .eq("invoice_id", invoiceId)
      .eq("organization_id", context.organizationId)
      .order("created_at", { ascending: false })
      .limit(100),
    context.supabase
      .from("sales_import_batches")
      .select("id, source, file_name, status, started_at, completed_at")
      .eq("id", invoice.last_import_batch_id)
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
    listArchivedInvoicePdfs(context, "sales", invoiceId),
  ]);
  for (const [label, result] of [
    ["بنود الفاتورة", itemsResult],
    ["الدفعات", paymentsResult],
    ["المرفقات", attachmentsResult],
    ["سجل الفاتورة", eventsResult],
    ["دفعة الاستيراد", batchResult],
  ] as const) {
    if (result.error) {
      throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
    }
  }

  return {
    ...context,
    schemaMissing: false as const,
    invoice: invoice as SalesInvoiceRow,
    items: itemsResult.data ?? [],
    payments: paymentsResult.data ?? [],
    attachments: attachmentsResult.data ?? [],
    events: eventsResult.data ?? [],
    batch: batchResult.data,
    pdfAttachments: pdfAttachments.attachments,
    pdfAttachmentsSchemaMissing: pdfAttachments.schemaMissing,
  };
}

function emptyStats(): SalesStats {
  return {
    invoice_count: 0,
    sales_total: 0,
    paid_count: 0,
    unpaid_count: 0,
    partially_paid_count: 0,
    overdue_count: 0,
    outstanding_total: 0,
    collected_total: 0,
  };
}
