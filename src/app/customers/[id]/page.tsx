import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { CustomerArchiveButton } from "@/components/customer-actions";
import { canCreateCustomer, canEditCustomer, canViewCustomers } from "@/lib/catalog/permissions";
import { CustomerNotes } from "@/components/customer-notes";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getCustomerDetails } from "@/lib/customers/server";
import { quoteStatusLabels } from "@/lib/quotes/status";

export const instant = false;

const quoteStatuses: Record<string, string> = quoteStatusLabels;
const invoiceStatuses: Record<string, string> = {
  draft: "مسودة", unpaid: "غير مدفوعة", partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة", overdue: "متأخرة", cancelled: "ملغاة",
};

export default async function CustomerDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getCustomerDetails(id);
  if (!canViewCustomers(data)) notFound();
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace activeSection="customers" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="ملف العميل">
        <section className="quote-migration-notice"><h3>قسم العملاء يحتاج تهيئة قاعدة البيانات</h3><p>طبّق ترحيل إدارة العملاء في قاعدة التطوير.</p><Link className="button" href="/customers">العودة إلى العملاء</Link></section>
      </QuoteWorkspace>
    );
  }
  if (!data.customer) notFound();
  const customer = data.customer;

  return (
    <QuoteWorkspace
      activeSection="customers"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title={customer.name}
    >
        <>
          <header className="sales-heading customer-profile-heading">
            <div>
              <p className="eyebrow"><Link href="/customers">← العملاء</Link></p>
              <h2>{customer.name}</h2>
              <p>{customer.customer_type === "individual" ? "فرد" : "شركة / مؤسسة"}{customer.trade_name ? ` · ${customer.trade_name}` : ""} · أضيف {formatDate(customer.created_at)}</p>
            </div>
            <div className="sales-heading-actions">
              {canEditCustomer(data) && <Link className="button" href={`/customers/${id}/edit`}>تعديل البيانات</Link>}
              {canEditCustomer(data) && <CustomerArchiveButton archived={!customer.is_active} customerId={id} />}
            </div>
          </header>

          <div className="customer-detail-layout">
            <div className="customer-detail-main">
              <section className="customer-section">
                <header className="customer-section-heading"><div><h3>ملخص التعاملات</h3><span>بيانات محفوظة في ARQO V</span></div></header>
                <div className="customer-stat-grid">
                  <CustomerStat label="عروض الأسعار" value={data.summary ? number(data.summary.quote_count) : "غير متاح"} />
                  <CustomerStat label="فواتير المبيعات" value={data.summary ? number(data.summary.sales_invoice_count) : "غير متاح"} />
                  <CustomerStat label="إجمالي الفواتير" value={data.summary ? invoiceTotal(data.summary.invoice_total, data.summary.invoice_currency_code, data.summary.sales_invoice_count) : "غير متاح"} />
                  <CustomerStat label="المبالغ المدفوعة" value={data.summary ? invoiceTotal(data.summary.paid_total, data.summary.invoice_currency_code, data.summary.sales_invoice_count) : "غير متاح"} />
                  <CustomerStat label="المبالغ المتبقية" value={data.summary ? invoiceTotal(data.summary.outstanding_total, data.summary.invoice_currency_code, data.summary.sales_invoice_count) : "غير متاح"} />
                </div>
                {data.summaryUnavailable && <p className="customer-muted customer-currency-note">ملخص التعاملات يحتاج إلى الترحيل الأخير؛ بقية بيانات العميل ما زالت متاحة.</p>}
                {data.summary && data.summary.sales_invoice_count > 0 && !data.summary.invoice_currency_code && (
                  <p className="customer-muted customer-currency-note">تتضمن الفواتير أكثر من عملة؛ لم يتم جمع مبالغها حتى لا يظهر إجمالي مضلل.</p>
                )}
              </section>

              <section className="customer-section">
                <header className="customer-section-heading">
                  <div><h3>سجل المستندات</h3><span>{data.quotes.length + data.invoices.length} مستندًا مرتبطًا</span></div>
                </header>
                {data.quotes.length + data.invoices.length ? (
                  <div className="customer-document-list">
                    {[...data.quotes.map((quote) => ({
                      id: quote.id,
                      kind: "quote" as const,
                      date: quote.issue_date,
                      number: quote.quote_number,
                      status: quoteStatuses[quote.status] ?? quote.status,
                      total: currency(quote.grand_total, quote.currency_code),
                      href: `/quotes/${quote.id}`,
                    })), ...data.invoices.map((invoice) => ({
                      id: invoice.id,
                      kind: "invoice" as const,
                      date: invoice.issue_date,
                      number: invoice.invoice_number,
                      status: invoiceStatuses[invoice.derived_status] ?? invoice.derived_status,
                      total: currency(invoice.source_grand_total, invoice.currency_code),
                      href: `/sales/${invoice.id}`,
                    }))].sort((a, b) => b.date.localeCompare(a.date)).map((document) => (
                      <Link className="customer-document-row" href={document.href} key={`${document.kind}-${document.id}`}>
                        <span className={`customer-document-icon ${document.kind}`}>{document.kind === "quote" ? "▤" : "↗"}</span>
                        <span className="customer-document-main">
                          <strong>{document.number}</strong>
                          <small>{document.kind === "quote" ? "عرض سعر" : "فاتورة مبيعات"} · {formatDate(document.date)}</small>
                        </span>
                        <span className="quote-status">{document.status}</span>
                        <strong className="customer-document-total">{document.total}</strong>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="customer-empty-inline"><p>لا توجد عروض أسعار أو فواتير مرتبطة بهذا العميل حتى الآن.</p><Link className="button" href="/quotes/new">إنشاء عرض سعر</Link></div>
                )}
                {(data.quotes.length === 200 || data.invoices.length === 200) && <p className="customer-muted">تعرض أحدث 200 مستند لكل نوع.</p>}
              </section>

              <CustomerNotes canAdd={canCreateCustomer(data)} canEdit={canEditCustomer(data)} customerId={id} notes={data.notes} />
            </div>

            <aside className="customer-detail-aside">
              <section className="customer-section">
                <header className="customer-section-heading"><div><h3>بيانات التواصل</h3><span className={`quote-status ${customer.is_active ? "status-accepted" : "status-cancelled"}`}>{customer.is_active ? "نشط" : "مؤرشف"}</span></div></header>
                <dl className="customer-contact-list">
                  <Contact label="الهاتف" value={customer.phone} href={customer.phone ? `tel:${customer.phone}` : undefined} />
                  <Contact label="البريد الإلكتروني" value={customer.email} href={customer.email ? `mailto:${customer.email}` : undefined} />
                  <Contact label="الموقع الإلكتروني" value={customer.website} href={safeWebsite(customer.website)} />
                  <Contact label="الدولة" value={customer.country} />
                  <Contact label="المدينة" value={customer.city} />
                  <Contact label="العنوان" value={customer.address} />
                </dl>
              </section>
              {customer.customer_type === "business" && (
                <section className="customer-section">
                  <header className="customer-section-heading"><div><h3>بيانات المنشأة</h3></div></header>
                  <dl className="customer-contact-list">
                    <Contact label="الاسم التجاري" value={customer.trade_name} />
                    <Contact label="الرقم الضريبي" value={customer.tax_number} />
                    <Contact label="السجل التجاري" value={customer.commercial_registration} />
                    <Contact label="العنوان الوطني" value={customer.national_address} />
                  </dl>
                </section>
              )}
              <section className="customer-section">
                <header className="customer-section-heading"><div><h3>وسوم</h3></div></header>
                {customer.tags.length ? (
                  <div className="customer-tags">{customer.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
                ) : <p className="customer-muted">لا توجد وسوم.</p>}
              </section>
              {customer.notes && (
                <section className="customer-section">
                  <header className="customer-section-heading"><div><h3>ملاحظات الملف</h3></div></header>
                  <p className="customer-profile-notes">{customer.notes}</p>
                </section>
              )}
            </aside>
          </div>
        </>
    </QuoteWorkspace>
  );
}

function CustomerStat({ label, value }: { label: string; value: string }) {
  return <article className="customer-stat-card"><span>{label}</span><strong>{value}</strong></article>;
}

function Contact({ label, value, href }: { label: string; value: string | null; href?: string }) {
  return <div><dt>{label}</dt><dd>{value ? href ? <a href={href} rel={href.startsWith("http") ? "noreferrer" : undefined} target={href.startsWith("http") ? "_blank" : undefined}>{value}</a> : value : "—"}</dd></div>;
}

function invoiceTotal(value: string | number | null, currencyCode: string | null, count: number) {
  if (!count) return "—";
  if (value === null || !currencyCode) return "متعددة العملات";
  return currency(value, currencyCode);
}

function currency(value: string | number, code: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function number(value: number) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn").format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(value));
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function safeWebsite(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : undefined;
  } catch {
    return undefined;
  }
}
