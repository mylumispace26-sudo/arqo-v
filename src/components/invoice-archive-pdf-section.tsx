"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { uploadArchivedInvoicePdf, type ArchivedInvoicePdfState } from "@/app/documents/actions";

export type ArchivedInvoicePdf = {
  id: string;
  file_name: string;
  created_at: string;
  signed_url: string;
};

export function InvoiceArchivePdfSection({
  invoiceId,
  kind,
  attachments,
  canUpload,
  schemaMissing,
}: {
  invoiceId: string;
  kind: "sales" | "purchase";
  attachments: ArchivedInvoicePdf[];
  canUpload: boolean;
  schemaMissing: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<ArchivedInvoicePdfState>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setState({});
    const formData = new FormData(form);
    const result = await uploadArchivedInvoicePdf({}, formData);
    setPending(false);
    setState(result);
    if (!result.error) {
      form.reset();
      router.refresh();
    }
  }

  return (
    <section className="quote-table-panel">
      <header className="sales-table-heading">
        <div>
          <h3>ملف PDF للفاتورة</h3>
          <span>{attachments.length} ملف</span>
        </div>
      </header>
      {schemaMissing ? (
        <p className="sales-result-limit">يلزم تطبيق ترحيل مرفقات PDF لفواتير الأرشيف لتفعيل هذه الميزة.</p>
      ) : (
        <>
          {attachments.length ? (
            <ul className="sales-batch-list">
              {attachments.map((attachment) => (
                <li key={attachment.id}>
                  <span>{attachment.file_name}</span>
                  <a href={attachment.signed_url} rel="noreferrer" target="_blank">فتح PDF ↗</a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sales-result-limit">لا يوجد ملف PDF مرفق بهذه الفاتورة.</p>
          )}
          {canUpload && (
            <form className="product-form invoice-upload-form" onSubmit={handleSubmit}>
              <label className="product-field wide">
                <span>إرفاق PDF</span>
                <input accept="application/pdf,.pdf" name="file" required type="file" />
                <small>ملف PDF حقيقي، بحد أقصى 10 ميغابايت. يُحفظ في تخزين خاص بالشركة.</small>
              </label>
              <input name="invoice_id" type="hidden" value={invoiceId} />
              <input name="kind" type="hidden" value={kind} />
              {state.error && <p className="form-message error" role="alert">{state.error}</p>}
              {state.success && <p className="form-message success" role="status">{state.success}</p>}
              <div className="product-form-actions">
                <button className="button button-primary" disabled={pending} type="submit">
                  {pending ? "جارٍ الرفع…" : "رفع PDF"}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
