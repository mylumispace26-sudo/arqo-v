import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { InvoiceArchivePdfSection } from "@/components/invoice-archive-pdf-section";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getSalesInvoiceDetails } from "@/lib/sales/server";

export const instant = false;

const statusNames: Record<string, string> = {
  draft: "مسودة", unpaid: "غير مدفوعة", partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة", overdue: "متأخرة", cancelled: "ملغاة",
};

export default async function SalesInvoiceDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getSalesInvoiceDetails(id);
  if (data.schemaMissing) {
    return <main className="quote-setup-message"><h1>أرشيف المبيعات غير مهيأ</h1><p>طبّق ترحيل أرشيف المبيعات في قاعدة التطوير.</p><Link className="button button-primary" href="/sales">العودة إلى المبيعات</Link></main>;
  }
  if (!data.invoice) notFound();
  const invoice = data.invoice;

  return (
    <QuoteWorkspace activeSection="sales" companyName={data.organizationName} displayName={data.displayName} email={data.email} title={invoice.invoice_number}>
      <header className="sales-heading">
        <div><p className="eyebrow"><Link href="/sales">← فواتير المبيعات</Link></p><h2>{invoice.invoice_number}</h2><p>{invoice.source === "daftra" ? "مستورد من دفترة" : "مستورد من مصدر خارجي"} · معرف المصدر: {invoice.source_invoice_id}</p></div>
        <div className="sales-heading-actions">
          {invoice.customer_id && <Link className="button" href={`/customers/${invoice.customer_id}`}>ملف العميل</Link>}
          {invoice.source_document_url && <a className="button button-primary" href={invoice.source_document_url} rel="noreferrer" target="_blank">المستند الأصلي ↗</a>}
        </div>
      </header>
      <InvoiceArchivePdfSection
        invoiceId={invoice.id}
        kind="sales"
        attachments={data.pdfAttachments}
        canUpload={data.role === "owner" || data.permissions.includes("documents.create")}
        schemaMissing={data.pdfAttachmentsSchemaMissing}
      />
      <section className="customer-section">
        <header className="customer-section-heading"><div><h3>ملخص الفاتورة</h3><span className={`quote-status status-${invoice.derived_status}`}>{statusNames[invoice.derived_status] ?? invoice.derived_status}</span></div></header>
        <div className="customer-stat-grid">
          <CustomerStat label="العميل" value={invoice.customer_snapshot?.name ?? "—"} />
          <CustomerStat label="تاريخ الإصدار" value={formatDate(invoice.issue_date)} />
          <CustomerStat label="الإجمالي" value={currency(invoice.source_grand_total, invoice.currency_code)} />
          <CustomerStat label="المدفوع" value={currency(invoice.source_paid_total, invoice.currency_code)} />
          <CustomerStat label="المتبقي" value={currency(invoice.outstanding_total, invoice.currency_code)} />
        </div>
        {invoice.customer_snapshot?.email && <p className="customer-muted">{invoice.customer_snapshot.email}</p>}
        {invoice.customer_snapshot?.phone && <p className="customer-muted">{invoice.customer_snapshot.phone}</p>}
        {invoice.customer_id && <Link href={`/customers/${invoice.customer_id}`}>فتح ملف العميل</Link>}
      </section>
      <section className="customer-section">
        <header className="customer-section-heading"><div><h3>بنود الفاتورة</h3><span>{data.items.length} بند · نسخة مستوردة للعرض فقط</span></div></header>
        {data.items.length ? (
          <div className="quote-table-scroll"><table className="quote-table"><thead><tr><th>البند</th><th>SKU</th><th>الوحدة</th><th>الكمية</th><th>سعر الوحدة</th><th>الضريبة</th><th>الإجمالي</th></tr></thead>
            <tbody>{data.items.map((item) => <tr key={item.id}><td>{item.name}<small>{item.description}</small></td><td>{item.sku ?? "—"}</td><td>{item.unit}</td><td>{item.quantity}</td><td>{currency(item.unit_price, invoice.currency_code)}</td><td>{item.tax_rate}%</td><td>{currency(item.total_amount, invoice.currency_code)}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="customer-muted">لا توجد بنود متاحة في الملف المستورد.</p>}
      </section>
      <section className="customer-section">
        <header className="customer-section-heading"><div><h3>الدفعات</h3><span>{data.payments.length} دفعة</span></div></header>
        {data.payments.length ? (
          <div className="quote-table-scroll"><table className="quote-table"><thead><tr><th>التاريخ</th><th>المبلغ</th><th>طريقة الدفع</th></tr></thead>
            <tbody>{data.payments.map((payment) => <tr key={payment.id}><td>{formatDate(payment.payment_date)}</td><td>{currency(payment.amount, payment.currency_code)}</td><td>{payment.payment_method || "—"}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="customer-muted">لا توجد دفعات مستوردة لهذه الفاتورة.</p>}
        {invoice.notes && <p className="customer-profile-notes">{invoice.notes}</p>}
      </section>
    </QuoteWorkspace>
  );
}

function CustomerStat({ label, value }: { label: string; value: string }) {
  return <article className="customer-stat-card"><span>{label}</span><strong>{value}</strong></article>;
}

function currency(value: string | number, code: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(value));
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i.test(value);
}
