import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceArchivePdfSection } from "@/components/invoice-archive-pdf-section";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getPurchaseInvoiceDetails } from "@/lib/purchases/server";

export const instant = false;

const statusNames: Record<string, string> = {
  unpaid: "غير مدفوعة",
  partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة",
  overdue: "متأخرة",
};

const eventNames: Record<string, string> = {
  imported: "تم الاستيراد من الملف",
  source_updated: "تم تحديث الفاتورة من الملف",
};

export default async function PurchaseInvoiceDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const data = await getPurchaseInvoiceDetails(id);
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace
        activeSection="purchases"
        companyName={data.organizationName}
        displayName={data.displayName}
        email={data.email}
        title="فاتورة مشتريات"
      >
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↙</span>
          <div>
            <h3>قاعدة بيانات أرشيف المشتريات تحتاج تهيئة</h3>
            <p>طبّق ترحيل أرشيف المشتريات قبل عرض الفواتير.</p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }
  if (!data.invoice) notFound();

  const { invoice } = data;
  const currencyCode = invoice.currency_code;
  const snapshot = invoice.supplier_snapshot ?? {};

  return (
    <QuoteWorkspace
      activeSection="purchases"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title={`فاتورة ${invoice.invoice_number}`}
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">
            <Link href="/purchases">← فواتير المشتريات</Link>
          </p>
          <h2>فاتورة {invoice.invoice_number}</h2>
          <p>
            مرجع دفترة: {invoice.source_invoice_id} · مصدر الاستيراد:{" "}
            {invoice.source === "daftra" ? "دفترة" : "ملف"}
          </p>
        </div>
        <div className="sales-heading-actions">
          <Link className="button" href={`/expenses/new?invoice=${invoice.id}`}>تحويل إلى مصروف</Link>
          <span className={`quote-status status-${invoice.derived_status}`}>
            {statusNames[invoice.derived_status] ?? invoice.derived_status}
          </span>
          {invoice.source_document_url && (
            <a className="button" href={invoice.source_document_url} rel="noreferrer" target="_blank">
              فتح المستند ↗
            </a>
          )}
        </div>
      </header>

      <InvoiceArchivePdfSection
        invoiceId={invoice.id}
        kind="purchase"
        attachments={data.pdfAttachments}
        canUpload={data.role === "owner" || data.permissions.includes("documents.create")}
        schemaMissing={data.pdfAttachmentsSchemaMissing}
      />

      <section className="sales-stats-grid" aria-label="ملخص الفاتورة">
        <Stat label="قبل الضريبة" value={currency(invoice.source_subtotal, currencyCode)} />
        <Stat label="الضريبة" value={currency(invoice.source_tax_total, currencyCode)} />
        <Stat label="الإجمالي" value={currency(invoice.source_grand_total, currencyCode)} />
        <Stat label="المدفوع" value={currency(invoice.source_paid_total, currencyCode)} />
        <Stat label="المتبقي" value={currency(invoice.outstanding_total, currencyCode)} />
      </section>

      <div className="sales-detail-grid">
        <section className="quote-table-panel">
          <header className="sales-table-heading">
            <div><h3>المورد</h3></div>
          </header>
          <dl className="sales-detail-list">
            <div><dt>الاسم</dt><dd>{snapshot.name ?? "—"}</dd></div>
            <div><dt>البريد</dt><dd>{snapshot.email ?? "—"}</dd></div>
            <div><dt>الهاتف</dt><dd>{snapshot.phone ?? "—"}</dd></div>
            <div><dt>الرقم الضريبي</dt><dd>{snapshot.tax_number ?? "—"}</dd></div>
            <div><dt>العنوان</dt><dd>{snapshot.address ?? "—"}</dd></div>
          </dl>
          {invoice.supplier_id && (
            <Link className="button" href={`/purchases/suppliers/${invoice.supplier_id}`}>
              فتح ملف المورد
            </Link>
          )}
        </section>

        <section className="quote-table-panel">
          <header className="sales-table-heading">
            <div><h3>التواريخ والحالة</h3></div>
          </header>
          <dl className="sales-detail-list">
            <div><dt>تاريخ الفاتورة</dt><dd>{formatDate(invoice.issue_date)}</dd></div>
            <div><dt>تاريخ الاستحقاق</dt><dd>{invoice.due_date ? formatDate(invoice.due_date) : "—"}</dd></div>
            <div><dt>حالة المصدر</dt><dd>{invoice.source_status || "—"}</dd></div>
            <div><dt>آخر مزامنة</dt><dd>{data.batch ? formatDateTime(data.batch.started_at) : "—"}</dd></div>
            <div><dt>ملف الاستيراد</dt><dd>{data.batch?.file_name ?? "—"}</dd></div>
          </dl>
        </section>
      </div>

      <section className="quote-table-panel">
        <header className="sales-table-heading">
          <div><h3>البنود</h3><span>{data.items.length} بند</span></div>
        </header>
        {data.items.length ? (
          <div className="quote-table-scroll">
            <table className="quote-table">
              <thead>
                <tr>
                  <th>البند</th><th>الكمية</th><th>سعر الوحدة</th><th>الخصم</th>
                  <th>الضريبة</th><th>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item: PurchaseItem) => (
                  <tr key={item.id}>
                    <td>
                      {item.name_snapshot}
                      {item.sku_snapshot && <small>رمز: {item.sku_snapshot}</small>}
                    </td>
                    <td>{number(item.quantity)} {item.unit_snapshot}</td>
                    <td>{currency(item.unit_price, currencyCode)}</td>
                    <td>{currency(item.discount_amount, currencyCode)}</td>
                    <td>{currency(item.tax_amount, currencyCode)}</td>
                    <td className="sales-number">{currency(item.total_amount, currencyCode)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sales-result-limit">لا توجد بنود مستوردة لهذه الفاتورة.</p>
        )}
      </section>

      <div className="sales-detail-grid">
        <section className="quote-table-panel">
          <header className="sales-table-heading">
            <div><h3>المدفوعات</h3><span>{data.payments.length} دفعة</span></div>
          </header>
          {data.payments.length ? (
            <ul className="sales-batch-list">
              {data.payments.map((payment: PurchasePayment) => (
                <li key={payment.id}>
                  <span>{payment.payment_method ?? "دفعة"}</span>
                  <span>{currency(payment.amount, payment.currency_code)}</span>
                  <time>{payment.payment_date ? formatDate(payment.payment_date) : "—"}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sales-result-limit">لا توجد مدفوعات مستوردة.</p>
          )}
        </section>

        <section className="quote-table-panel">
          <header className="sales-table-heading">
            <div><h3>المرفقات</h3><span>{data.attachments.length} ملف</span></div>
          </header>
          {data.attachments.length ? (
            <ul className="sales-batch-list">
              {data.attachments.map((attachment: PurchaseAttachment) => (
                <li key={attachment.id}>
                  <span>{attachment.file_name}</span>
                  <a href={attachment.source_url} rel="noreferrer" target="_blank">فتح ↗</a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sales-result-limit">لا توجد مرفقات متاحة من المصدر.</p>
          )}
        </section>
      </div>

      <section className="quote-table-panel">
        <header className="sales-table-heading">
          <div><h3>سجل الفاتورة</h3></div>
        </header>
        <ul className="sales-batch-list">
          {data.events.map((event: PurchaseEvent) => (
            <li key={event.id}>
              <span>{eventNames[event.event_type] ?? event.event_type}</span>
              <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
            </li>
          ))}
        </ul>
      </section>
    </QuoteWorkspace>
  );
}

type PurchaseItem = {
  id: string;
  name_snapshot: string;
  sku_snapshot: string | null;
  unit_snapshot: string;
  quantity: string | number;
  unit_price: string | number;
  discount_amount: string | number;
  tax_amount: string | number;
  total_amount: string | number;
};

type PurchasePayment = {
  id: string;
  amount: string | number;
  currency_code: string;
  payment_date: string | null;
  payment_method: string | null;
};

type PurchaseAttachment = {
  id: string;
  file_name: string;
  source_url: string;
};

type PurchaseEvent = {
  id: string;
  event_type: string;
  created_at: string;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <article className="quote-stat-card">
      <span className="quote-stat-label">{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function currency(value: string | number, code = "SAR") {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function number(value: string | number) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn").format(Number(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
