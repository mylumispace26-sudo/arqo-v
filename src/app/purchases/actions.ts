"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import type { PurchaseInvoiceImport } from "@/lib/purchases/import-parser";

export type PurchaseImportState = {
  error?: string;
  batchId?: string;
  importedCount?: number;
  updatedCount?: number;
  failedCount?: number;
};

export async function importPurchaseInvoiceBatch(
  fileName: string,
  invoices: PurchaseInvoiceImport[],
): Promise<PurchaseImportState> {
  const context = await getQuoteWorkspace();

  if (!isPurchaseInvoiceImportArray(invoices)) {
    return { error: "بيانات الملف غير مكتملة. أعد تحميل الملف وراجع المعاينة." };
  }

  const { data, error } = await context.supabase.rpc("import_purchase_invoice_batch", {
    target_organization_id: context.organizationId,
    target_source: "other",
    target_file_name: fileName,
    invoice_data: invoices,
  });

  if (error) {
    return { error: purchaseImportError(error.message) };
  }

  const result = Array.isArray(data) ? data[0] : data;
  revalidatePath("/purchases");

  return {
    batchId: result?.batch_id,
    importedCount: result?.imported_count ?? 0,
    updatedCount: result?.updated_count ?? 0,
    failedCount: result?.failed_count ?? 0,
  };
}

function isPurchaseInvoiceImportArray(value: unknown): value is PurchaseInvoiceImport[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 500 &&
    value.every(
      (invoice) =>
        invoice &&
        typeof invoice.source_invoice_id === "string" &&
        typeof invoice.invoice_number === "string" &&
        typeof invoice.supplier_name === "string" &&
        typeof invoice.issue_date === "string" &&
        Array.isArray(invoice.items) &&
        invoice.items.length <= 500,
    )
  );
}

function purchaseImportError(message: string) {
  if (message.includes("Insufficient permission")) {
    return "لا تملك صلاحية استيراد فواتير المشتريات في هذه الشركة.";
  }
  if (message.includes("Invalid import batch")) {
    return "ملف الاستيراد لا يحتوي على فواتير صالحة للحفظ.";
  }
  return `تعذر حفظ الاستيراد: ${message}`;
}
