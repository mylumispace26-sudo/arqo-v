import Link from "next/link";
import { connection } from "next/server";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getSalesPeriodRange } from "@/lib/sales/period";
import { getPurchaseInvoiceList, type PurchaseSort } from "@/lib/purchases/server";

export const instant = false;

const statusNames: Record<string, string> = {
  unpaid: "غير مدفوعة",
  partially_paid: "مدفوعة جزئيًا",
  paid: "مدفوعة",
  overdue: "متأخرة",
};

const periodNames = {
  today: "اليوم",
  week: "هذا الأسبوع",
  month: "هذا الشهر",
  year: "هذه السنة",
  custom: "فترة مخصصة",
} as const;

const sortNames: Record<PurchaseSort, string> = {
  date_desc: "الأحدث تاريخًا",
  date_asc: "الأقدم تاريخًا",
  amount_desc: "الأعلى قيمة",
  amount_asc: "الأقل قيمة",
};

export default async function PurchaseInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    supplier?: string;
    period?: string;
    from?: string;
    to?: string;
    sort?: string;
  }>;
}) {
  await connection();
  const params = await searchParams;
  const period =(Object.keys(periodNames) as Array<keyof typeof periodNames>).includes(
    params.period as keyof typeof periodNames,
  )
    ? (params.period as keyof typeof periodNames)
    : "month";
  const range = getSalesPeriodRange(period, params.from, params.to);
  const supplierId = isUuid(params.supplier) ? params.supplier : undefined;
  const sort = (Object.keys(sortNames) as PurchaseSort[]).includes(params.sort as PurchaseSort)
    ? (params.sort as PurchaseSort)
    : "date_desc";

  const data = await getPurchaseInvoiceList({
    periodStart: range.start,
    periodEnd: range.end,
    supplierId,
    sort,
  });

  const query = (params.q ?? "").trim().slice(0, 100).toLocaleLowerCase();
  const statusFilter = Object.hasOwn(statusNames, params.status ?? "") ? params.status : "";
  const invoices = data.invoices.filter((invoice) => {
    const matchesText =
      !query ||
      invoice.invoice_number.toLocaleLowerCase().includes(query) ||
      invoice.source_invoice_id.toLocaleLowerCase().includes(query) ||
      (invoice.supplier_snapshot?.name ?? "").toLocaleLowerCase().includes(query);
    return matchesText && (!statusFilter || invoice.derived_status === statusFilter);
  });

  return (
    <QuoteWorkspace
      activeSection="purchases"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="فواتير المشتريات"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">أرشيف وتحليل المشتريات</p>
          <h2>فواتير المشتريات</h2>
          <p>
            عرض وتحليل لفواتير الموردين المستوردة فقط؛ الفواتير الأصلية تبقى في دفترة ولا تُعدَّل من ARQO V.
          </p>
        </div>
        <div className="sales-heading-actions">
          {(data.role === "owner" || data.permissions.includes("purchases.create")) && (
            <Link className="button button-primary" href="/purchases/import">
              استيراد فواتير
            </Link>
          )}
        </div>
      </header>

      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↙</span>
          <div>
            <h3>قاعدة بيانات أرشيف المشتريات تحتاج تهيئة</h3>
            <p>
              طبّق ترحيل{" "}
              <code>supabase/migrations/202611010004_purchase_invoice_archive.sql</code> بعد ترحيلات
              مساحة العمل وعروض الأسعار والمبيعات. لن ننشئ فواتير تجريبية ولا اتصالًا مزعومًا بدفترة.
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="sales-source-note">
            <span>معلومة مهمة</span>
            <p title="دفترة هو المصدر الرسمي. هذه الأرقام مبنية على ملفات استوردتها أنت، ولا تصدر ARQO V فواتير مشتريات رسمية.">دفترة هو المصدر الرسمي. هذه الأرقام مبنية على ملفات استوردتها أنت، ولا تصدر ARQO V فواتير مشتريات رسمية.</p>
          </section>

          <section className="sales-stats-grid" aria-label="مؤشرات فواتير المشتريات">
            <PurchaseStat label={`مشتريات ${periodNames[period]}`} value={currency(data.stats.purchase_total)} icon="ر.س" />
            <PurchaseStat label="عدد الفواتير" value={number(data.stats.invoice_count)} icon="▤" />
            <PurchaseStat label="مدفوعة" value={number(data.stats.paid_count)} icon="✓" />
            <PurchaseStat label="غير مدفوعة" value={number(data.stats.unpaid_count)} icon="◷" />
            <PurchaseStat label="مدفوعة جزئيًا" value={number(data.stats.partially_paid_count)} icon="◐" />
            <PurchaseStat label="متأخرة" value={number(data.stats.overdue_count)} icon="!" />
            <PurchaseStat label="المبالغ المستحقة للموردين" value={currency(data.stats.outstanding_total)} icon="ر.س" />
            <PurchaseStat label="المبالغ المدفوعة" value={currency(data.stats.paid_total)} icon="ر.س" />
          </section>

          <form action="/purchases" className="sales-filters">
            <label className="quote-search">
              <span aria-hidden="true">⌕</span>
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="رقم الفاتورة أو اسم المورد" />
            </label>
            <select defaultValue={statusFilter} name="status" aria-label="حالة الفاتورة">
              <option value="">كل الحالات</option>
              {Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select defaultValue={supplierId ?? ""} name="supplier" aria-label="المورد">
              <option value="">كل الموردين</option>
              {data.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
            <select defaultValue={period} name="period" aria-label="الفترة">
              {Object.entries(periodNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select defaultValue={sort} name="sort" aria-label="ترتيب الفواتير">
              {Object.entries(sortNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {period === "custom" && (
              <>
                <label className="sales-date-filter"><span>من</span><input defaultValue={range.start} name="from" type="date" /></label>
                <label className="sales-date-filter"><span>إلى</span><input defaultValue={range.end} name="to" type="date" /></label>
              </>
            )}
            <button className="button quote-filter-button" type="submit">تطبيق</button>
          </form>

          <section className="quote-table-panel">
            <header className="sales-table-heading">
              <div>
                <h3>الفواتير المستوردة</h3>
                <span>{invoices.length} نتيجة · {range.start} — {range.end}</span>
              </div>
            </header>
            {invoices.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table sales-invoice-table">
                  <thead>
                    <tr>
                      <th>رقم الفاتورة</th><th>المورد</th><th>تاريخ الفاتورة</th><th>الاستحقاق</th>
                      <th>قبل الضريبة</th><th>الضريبة</th><th>الإجمالي</th><th>المدفوع</th>
                      <th>المتبقي</th><th>الحالة</th><th>المصدر</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.id}>
                        <td>
                          <Link className="quote-number-link" href={`/purchases/${invoice.id}`}>{invoice.invoice_number}</Link>
                          <small>مرجع: {invoice.source_invoice_id}</small>
                        </td>
                        <td>
                          {invoice.supplier_id ? (
                            <Link href={`/purchases/suppliers/${invoice.supplier_id}`}>{invoice.supplier_snapshot?.name ?? "—"}</Link>
                          ) : (
                            invoice.supplier_snapshot?.name ?? "—"
                          )}
                        </td>
                        <td>{formatDate(invoice.issue_date)}</td>
                        <td>{invoice.due_date ? formatDate(invoice.due_date) : "—"}</td>
                        <td>{currency(invoice.source_subtotal, invoice.currency_code)}</td>
                        <td>{currency(invoice.source_tax_total, invoice.currency_code)}</td>
                        <td className="sales-number">{currency(invoice.source_grand_total, invoice.currency_code)}</td>
                        <td>{currency(invoice.source_paid_total, invoice.currency_code)}</td>
                        <td>{currency(invoice.outstanding_total, invoice.currency_code)}</td>
                        <td>
                          <span className={`quote-status status-${invoice.derived_status}`}>
                            {statusNames[invoice.derived_status] ?? invoice.derived_status}
                          </span>
                        </td>
                        <td>{invoice.source === "daftra" ? "دفترة" : "ملف"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="quote-empty-state">
                <span className="quote-empty-icon">↙</span>
                <h3>{data.invoices.length ? "لا توجد نتائج مطابقة" : "لم تُستورد فواتير مشتريات بعد"}</h3>
                <p>
                  {data.invoices.length
                    ? "غيّر البحث أو الفترة المحددة."
                    : "استورد ملف CSV الرسمي من دفترة، وستظهر المعاينة قبل الاعتماد."}
                </p>
                {!data.invoices.length && (data.role === "owner" || data.permissions.includes("purchases.create")) && (
                  <Link className="button button-primary" href="/purchases/import">استيراد الفواتير</Link>
                )}
              </div>
            )}
          </section>
          {data.invoices.length === 1000 && (
            <p className="sales-result-limit">تعرض أحدث 1000 نتيجة. استخدم الفلاتر لتضييق الفترة أو المورد.</p>
          )}
        </>
      )}
    </QuoteWorkspace>
  );
}

function PurchaseStat({ label, value, icon }: { label: string; value: string; icon: string }) {
  return (
    <article className="quote-stat-card">
      <span className="quote-stat-icon">{icon}</span>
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

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
