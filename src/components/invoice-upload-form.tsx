"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { uploadInvoiceDocument, type DocumentState } from "@/app/documents/actions";

export function InvoiceUploadForm({ initialKind }: { initialKind: "sales" | "purchase" }) {
  const router = useRouter();
  const [kind, setKind] = useState<"sales" | "purchase">(initialKind);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<DocumentState>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setState({});
    const formData = new FormData(event.currentTarget);
    const result = await uploadInvoiceDocument({}, formData);
    setPending(false);
    if (result.error || !result.id) {
      setState(result);
      return;
    }
    router.push(`/documents/${result.id}`);
  }

  return (
    <form className="product-form invoice-upload-form" onSubmit={handleSubmit}>
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}{" "}
          {state.duplicateId && <Link href={`/documents/${state.duplicateId}`}>فتح الفاتورة الموجودة</Link>}
        </p>
      )}
      <section className="product-form-section">
        <p className="form-message">
          عند تفعيل الذكاء الاصطناعي، يُرسل نص الفاتورة المستخرج إلى Anthropic لتحليل الحقول. لا يُرسل ملف PDF نفسه، وتبقى النتيجة مسودة تحتاج مراجعتك.
        </p>
        <div className="product-form-grid">
          <label className="product-field">
            <span>نوع الفاتورة</span>
            <select name="kind" onChange={(event) => setKind(event.target.value as "sales" | "purchase")} value={kind}>
              <option value="sales">فاتورة مبيعات</option>
              <option value="purchase">فاتورة مشتريات</option>
            </select>
          </label>
          <label className="product-field wide">
            <span>ملف الفاتورة (PDF)</span>
            <input accept="application/pdf,.pdf" name="file" required type="file" />
            <small>الحد الأقصى 10 ميغابايت. يُحفظ الملف الأصلي كما هو، وتُراجَع بياناته قبل الاعتماد.</small>
          </label>
        </div>
      </section>
      <div className="product-form-actions">
        <Link className="button" href="/documents">إلغاء</Link>
        <button className="button button-primary" disabled={pending} type="submit">
          {pending ? "جارٍ الرفع…" : "رفع ومتابعة المراجعة"}
        </button>
      </div>
    </form>
  );
}
