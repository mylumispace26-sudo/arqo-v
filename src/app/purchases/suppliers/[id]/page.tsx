import Link from "next/link";
import { notFound } from "next/navigation";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getSupplierFile } from "@/lib/purchases/server";

export const instant = false;

const statusNames: Record<string, string> = {
  unpaid: "غير مدفوعة",
  partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة",
  overdue: "متأخرة",
};

export default async function SupplierFilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const data = await getSupplierFile(id);
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace
        activeSection="purchases"
        companyName={data.organizationName}
        displayName={data.displayName}
        email={data.email}
        title="ملف المورد"
      >
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↙</span>
          <div>
            <h3>قاعدة بيانات أرشيف المشتريات تحتاج تهيئة</h3>
            <p>طبّق ترحيل أرشيف المشتريات لعرض ملفات الموردين.</p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }
  if (!data.supplier) notFound();

  const { supplier, invoices, totals } = data;

  return (
    <QuoteWorkspace
      activeSection="purchases"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title={`ملف ${supplier.name}`}
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">
            <Link href="/purchases">← فواتير المشتريات</Link>
          </p>
          <h2>{supplier.name}</h2>
          <p>
            {supplier.email ?? "بدون بريد"} · {supplier.phone ?? "بدون هاتف"} · الرقم الضريبي:{" "}
            {supplier.tax_number ?? "—"}
          </p>
        </div>
      </header>

      <section className="sales-stats-grid" aria-label="ملخص تعامل المورد">
        <article className="quote-stat-card">
          <span className="quote-stat-label">عدد الفواتير</span>
          <strong>{number(invoices.length)}</strong>
        </article>
        <article className="quote-stat-card">
          <span className="quote-stat-label">إجمالي المشتريات</span>
          <strong>{currency(totals.purchases)}</strong>
        </article>
        <article className="quote-stat-card">
          <span className="quote-stat-label">المدفوع</span>
          <strong>{currency(totals.paid)}</strong>
        </article>
        <article className="quote-stat-card">
          <span className="quote-stat-label">المستحق</span>
          <strong>{currency(totals.outstanding)}</strong>
        </article>
      </section>

      <section className="quote-table-panel">
        <header className="sales-table-heading">
          <div>
            <h3>سجل فواتير المورد</h3>
            <span>{invoices.length} فاتورة</span>
          </div>
        </header>
        {invoices.length ? (
          <div className="quote-table-scroll">
            <table className="quote-table sales-invoice-table">
              <thead>
                <tr>
                  <th>رقم الفاتورة</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th>
                  <th>المتبقي</th><th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link className="quote-number-link" href={`/purchases/${invoice.id}`}>{invoice.invoice_number}</Link>
                    </td>
                    <td>{formatDate(invoice.issue_date)}</td>
                    <td className="sales-number">{currency(invoice.source_grand_total, invoice.currency_code)}</td>
                    <td>{currency(invoice.source_paid_total, invoice.currency_code)}</td>
                    <td>{currency(invoice.outstanding_total, invoice.currency_code)}</td>
                    <td>
                      <span className={`quote-status status-${invoice.derived_status}`}>
                        {statusNames[invoice.derived_status] ?? invoice.derived_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sales-result-limit">لا توجد فواتير مستوردة لهذا المورد بعد.</p>
        )}
      </section>
    </QuoteWorkspace>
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

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
