"use client";

import Link from "next/link";
import readXlsxFile from "read-excel-file/browser";
import { useMemo, useState } from "react";
import { importPurchaseInvoiceBatch, type PurchaseImportState } from "@/app/purchases/actions";
import { parseCsv } from "@/lib/sales/import-parser";
import {
  parsePurchaseInvoiceRows,
  type PurchaseImportIssue,
  type PurchaseInvoiceImport,
} from "@/lib/purchases/import-parser";

// خلايا Excel قد تكون أرقامًا أو تواريخ؛ نحوّلها إلى نص كما تُقرأ في ملف CSV.
function cellText(value: unknown): string {
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return value == null ? "" : String(value);
}

export function PurchaseImportWizard() {
  const [fileName, setFileName] = useState("");
  const [invoices, setInvoices] = useState<PurchaseInvoiceImport[]>([]);
  const [issues, setIssues] = useState<PurchaseImportIssue[]>([]);
  const [fileError, setFileError] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PurchaseImportState | null>(null);

  const itemCount = useMemo(
    () => invoices.reduce((total, invoice) => total + invoice.items.length, 0),
    [invoices],
  );

  async function handleFile(file: File | undefined) {
    setResult(null);
    setFileError("");
    setInvoices([]);
    setIssues([]);
    if (!file) return;
    const isCsv = file.name.toLowerCase().endsWith(".csv");
    const isXlsx = file.name.toLowerCase().endsWith(".xlsx");
    if (!isCsv && !isXlsx) {
      setFileName("");
      setFileError("الملفات المدعومة: CSV أو XLSX من دفترة.");
      return;
    }

    try {
      const rows = isCsv
        ? parseCsv(await file.text())
        : ((await readXlsxFile(file))[0]?.data ?? []).map((row) => row.map(cellText));
      const parsed = parsePurchaseInvoiceRows(rows);
      setFileName(file.name);
      setInvoices(parsed.invoices);
      setIssues(parsed.issues);
      if (!parsed.invoices.length && !parsed.issues.length) {
        setFileError("لم نجد فواتير في الملف.");
      }
    } catch (error) {
      setFileName("");
      setFileError(error instanceof Error ? error.message : "تعذر قراءة الملف.");
    }
  }

  async function confirmImport() {
    setPending(true);
    setResult(null);
    const outcome = await importPurchaseInvoiceBatch(fileName, invoices);
    setPending(false);
    setResult(outcome);
    if (!outcome.error) {
      setInvoices([]);
      setIssues([]);
    }
  }

  return (
    <div className="purchase-import">
      <section className="quote-table-panel purchase-import-step">
        <header className="sales-table-heading">
          <div>
            <h3>1. اختر ملف الفواتير</h3>
            <span>ملف CSV رسمي صادر من دفترة. تُعرض المعاينة قبل الحفظ، ولا يُحفظ شيء قبل تأكيدك.</span>
          </div>
        </header>
        <label className="purchase-file-picker">
          <input
            accept=".csv,.xlsx"
            onChange={(event) => handleFile(event.target.files?.[0])}
            type="file"
          />
          <span>{fileName || "اختر ملف CSV"}</span>
        </label>
        {fileError && <p className="form-message error">{fileError}</p>}
      </section>

      {invoices.length > 0 && (
        <section className="quote-table-panel purchase-import-step">
          <header className="sales-table-heading">
            <div>
              <h3>2. معاينة قبل الاعتماد</h3>
              <span>
                {invoices.length} فاتورة · {itemCount} بند
                {issues.length ? ` · ${issues.length} صف يحتاج مراجعة` : ""}
              </span>
            </div>
          </header>
          <div className="quote-table-scroll">
            <table className="quote-table">
              <thead>
                <tr>
                  <th>رقم الفاتورة</th><th>المورد</th><th>التاريخ</th><th>البنود</th>
                  <th>الإجمالي</th><th>المدفوع</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.source_invoice_id}>
                    <td>{invoice.invoice_number}<small>مرجع: {invoice.source_invoice_id}</small></td>
                    <td>{invoice.supplier_name}</td>
                    <td>{invoice.issue_date}</td>
                    <td>{invoice.items.length}</td>
                    <td>{invoice.source_grand_total} {invoice.currency_code}</td>
                    <td>{invoice.source_paid_total} {invoice.currency_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {issues.length > 0 && (
            <ul className="purchase-issue-list" aria-label="صفوف تحتاج مراجعة">
              {issues.slice(0, 20).map((issue) => (
                <li key={`${issue.row}-${issue.message}`}>
                  <span>الصف {issue.row}</span> {issue.message}
                </li>
              ))}
              {issues.length > 20 && <li>وصفوف أخرى: {issues.length - 20}</li>}
            </ul>
          )}

          <div className="purchase-import-actions">
            <button
              className="button button-primary"
              disabled={pending}
              onClick={confirmImport}
              type="button"
            >
              {pending ? "جارٍ الحفظ..." : "تأكيد الاستيراد"}
            </button>
          </div>
        </section>
      )}

      {result?.error && <p className="form-message error">{result.error}</p>}
      {result && !result.error && (
        <section className="quote-table-panel purchase-import-step">
          <p className="form-message success">
            تم الاستيراد: {result.importedCount ?? 0} جديدة · {result.updatedCount ?? 0} محدّثة ·{" "}
            {result.failedCount ?? 0} فشلت.
          </p>
          <Link className="button" href="/purchases">عرض الفواتير</Link>
        </section>
      )}
    </div>
  );
}
