"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import readXlsxFile from "read-excel-file/browser";
import {
  importSalesInvoiceBatch,
  type FormState,
} from "@/app/actions";
import {
  parseCsv,
  parseSalesInvoiceRows,
  type SalesImportCustomer,
  type SalesImportProduct,
  type SalesInvoiceImport,
} from "@/lib/sales/import-parser";
import { isDate } from "@/lib/sales/period";

const initialState: FormState = {};

type Props = {
  source: "daftra" | "other";
  customers: SalesImportCustomer[];
  products: SalesImportProduct[];
  currencyCode: string;
};

export function SalesImportWizard({
  source,
  customers,
  products,
  currencyCode,
}: Props) {
  const router = useRouter();
  const [fileName, setFileName] = useState("");
  const [invoices, setInvoices] = useState<SalesInvoiceImport[]>([]);
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [state, action, pending] = useActionState(
    importSalesInvoiceBatch,
    initialState,
  );

  const serializableInvoices = useMemo(
    () => invoices.map((invoice) => ({
        ...invoice,
        errors: [],
        source_rows: [],
      })),
    [invoices],
  );
  const invoiceJson = JSON.stringify(serializableInvoices);
  const invalidCount = invoices.filter((invoice) => invoice.errors.length > 0).length;
  const readyCount = invoices.length - invalidCount;

  useEffect(() => {
    if (state.batchId) router.push(`/sales/imports/${state.batchId}`);
  }, [router, state.batchId]);

  async function loadFile(file?: File) {
    if (!file) return;
    setFileError("");
    setInvoices([]);
    if (file.size > 700_000) {
      setFileError("حجم الملف يتجاوز الحد المسموح (700 كيلوبايت). قسّم الملف وحاول مرة أخرى.");
      return;
    }

    setReading(true);
    setFileName(file.name);
    try {
      const rows = file.name.toLowerCase().endsWith(".csv")
        ? parseCsv(await file.text())
        : (await readXlsxFile(file))[0]?.data ?? [];
      const parsed = parseSalesInvoiceRows(
        rows,
        customers,
        products,
        currencyCode,
        source,
      );
      setInvoices(parsed.map((invoice) => revalidateInvoice(invoice)));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "تعذرت قراءة الملف.");
    } finally {
      setReading(false);
    }
  }

  function updateInvoice(index: number, patch: Partial<SalesInvoiceImport>) {
    setInvoices((current) =>
      current.map((invoice, currentIndex) =>
        currentIndex === index
          ? revalidateInvoice({ ...invoice, ...patch })
          : invoice,
      ),
    );
  }

  function updateItem(
    invoiceIndex: number,
    itemIndex: number,
    patch: Partial<SalesInvoiceImport["items"][number]>,
  ) {
    const invoice = invoices[invoiceIndex];
    if (!invoice) return;
    updateInvoice(invoiceIndex, {
      items: invoice.items.map((item, currentIndex) =>
        currentIndex === itemIndex ? { ...item, ...patch } : item,
      ),
    });
  }

  const formAction = (formData: FormData) => {
    formData.set("source", source);
    formData.set("file_name", fileName);
    formData.set("invoices", invoiceJson);
    return action(formData);
  };

  return (
    <div className="sales-import-wizard">
      <section className="quote-editor-section sales-import-source">
        <div className="quote-section-heading">
          <span>1</span>
          <div>
            <h3>اختر الملف</h3>
            <p>
              {source === "daftra"
                ? "ارفع ملفًا رسميًا تم تصديره من دفترة. هذا القسم لا يتصل بواجهة دفترة ولا يعدّل بياناتها."
                : "ارفع ملف CSV أو Excel صادرًا من مصدر فواتيرك."}
            </p>
          </div>
        </div>
        <label className="sales-file-drop">
          <span className="sales-file-icon">↑</span>
          <strong>{reading ? "جارٍ قراءة الملف…" : fileName || "اختر ملف CSV أو XLSX"}</strong>
          <small>حد أقصى 700 كيلوبايت · حتى 500 فاتورة · صيغة Excel الحديثة XLSX</small>
          <input
            accept=".csv,.xlsx"
            disabled={reading || pending}
            onChange={(event) => void loadFile(event.target.files?.[0])}
            type="file"
          />
        </label>
        {fileError && <p className="quote-form-error" role="alert">{fileError}</p>}
      </section>

      {invoices.length > 0 && (
        <section className="quote-editor-section">
          <div className="quote-section-heading">
            <span>2</span>
            <div>
              <h3>المعاينة والتحقق</h3>
              <p>
                {invoices.length} فاتورة · {readyCount} صالحة · {invalidCount} تحتاج تصحيحًا
              </p>
            </div>
          </div>
          <p className="sales-import-idempotency">
            يمنع النظام تكرار الفاتورة باستخدام معرفها الأصلي في المصدر. إعادة
            استيراد المعرف نفسه تحدّث نسخة ARQO V وتسجّل ذلك في سجل المزامنة.
          </p>

          <div className="sales-import-preview">
            {invoices.map((invoice, index) => (
              <article className="sales-import-card" key={`${invoice.source_invoice_id}-${invoice.source_rows[0] ?? index}`}>
                <header className="sales-import-card-heading">
                  <div>
                    <strong>{invoice.invoice_number || "فاتورة بلا رقم"}</strong>
                    <span>صفوف المصدر: {invoice.source_rows.join("، ") || "—"}</span>
                  </div>
                  <span className={invoice.errors.length ? "sales-import-error-count" : "sales-import-ready-count"}>
                    {invoice.errors.length ? `${invoice.errors.length} خطأ` : "جاهزة"}
                  </span>
                </header>
                {invoice.errors.length > 0 && (
                  <ul className="sales-import-errors" role="alert">
                    {invoice.errors.map((error) => <li key={error}>{error}</li>)}
                  </ul>
                )}
                {invoice.header_conflicts.length > 0 && (
                  <div className="sales-import-conflicts">
                    <p>تختلف بعض بيانات رأس الفاتورة بين صفوفها المتكررة. راجع القيم أدناه واختر القيم الصحيحة من المصدر.</p>
                    <ul>{invoice.header_conflicts.map((conflict, conflictIndex) => <li key={`${conflict}-${conflictIndex}`}>{conflict}</li>)}</ul>
                    <label className="sales-import-confirm">
                      <input
                        checked={invoice.header_conflicts.length === 0}
                        onChange={(event) =>
                          updateInvoice(index, {
                            header_conflicts: event.target.checked
                              ? []
                              : invoice.header_conflicts,
                          })
                        }
                        type="checkbox"
                      />
                      راجعت القيم المعروضة وأكدت أنها الصحيحة حسب المصدر
                    </label>
                  </div>
                )}
                <div className="sales-import-fields">
                  <ImportField label="معرف الفاتورة الأصلي" value={invoice.source_invoice_id} onChange={(value) => updateInvoice(index, { source_invoice_id: value })} />
                  <ImportField label="رقم الفاتورة" value={invoice.invoice_number} onChange={(value) => updateInvoice(index, { invoice_number: value })} />
                  <ImportField label="اسم العميل" value={invoice.customer_name} onChange={(value) => updateInvoice(index, { customer_name: value })} />
                  <ImportField label="معرف العميل في المصدر" value={invoice.source_customer_id} onChange={(value) => updateInvoice(index, { source_customer_id: value })} />
                  <label>ربط العميل المسجل
                    <select value={invoice.customer_id} onChange={(event) => updateInvoice(index, { customer_id: event.target.value })}>
                      <option value="">غير مرتبط</option>
                      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                    </select>
                  </label>
                  <ImportField label="تاريخ الإصدار" type="date" value={invoice.issue_date} onChange={(value) => updateInvoice(index, { issue_date: value })} />
                  <ImportField label="تاريخ الاستحقاق" type="date" value={invoice.due_date} onChange={(value) => updateInvoice(index, { due_date: value })} />
                  <ImportField label="العملة" value={invoice.currency_code} onChange={(value) => updateInvoice(index, { currency_code: value.toUpperCase() })} />
                  <ImportField label="حالة المصدر" value={invoice.source_status} onChange={(value) => updateInvoice(index, { source_status: value })} />
                  <ImportField label="قبل الضريبة" numeric value={invoice.source_subtotal} onChange={(value) => updateInvoice(index, { source_subtotal: value })} />
                  <ImportField label="إجمالي الخصم" numeric value={invoice.source_discount_total} onChange={(value) => updateInvoice(index, { source_discount_total: value })} />
                  <ImportField label="الخاضع للضريبة" numeric value={invoice.source_taxable_total} onChange={(value) => updateInvoice(index, { source_taxable_total: value })} />
                  <ImportField label="إجمالي الضريبة" numeric value={invoice.source_tax_total} onChange={(value) => updateInvoice(index, { source_tax_total: value })} />
                  <ImportField label="الإجمالي النهائي" numeric value={invoice.source_grand_total} onChange={(value) => updateInvoice(index, { source_grand_total: value })} />
                  <ImportField label="المدفوع" numeric value={invoice.source_paid_total} onChange={(value) => updateInvoice(index, { source_paid_total: value })} />
                  <ImportField label="رابط المستند (HTTPS)" value={invoice.source_document_url} onChange={(value) => updateInvoice(index, { source_document_url: value })} />
                </div>
                {invoice.items.length > 0 && (
                  <details className="sales-import-items">
                    <summary>بنود الفاتورة ({invoice.items.length})</summary>
                    <div className="quote-table-scroll">
                      <table className="quote-table sales-import-items-table">
                        <thead><tr><th>اسم البند</th><th>المنتج المرتبط</th><th>SKU</th><th>الوحدة</th><th>الكمية</th><th>سعر الوحدة</th><th>الخصم</th><th>نوع الخصم</th><th>الضريبة %</th></tr></thead>
                        <tbody>{invoice.items.map((item, itemIndex) => (
                          <tr key={`${item.source_item_id}-${itemIndex}`}>
                            <td><input value={item.name} onChange={(event) => updateItem(index, itemIndex, { name: event.target.value })} /></td>
                            <td><select value={item.product_id} onChange={(event) => updateItem(index, itemIndex, { product_id: event.target.value })}><option value="">غير مرتبط</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name_ar}</option>)}</select></td>
                            <td><input value={item.sku} onChange={(event) => updateItem(index, itemIndex, { sku: event.target.value })} /></td>
                            <td><input value={item.unit} onChange={(event) => updateItem(index, itemIndex, { unit: event.target.value })} /></td>
                            <td><input inputMode="decimal" value={item.quantity} onChange={(event) => updateItem(index, itemIndex, { quantity: itemValue(event.target.value) })} /></td>
                            <td><input inputMode="decimal" value={item.unit_price} onChange={(event) => updateItem(index, itemIndex, { unit_price: itemValue(event.target.value) })} /></td>
                            <td><input inputMode="decimal" value={item.discount_value} onChange={(event) => updateItem(index, itemIndex, { discount_value: itemValue(event.target.value) })} /></td>
                            <td><select value={item.discount_type} onChange={(event) => updateItem(index, itemIndex, { discount_type: event.target.value as "fixed" | "percent" })}><option value="fixed">مبلغ</option><option value="percent">نسبة</option></select></td>
                            <td><input inputMode="decimal" value={item.tax_rate} onChange={(event) => updateItem(index, itemIndex, { tax_rate: itemValue(event.target.value) })} /></td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </details>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {invoices.length > 0 && (
        <form action={formAction} className="sales-import-commit">
          <input name="source" type="hidden" value={source} />
          <input name="file_name" type="hidden" value={fileName} />
          <input name="invoices" type="hidden" value={invoiceJson} />
          {state.error && <p className="quote-form-error" role="alert">{state.error}</p>}
          <button
            className="button button-primary"
            disabled={pending || reading || invalidCount > 0 || !fileName}
            type="submit"
          >
            {pending ? "جارٍ استيراد الفواتير…" : `اعتماد استيراد ${invoices.length} فاتورة`}
          </button>
        </form>
      )}
    </div>
  );
}

function ImportField({
  label,
  value,
  onChange,
  numeric = false,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
  type?: "text" | "date";
}) {
  return (
    <label>{label}
      <input
        inputMode={numeric ? "decimal" : undefined}
        type={type}
        value={value}
        onChange={(event) => onChange(numeric ? itemValue(event.target.value) : event.target.value)}
      />
    </label>
  );
}

function itemValue(value: string) {
  return value
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".");
}

function revalidateInvoice(invoice: SalesInvoiceImport): SalesInvoiceImport {
  const errors: string[] = [];
  if (!invoice.source_invoice_id.trim()) errors.push("معرف الفاتورة الأصلي مطلوب لمنع التكرار.");
  if (invoice.source_invoice_id.length > 180) errors.push("معرف الفاتورة يتجاوز الحد المسموح.");
  if (!invoice.invoice_number.trim()) errors.push("رقم الفاتورة مطلوب.");
  if (!invoice.customer_name.trim()) errors.push("اسم العميل مطلوب.");
  if (invoice.customer_name.length > 180) errors.push("اسم العميل يتجاوز الحد المسموح.");
  if (!isDate(invoice.issue_date)) errors.push("تاريخ الإصدار غير صالح.");
  if (invoice.due_date && !isDate(invoice.due_date)) errors.push("تاريخ الاستحقاق غير صالح.");
  if (!/^[A-Z]{3}$/.test(invoice.currency_code)) errors.push("رمز العملة غير صالح.");
  for (const [label, value] of [
    ["المجموع قبل الضريبة", invoice.source_subtotal],
    ["إجمالي الخصم", invoice.source_discount_total],
    ["المبلغ الخاضع للضريبة", invoice.source_taxable_total],
    ["إجمالي الضريبة", invoice.source_tax_total],
    ["الإجمالي النهائي", invoice.source_grand_total],
    ["المبلغ المدفوع", invoice.source_paid_total],
  ]) {
    if (!validAmount(value)) errors.push(`${label} غير صالح.`);
  }
  if (invoice.source_document_url && !validHttps(invoice.source_document_url)) {
    errors.push("رابط المستند يجب أن يبدأ بـ HTTPS.");
  }
  if (invoice.items.length > 500) errors.push("عدد بنود الفاتورة يتجاوز الحد المسموح.");
  for (const [index, item] of invoice.items.entries()) {
    if (!item.name.trim() || item.name.length > 180) errors.push(`اسم البند ${index + 1} غير صالح.`);
    if (!item.unit.trim() || item.unit.length > 40) errors.push(`وحدة البند ${index + 1} غير صالحة.`);
    if (!validAmount(item.quantity) || Number(item.quantity) <= 0) errors.push(`كمية البند ${index + 1} غير صالحة.`);
    if (!validAmount(item.unit_price)) errors.push(`سعر البند ${index + 1} غير صالح.`);
    if (!validAmount(item.discount_value)) errors.push(`خصم البند ${index + 1} غير صالح.`);
    if (!validAmount(item.tax_rate) || Number(item.tax_rate) > 100) errors.push(`ضريبة البند ${index + 1} غير صالحة.`);
  }
  for (const payment of invoice.payments) {
    if (!validAmount(payment.amount) || Number(payment.amount) <= 0) errors.push("مبلغ إحدى الدفعات غير صالح.");
    if (payment.payment_date && !isDate(payment.payment_date)) errors.push("تاريخ إحدى الدفعات غير صالح.");
  }
  if (invoice.payments.length > 100) errors.push("عدد الدفعات يتجاوز الحد المسموح.");
  return {
    ...invoice,
    errors: [...new Set(errors)],
  };
}

function validAmount(value: string) {
  return /^\d{1,14}(?:\.\d{1,4})?$/.test(value);
}

function validHttps(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
