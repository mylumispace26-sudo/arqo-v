import Link from "next/link";
import { connection } from "next/server";
import { CustomerExportButton } from "@/components/customer-export-button";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { notFound } from "next/navigation";
import { canCreateCustomer, canEditCustomer, canViewCustomers } from "@/lib/catalog/permissions";
import { getCustomerList } from "@/lib/customers/server";

export const instant = false;

const typeNames = { individual: "فرد", business: "شركة / مؤسسة" } as const;
const statusNames = { active: "نشط", archived: "مؤرشف", all: "الكل" } as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; status?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const customerType = params.type === "individual" || params.type === "business" ? params.type : "";
  const status = (Object.keys(statusNames) as Array<keyof typeof statusNames>).includes(
    params.status as keyof typeof statusNames,
  ) ? (params.status as keyof typeof statusNames) : "active";
  const query = (params.q ?? "").trim().slice(0, 100);
  const data = await getCustomerList({ query, customerType, status });
  if (!canViewCustomers(data)) notFound();
  const canEdit = canEditCustomer(data);
  const summaryObject = Object.fromEntries(data.summaries);
  const hasFilters = Boolean(query || customerType || status !== "active");

  return (
    <QuoteWorkspace
      activeSection="customers"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="العملاء"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">سجل موحد للعملاء</p>
          <h2>العملاء</h2>
          <p>بيانات التواصل وسجل عروض الأسعار وفواتير المبيعات لكل عميل.</p>
        </div>
        <div className="sales-heading-actions">
          {!data.schemaMissing && <CustomerExportButton customers={data.customers} summaries={summaryObject} summariesAvailable={!data.summariesUnavailable} />}
          {canCreateCustomer(data) && <Link className="button" href="/customers/import">استيراد</Link>}
          {canCreateCustomer(data) && <Link className="button button-primary" href="/customers/new">إضافة عميل</Link>}
        </div>
      </header>

      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">♙</span>
          <div>
            <h3>قسم العملاء يحتاج تهيئة قاعدة البيانات</h3>
            <p>طبّق الترحيلات الحالية بالترتيب حتى ترحيل <code>202611010006_customer_management.sql</code> في قاعدة التطوير.</p>
          </div>
        </section>
      ) : (
        <>
          <form action="/customers" className="sales-filters">
            <label className="quote-search">
              <span aria-hidden="true">⌕</span>
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="الاسم أو الهاتف أو البريد أو الرقم الضريبي" />
            </label>
            <select aria-label="نوع العميل" defaultValue={customerType} name="type">
              <option value="">كل الأنواع</option>
              <option value="individual">فرد</option>
              <option value="business">شركة / مؤسسة</option>
            </select>
            <select aria-label="حالة العميل" defaultValue={status} name="status">
              {Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button className="button quote-filter-button" type="submit">تطبيق</button>
          </form>

          <section className="quote-table-panel customer-list-panel">
            <header className="sales-table-heading">
              <div><h3>سجل العملاء</h3><span>{data.customers.length} نتيجة</span></div>
            </header>
            {data.customers.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table">
                  <thead>
                    <tr>
                      <th>العميل</th><th>النوع</th><th>الهاتف</th><th>البريد الإلكتروني</th>
                      <th>الرقم الضريبي</th><th>عروض الأسعار</th><th>فواتير المبيعات</th>
                      <th>إجمالي الفواتير</th><th>الحالة</th><th>آخر تعامل</th>{canEdit && <th>الإجراء</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.customers.map((customer) => {
                      const summary = data.summaries.get(customer.id);
                      return (
                        <tr key={customer.id}>
                          <td><Link className="quote-number-link" href={`/customers/${customer.id}`}>{customer.name}</Link>{customer.trade_name && <small>{customer.trade_name}</small>}</td>
                          <td>{typeNames[customer.customer_type]}</td>
                          <td>{customer.phone ?? "—"}</td>
                          <td>{customer.email ?? "—"}</td>
                          <td>{customer.tax_number ?? "—"}</td>
                          <td>{data.summariesUnavailable ? "غير متاح" : number(summary?.quote_count ?? 0)}</td>
                          <td>{data.summariesUnavailable ? "غير متاح" : number(summary?.sales_invoice_count ?? 0)}</td>
                          <td>{data.summariesUnavailable ? "غير متاح" : summary?.sales_invoice_count ? (
                            summary.invoice_currency_code
                              ? currency(summary.invoice_total ?? 0, summary.invoice_currency_code)
                              : "متعددة العملات"
                          ) : "—"}</td>
                          <td><span className={`quote-status ${customer.is_active ? "status-accepted" : "status-cancelled"}`}>{customer.is_active ? "نشط" : "مؤرشف"}</span></td>
                          <td>{summary?.last_interaction ? formatDate(summary.last_interaction) : "—"}</td>
                          {canEdit && <td><Link className="button customer-row-edit" href={`/customers/${customer.id}/edit`}>تعديل</Link></td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="quote-empty-state">
                <span className="quote-empty-icon">♙</span>
                <h3>{hasFilters ? "لا توجد نتائج مطابقة" : "لا يوجد عملاء بعد"}</h3>
                <p>{hasFilters ? "جرّب تغيير البحث أو الفلاتر." : "أضف أول عميل لتتمكن من ربطه بعروض الأسعار وفواتير المبيعات."}</p>
                {!hasFilters && canCreateCustomer(data) && <Link className="button button-primary" href="/customers/new">إضافة عميل</Link>}
              </div>
            )}
          </section>
          {data.customers.length === 1000 && <p className="sales-result-limit">تعرض أول 1000 نتيجة. استخدم البحث والفلاتر لتضييق القائمة.</p>}
        </>
      )}
    </QuoteWorkspace>
  );
}

function number(value: number) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn").format(value);
}

function currency(value: string | number, code: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}
