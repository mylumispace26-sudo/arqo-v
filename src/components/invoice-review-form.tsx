"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { saveInvoiceReview, type DocumentState } from "@/app/documents/actions";
import type { InvoiceDocumentRow } from "@/lib/documents/server";

export function InvoiceReviewForm({ document, pdfUrl }: { document: InvoiceDocumentRow; pdfUrl: string | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<DocumentState>({});
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const locked = document.review_status === "approved";

  async function submit(form: HTMLFormElement, approve: boolean) {
    setPending(true);
    setState({});
    const formData = new FormData(form);
    formData.set("id", document.id);
    formData.set("approve", approve ? "1" : "0");
    formData.set("confirm_duplicate", confirmDuplicate ? "1" : "0");
    const result = await saveInvoiceReview({}, formData);
    setPending(false);
    if (result.error) {
      setState(result);
      if (result.duplicateId) setConfirmDuplicate(false);
      return;
    }
    setState(result);
    router.refresh();
  }

  const fields = (document.kind === "sales" ? "sales" : "purchase") as "sales" | "purchase";

  return (
    <div className="invoice-review">
      <section className="invoice-review-pdf">
        {pdfUrl ? (
          <iframe src={pdfUrl} title={`ملف ${document.file_name}`} />
        ) : (
          <p className="form-message error">تعذر فتح الملف الأصلي. أعد تحميل الصفحة.</p>
        )}
        {pdfUrl && (
          <a className="button" href={pdfUrl} rel="noreferrer" target="_blank">فتح الملف الأصلي ↗</a>
        )}
      </section>

      <form className="product-form invoice-review-form" onSubmit={(event) => event.preventDefault()}>
        {!locked && (
          <p className="form-message">
            عند الاعتماد يُرحّل إجمالي الفاتورة والسداد إلى سجل المبيعات أو المشتريات. تفاصيل بنود المنتجات لا تُرحّل من ملف PDF في هذه المرحلة.
          </p>
        )}
        {document.extraction_source === "ai" && (
          <p className="form-message success" role="status">
            استخرج الذكاء الاصطناعي هذه المسودة. طابق رقم الفاتورة والتواريخ والطرف الآخر والمبالغ مع ملف PDF قبل الاعتماد.
          </p>
        )}
        {document.extraction_source === "manual" && typeof document.extracted_data?.warning === "string" && (
          <p className="form-message" role="status">{document.extracted_data.warning}</p>
        )}
        {state.error && (
          <p className="form-message error" role="alert">
            {state.error}{" "}
            {state.duplicateId && <Link href={`/documents/${state.duplicateId}`}>فتح الفاتورة المشابهة</Link>}
          </p>
        )}
        {state.success && <p className="form-message success" role="status">{state.success}</p>}
        {state.fieldErrors && Object.keys(state.fieldErrors).length > 0 && (
          <p className="form-message error" role="alert">راجع الحقول المحددة قبل الحفظ.</p>
        )}

        <fieldset disabled={locked || pending} className="invoice-review-fields">
          <section className="product-form-section">
            <h3>بيانات الفاتورة</h3>
            <div className="product-form-grid">
              <Field label="نوع الفاتورة">
                <select defaultValue={fields} name="kind">
                  <option value="sales">مبيعات</option>
                  <option value="purchase">مشتريات</option>
                </select>
              </Field>
              <Field label="رقم الفاتورة" error={state.fieldErrors?.invoice_number}>
                <input defaultValue={document.invoice_number ?? ""} name="invoice_number" />
              </Field>
              <Field label="تاريخ الإصدار" error={state.fieldErrors?.issue_date}>
                <input defaultValue={document.issue_date ?? ""} name="issue_date" type="date" />
              </Field>
              <Field label="تاريخ الاستحقاق" error={state.fieldErrors?.due_date}>
                <input defaultValue={document.due_date ?? ""} name="due_date" type="date" />
              </Field>
              <Field label={document.kind === "sales" ? "اسم العميل" : "اسم المورد"} error={state.fieldErrors?.counterparty_name} wide>
                <input defaultValue={document.counterparty_name ?? ""} name="counterparty_name" maxLength={180} />
              </Field>
              <Field label="الرقم الضريبي للطرف الآخر" error={state.fieldErrors?.counterparty_tax_number}>
                <input defaultValue={document.counterparty_tax_number ?? ""} name="counterparty_tax_number" maxLength={80} />
              </Field>
              <Field label="السجل التجاري للطرف الآخر" error={state.fieldErrors?.counterparty_commercial_registration}>
                <input defaultValue={document.counterparty_commercial_registration ?? ""} name="counterparty_commercial_registration" maxLength={80} />
              </Field>
            </div>
          </section>

          <section className="product-form-section">
            <h3>المبالغ</h3>
            <div className="product-form-grid">
              <Field label="العملة" error={state.fieldErrors?.currency_code}>
                <input defaultValue={document.currency_code} maxLength={3} name="currency_code" />
              </Field>
              <Field label="المجموع قبل الضريبة" error={state.fieldErrors?.subtotal}>
                <input defaultValue={document.subtotal ?? ""} inputMode="decimal" name="subtotal" />
              </Field>
              <Field label="الضريبة" error={state.fieldErrors?.tax_total}>
                <input defaultValue={document.tax_total ?? ""} inputMode="decimal" name="tax_total" />
              </Field>
              <Field label="الإجمالي" error={state.fieldErrors?.grand_total}>
                <input defaultValue={document.grand_total ?? ""} inputMode="decimal" name="grand_total" />
              </Field>
              <Field label="المبلغ المدفوع" error={state.fieldErrors?.paid_total}>
                <input defaultValue={String(document.paid_total)} inputMode="decimal" name="paid_total" />
              </Field>
              <Field label="حالة السداد" error={state.fieldErrors?.payment_status}>
                <select defaultValue={document.payment_status ?? ""} name="payment_status">
                  <option value="">غير موضحة</option>
                  <option value="paid">مدفوعة</option>
                  <option value="partially_paid">مدفوعة جزئيًا</option>
                  <option value="unpaid">غير مدفوعة</option>
                </select>
              </Field>
            </div>
          </section>

          <section className="product-form-section">
            <h3>ملاحظات</h3>
            <Field label="ملاحظات" error={state.fieldErrors?.notes} wide>
              <textarea defaultValue={document.notes ?? ""} name="notes" rows={3} />
            </Field>
          </section>
        </fieldset>

        {!locked && (
          <>
            {state.duplicateId && (
              <label className="invoice-review-confirm">
                <input checked={confirmDuplicate} onChange={(event) => setConfirmDuplicate(event.target.checked)} type="checkbox" />
                أؤكد أنها فاتورة مختلفة عن الفاتورة المشابهة
              </label>
            )}
            <div className="product-form-actions">
              <button className="button" disabled={pending} onClick={(event) => submit((event.currentTarget as HTMLButtonElement).form!, false)} type="button">
                حفظ كمسودة مراجعة
              </button>
              <button
                className="button button-primary"
                disabled={pending}
                onClick={(event) => {
                  submit((event.currentTarget as HTMLButtonElement).form!, true);
                }}
                type="button"
              >
                {pending ? "جارٍ الترحيل…" : "اعتماد وترحيل"}
              </button>
            </div>
          </>
        )}
        {locked && <p className="form-message success">هذه الفاتورة معتمدة ومؤرشفة. الملف الأصلي محفوظ دون تغيير.</p>}
      </form>
    </div>
  );
}

function Field({ label, error, wide, children }: { label: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`product-field${wide ? " wide" : ""}${error ? " has-error" : ""}`}>
      <span>{label}</span>
      {children}
      {error && <small className="field-error">{error}</small>}
    </label>
  );
}
