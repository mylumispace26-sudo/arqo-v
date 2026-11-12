"use client";

import { useState } from "react";
import writeXlsxFile from "write-excel-file/browser";
import type { SalesInvoiceRow } from "@/lib/sales/server";

export function SalesInvoiceExport({
  invoices,
}: {
  invoices: SalesInvoiceRow[];
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function exportInvoices() {
    setPending(true);
    setError("");
    try {
      const rows = [
        [
          "رقم الفاتورة",
          "معرف المصدر",
          "العميل",
          "تاريخ الإصدار",
          "تاريخ الاستحقاق",
          "المجموع قبل الضريبة",
          "الضريبة",
          "الإجمالي",
          "المدفوع",
          "المتبقي",
          "الحالة",
          "المصدر",
          "رابط المستند",
        ],
        ...invoices.map((invoice) => [
          invoice.invoice_number,
          invoice.source_invoice_id,
          invoice.customer_snapshot?.name ?? "",
          invoice.issue_date,
          invoice.due_date ?? "",
          String(invoice.source_subtotal),
          String(invoice.source_tax_total),
          String(invoice.source_grand_total),
          String(invoice.source_paid_total),
          String(invoice.outstanding_total),
          invoice.derived_status,
          invoice.source === "daftra" ? "Daftra" : "ملف مستورد",
          invoice.source_document_url ?? "",
        ]),
      ];
      const workbook = writeXlsxFile(rows, {
        sheet: "فواتير المبيعات",
        rightToLeft: true,
        columns: [
          { width: 18 }, { width: 22 }, { width: 28 }, { width: 15 },
          { width: 15 }, { width: 20 }, { width: 15 }, { width: 18 },
          { width: 15 }, { width: 15 }, { width: 18 }, { width: 16 },
          { width: 40 },
        ],
      });
      await workbook.toFile("ARQO-V-sales-invoices.xlsx");
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? `تعذر تصدير Excel: ${exportError.message}`
          : "تعذر تصدير ملف Excel.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="sales-export-wrap">
      <button
        className="button sales-export-button"
        disabled={pending || invoices.length === 0}
        onClick={() => void exportInvoices()}
        type="button"
      >
        {pending ? "جارٍ إعداد Excel…" : "تصدير Excel"}
      </button>
      {error && <span className="quote-action-error" role="alert">{error}</span>}
    </span>
  );
}
