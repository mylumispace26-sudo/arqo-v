import Link from "next/link";
import { connection } from "next/server";
import { SalesInvoiceExport } from "@/components/sales-invoice-export";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getSalesInvoiceList } from "@/lib/sales/server";
import { getSalesPeriodRange } from "@/lib/sales/period";

export const instant = false;

const statusNames: Record<string, string> = {
  draft: "مسودة",
  unpaid: "غير مدفوعة",
  partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة",
  overdue: "متأخرة",
  cancelled: "ملغاة",
};

const periodNames = {
  today: "اليوم",
  week: "هذا الأسبوع",
  month: "هذا الشهر",
  year: "هذه السنة",
  custom: "فترة مخصصة",
} as const;

export default async function SalesInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    customer?: string;
    period?: string;
    from?: string;
    to?: string;
    sort?: string;
  }>;
}) {
  await connection();
  const params = await searchParams;
  const period = (Object.keys(periodNames) as Array<keyof typeof periodNames>).includes(
    params.period as keyof typeof periodNames,
  )
    ? (params.period as keyof typeof periodNames)
    : "month";
  const range = getSalesPeriodRange(
    period,
    params.from,
    params.to,
  );
  const customerId = isUuid(params.customer) ? params.customer : undefined;
  const sort = ([
    "date_desc",
    "date_asc",
    "amount_desc",
    "amount_asc",
  ] as const).includes(params.sort as "date_desc" | "date_asc" | "amount_desc" | "amount_asc")
    ? (params.sort as "date_desc" | "date_asc" | "amount_desc" | "amount_asc")
    : "date_desc";
  const data = await getSalesInvoiceList({
    periodStart: range.start,
    periodEnd: range.end,
    customerId,
    sort,
  });
  const query = (params.q ?? "").trim().slice(0, 100).toLocaleLowerCase();
  const statusFilter = Object.hasOwn(statusNames, params.status ?? "")
    ? params.status
    : "";
  const invoices = data.invoices.filter((invoice) => {
    const matchesText =
      !query ||
      invoice.invoice_number.toLocaleLowerCase().includes(query) ||
      invoice.source_invoice_id.toLocaleLowerCase().includes(query) ||
      (invoice.customer_snapshot?.name ?? "").toLocaleLowerCase().includes(query);
    return matchesText && (!statusFilter || invoice.derived_status === statusFilter);
  });

  return (
    <QuoteWorkspace
      activeSection="sales"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="فواتير المبيعات"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">أرشيف وتقارير المصدر</p>
          <h2>فواتير المبيعات</h2>
          <p>عرض وتحليل للفواتير المستوردة فقط؛ الإصدار والتعديل الرسميان يبقيان في المصدر.</p>
        </div>
        <div className="sales-heading-actions">
          <Link className="button sales-report-link" href="/sales/reports">التقارير</Link>
          {(data.role === "owner" || data.permissions.includes("sales.create")) && <Link className="button button-primary" href="/sales/import">استيراد فواتير</Link>}
        </div>
      </header>

      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↗</span>
          <div>
            <h3>قاعدة بيانات أرشيف المبيعات تحتاج تهيئة</h3>
            <p>
              طبّق ترحيل{" "}
              <code>supabase/migrations/202611010002_sales_invoice_archive.sql</code>{" "}
              بعد ترحيلات مساحة العمل وعروض الأسعار. لن ننشئ فواتير تجريبية ولا اتصالًا مزعومًا بدفترة.
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="sales-source-note">
            <span>معلومة مهمة</span>
            <p title="دفترة هو المصدر الرسمي. هذه الأرقام مبنية على ملفات استوردتها أنت ولا تنشئ ARQO V فواتير رسمية.">دفترة هو المصدر الرسمي. هذه الأرقام مبنية على ملفات استوردتها أنت ولا تنشئ ARQO V فواتير رسمية.</p>
            <Link href="/sales/imports">سجل الاستيراد</Link>
          </section>

          <section className="sales-stats-grid" aria-label="مؤشرات فواتير المبيعات">
            <SalesStat label={`مبيعات ${periodNames[period]}`} value={currency(data.stats.sales_total)} icon="ر.س" />
            <SalesStat label="عدد الفواتير" value={number(data.stats.invoice_count)} icon="▤" />
            <SalesStat label="مدفوعة" value={number(data.stats.paid_count)} icon="✓" />
            <SalesStat label="غير مدفوعة" value={number(data.stats.unpaid_count)} icon="◷" />
            <SalesStat label="مدفوعة جزئيًا" value={number(data.stats.partially_paid_count)} icon="◐" />
            <SalesStat label="المبالغ المستحقة" value={currency(data.stats.outstanding_total)} icon="!" />
            <SalesStat label="المبالغ المحصلة" value={currency(data.stats.collected_total)} icon="ر.س" />
          </section>

          <form action="/sales" className="sales-filters">
            <label className="quote-search">
              <span aria-hidden="true">⌕</span>
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="رقم الفاتورة أو اسم العميل" />
            </label>
            <select defaultValue={statusFilter} name="status" aria-label="حالة الفاتورة">
              <option value="">كل الحالات</option>
              {Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select defaultValue={customerId ?? ""} name="customer" aria-label="العميل">
              <option value="">كل العملاء</option>
              {data.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
            </select>
            <select
              defaultValue={period}
              name="period"
              aria-label="الفترة"
            >
              {Object.entries(periodNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select defaultValue={sort} name="sort" aria-label="ترتيب الفواتير">
              <option value="date_desc">الأحدث تاريخًا</option>
              <option value="date_asc">الأقدم تاريخًا</option>
              <option value="amount_desc">الأعلى قيمة</option>
              <option value="amount_asc">الأقل قيمة</option>
            </select>
            {period === "custom" && <>
              <label className="sales-date-filter"><span>من</span><input defaultValue={range.start} name="from" type="date" /></label>
              <label className="sales-date-filter"><span>إلى</span><input defaultValue={range.end} name="to" type="date" /></label>
            </>}
            <button className="button quote-filter-button" type="submit">تطبيق</button>
          </form>

          <section className="quote-table-panel">
            <header className="sales-table-heading">
              <div><h3>الفواتير المستوردة</h3><span>{invoices.length} نتيجة · {range.start} — {range.end}</span></div>
              <SalesInvoiceExport invoices={invoices} />
            </header>
            {invoices.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table sales-invoice-table">
                  <thead>
                    <tr>
                      <th>رقم الفاتورة</th><th>العميل</th><th>تاريخ الإصدار</th><th>الاستحقاق</th>
                      <th>قبل الضريبة</th><th>الضريبة</th><th>الإجمالي</th><th>المدفوع</th>
                      <th>المتبقي</th><th>الحالة</th><th>المصدر</th><th>المستند</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.id}>
                        <td><Link className="quote-number-link" href={`/sales/${invoice.id}`}>{invoice.invoice_number}</Link><small>مرجع: {invoice.source_invoice_id}</small></td>
                        <td>{invoice.customer_snapshot?.name ?? "—"}</td>
                        <td>{formatDate(invoice.issue_date)}</td>
                        <td>{invoice.due_date ? formatDate(invoice.due_date) : "—"}</td>
                        <td>{currency(invoice.source_subtotal, invoice.currency_code)}</td>
                        <td>{currency(invoice.source_tax_total, invoice.currency_code)}</td>
                        <td className="sales-number">{currency(invoice.source_grand_total, invoice.currency_code)}</td>
                        <td>{currency(invoice.source_paid_total, invoice.currency_code)}</td>
                        <td>{currency(invoice.outstanding_total, invoice.currency_code)}</td>
                        <td><span className={`quote-status status-${invoice.derived_status}`}>{statusNames[invoice.derived_status] ?? invoice.derived_status}</span></td>
                        <td>{invoice.source === "daftra" ? "دفترة" : "ملف"}</td>
                        <td>{invoice.source_document_url ? <a aria-label="فتح مستند الفاتورة" className="sales-document-link" href={invoice.source_document_url} rel="noreferrer" target="_blank">فتح ↗</a> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="quote-empty-state">
                <span className="quote-empty-icon">↗</span>
                <h3>{data.invoices.length ? "لا توجد نتائج مطابقة" : "لم تُستورد فواتير بعد"}</h3>
                <p>{data.invoices.length ? "غيّر البحث أو الفترة المحددة." : "استورد ملفًا رسميًا من دفترة أو ملف CSV/XLSX صادر من المصدر."}</p>
                {!data.invoices.length && (data.role === "owner" || data.permissions.includes("sales.create")) && <Link className="button button-primary" href="/sales/import">استيراد الفواتير</Link>}
              </div>
            )}
          </section>
          {data.invoices.length === 1000 && (
            <p className="sales-result-limit">تعرض أحدث 1000 نتيجة. استخدم الفلاتر لتضييق الفترة أو العميل.</p>
          )}
          <ImportBatchList batches={data.batches} />
        </>
      )}
    </QuoteWorkspace>
  );
}

function SalesStat({ label, value, icon }: { label: string; value: string; icon: string }) {
  return <article className="quote-stat-card"><span className="quote-stat-icon">{icon}</span><span className="quote-stat-label">{label}</span><strong>{value}</strong></article>;
}

function ImportBatchList({ batches }: { batches: Array<Record<string, string | number>> }) {
  if (!batches.length) return null;
  return (
    <section className="sales-batch-panel">
      <header><h3>آخر عمليات الاستيراد</h3><Link href="/sales/imports">عرض السجل</Link></header>
      <ul>{batches.slice(0, 4).map((batch) => (
        <li key={String(batch.id)}>
          <span>{batch.source === "daftra" ? "دفترة" : "ملف"} · {String(batch.file_name)}</span>
          <span>{number(batch.imported_rows)} جديد · {number(batch.updated_rows)} تحديث · {number(batch.failed_rows)} خطأ</span>
          <time dateTime={String(batch.started_at)}>{formatDateTime(String(batch.started_at))}</time>
        </li>
      ))}</ul>
    </section>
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
