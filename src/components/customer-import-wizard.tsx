"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import readXlsxFile from "read-excel-file/browser";
import { importCustomers, type CustomerImportState } from "@/app/customers/actions";
import type { CustomerRow } from "@/lib/customers/server";
import { parseCustomerRows, type CustomerImportRow } from "@/lib/customers/import-parser";
import { parseCsv } from "@/lib/sales/import-parser";

type CustomerImportMatch = Pick<
  CustomerRow,
  "id" | "name" | "email" | "phone" | "tax_number" | "source_system" | "source_customer_id"
>;

type ReviewRow = CustomerImportRow & {
  decision: "create" | "link" | "skip";
  confirm_duplicate: boolean;
  target_customer_id: string;
};

const initialState: CustomerImportState = {};

export function CustomerImportWizard({ customers }: { customers: CustomerImportMatch[] }) {
  const router = useRouter();
  const [fileName, setFileName] = useState("");
  const [source, setSource] = useState<"daftra" | "other">("daftra");
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [state, action, pending] = useActionState(importCustomers, initialState);

  const serializedRows = useMemo(() => JSON.stringify(rows), [rows]);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [router, state.success]);

  async function loadFile(file?: File) {
    if (!file) return;
    setFileError("");
    setRows([]);
    if (file.size > 700_000) {
      setFileError("حجم الملف يتجاوز الحد المسموح (700 كيلوبايت).");
      return;
    }
    setFileName(file.name);
    setReading(true);
    try {
      const sheetRows = file.name.toLowerCase().endsWith(".csv")
        ? parseCsv(await file.text())
        : (await readXlsxFile(file))[0]?.data ?? [];
      const parsed = parseCustomerRows(sheetRows, source);
      setRows(parsed.map((customer) => ({
        ...customer,
        decision: "create",
        confirm_duplicate: false,
        target_customer_id: "",
      })));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "تعذرت قراءة الملف.");
    } finally {
      setReading(false);
    }
  }

  function updateDecision(index: number, decision: "create" | "link" | "skip", targetId = "") {
    setRows((current) => current.map((row, rowIndex) =>
      rowIndex === index
        ? {
            ...row,
            decision,
            confirm_duplicate: decision === "create",
            target_customer_id: decision === "link" ? targetId : "",
          }
        : row,
    ));
  }

  const matchedIds = new Set(customers.flatMap((customer) =>
    customer.source_customer_id
      ? [`${customer.source_system}:${customer.source_customer_id}`]
      : [],
  ));
  const submitAction = (formData: FormData) => {
    formData.set("source", source);
    formData.set("file_name", fileName);
    formData.set("customers", serializedRows);
    return action(formData);
  };

  return (
    <div className="customer-import-wizard">
      <section className="product-form-section">
        <h3>ملف الاستيراد</h3>
        <div className="customer-import-controls">
          <label className="product-field">
            <span>مصدر العملاء</span>
            <select disabled={reading || pending} onChange={(event) => {
              const nextSource = event.target.value as "daftra" | "other";
              setSource(nextSource);
              setRows((current) => current.map((row) => ({ ...row, source_system: nextSource })));
            }} value={source}>
              <option value="daftra">دفترة</option>
              <option value="other">مصدر آخر</option>
            </select>
          </label>
          <label className="sales-file-drop">
            <span className="sales-file-icon">↑</span>
            <strong>{reading ? "جارٍ قراءة الملف…" : fileName || "اختر ملف CSV أو XLSX"}</strong>
            <small>اسم العميل مطلوب · حتى 500 سجل · يدعم معرف العميل المصدر للتحديث المتكرر</small>
            <input accept=".csv,.xlsx" disabled={reading || pending} onChange={(event) => void loadFile(event.target.files?.[0])} type="file" />
          </label>
        </div>
        <p className="customer-import-hint">لا يتم دمج العملاء تلقائيًا. السجلات المتشابهة تظهر للمراجعة؛ أدخل معرف العميل من المصدر لتحديثه بأمان عند إعادة الاستيراد.</p>
        {fileError && <p className="form-message error" role="alert">{fileError}</p>}
      </section>

      {rows.length > 0 && (
        <section className="quote-table-panel customer-import-preview">
          <header className="sales-table-heading">
            <div><h3>معاينة العملاء</h3><span>{rows.length} سجل · السجلات المشتبه بها متوقفة افتراضيًا حتى المراجعة</span></div>
          </header>
          <div className="quote-table-scroll">
            <table className="quote-table">
              <thead><tr><th>العميل</th><th>النوع</th><th>التواصل</th><th>معرف المصدر</th><th>الإجراء</th></tr></thead>
              <tbody>
                {rows.map((row, index) => {
                  const sourceExists = row.source_customer_id && matchedIds.has(`${source}:${row.source_customer_id}`);
                  const identityMatch = !sourceExists && customers.find((customer) =>
                    (row.tax_number && customer.tax_number === row.tax_number) ||
                    (row.email && customer.email?.trim().toLowerCase() === row.email) ||
                    (row.phone && customer.phone?.trim() === row.phone),
                  );
                  const duplicate = identityMatch ?? (!sourceExists && customers.find((customer) =>
                    normalizeName(customer.name) === normalizeName(row.name),
                  ));
                  const choice = row.decision === "link"
                    ? `link:${row.target_customer_id}`
                    : row.decision;
                  return (
                    <tr key={`${row.source_customer_id || row.name}-${index}`}>
                      <td><strong>{row.name}</strong>{duplicate && <small>محتمل التشابه مع: {duplicate.name}</small>}</td>
                      <td>{row.customer_type === "individual" ? "فرد" : "شركة / مؤسسة"}</td>
                      <td>{row.phone || row.email || "—"}</td>
                      <td>{row.source_customer_id || "غير متوفر"}</td>
                      <td>
                        {sourceExists ? (
                          <span className="quote-status status-accepted">تحديث مطابق بمعرف المصدر</span>
                        ) : duplicate ? (
                          <select aria-label={`قرار العميل ${row.name}`} onChange={(event) => {
                            const value = event.target.value;
                            if (value.startsWith("link:")) updateDecision(index, "link", value.slice(5));
                            else updateDecision(index, value as "create" | "skip");
                          }} value={choice}>
                            <option value="skip">مراجعة يدويًا / تخطٍ</option>
                            {identityMatch && <option value={`link:${identityMatch.id}`}>ربط وتحديث «{identityMatch.name}»</option>}
                            <option value="create">إضافة كسجل مستقل بعد المراجعة</option>
                          </select>
                        ) : (
                          <span className="quote-status status-paid">إضافة جديدة</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {state.error && <p className="form-message error" role="alert">{state.error}</p>}
      {state.success && (
        <section className="customer-import-result" role="status">
          <strong>{state.success}</strong>
          {!!state.failedRows?.length && <ul>{state.failedRows.map((failure) => <li key={failure}>{failure}</li>)}</ul>}
        </section>
      )}
      {rows.length > 0 && (
        <form action={submitAction} className="product-form-actions">
          <button className="button button-primary" disabled={pending || reading} type="submit">
            {pending ? "جارٍ استيراد العملاء…" : "اعتماد الاستيراد"}
          </button>
        </form>
      )}
    </div>
  );
}

function normalizeName(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}
