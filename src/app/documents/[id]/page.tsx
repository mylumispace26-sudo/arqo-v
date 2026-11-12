import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { InvoiceReviewForm } from "@/components/invoice-review-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getInvoiceDocument } from "@/lib/documents/server";

export const instant = false;

export default async function InvoiceDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();

  const data = await getInvoiceDocument(id);
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace activeSection="sales" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="فاتورة PDF">
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↗</span>
          <div>
            <h3>أرشيف ملفات الفواتير يحتاج تهيئة</h3>
            <p>طبّق ترحيل أرشيف ملفات الفواتير على قاعدة التطوير أولًا.</p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }
  if (!data.document) notFound();

  const { document } = data;
  return (
    <QuoteWorkspace activeSection="sales" companyName={data.organizationName} displayName={data.displayName} email={data.email} title={`فاتورة ${document.invoice_number ?? ""}`}>
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/documents">← أرشيف الفواتير</Link></p>
          <h2>مراجعة الفاتورة {document.invoice_number ? `· ${document.invoice_number}` : ""}</h2>
          <p>
            راجع البيانات المستخرجة وعدّل أي خطأ، ثم اعتمد الفاتورة. الملف الأصلي يبقى محفوظًا دون تغيير.
            {document.review_status === "approved" ? " · معتمدة" : " · قيد المراجعة"}
          </p>
        </div>
      </header>
      <InvoiceReviewForm document={document} pdfUrl={data.pdfUrl} />
    </QuoteWorkspace>
  );
}
