import Link from "next/link";
import { connection } from "next/server";
import { Plus, Receipt, Search, Settings2 } from "lucide-react";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { expenseDashboard, listCategories, listExpenses, type ExpenseRow } from "@/lib/expenses/server";
import { canCreateExpense, canManageExpense, paymentStatuses, type PaymentStatus } from "@/lib/expenses/rules";
import { getSalesPeriodRange, isDate, type SalesPeriod } from "@/lib/sales/period";

export const instant = false;

const periodNames: Record<SalesPeriod, string> = {
  today: "اليوم",
  week: "هذا الأسبوع",
  month: "هذا الشهر",
  year: "هذه السنة",
  custom: "فترة مخصصة",
};

const statusNames: Record<PaymentStatus, string> = {
  unpaid: "غير مدفوع",
  partially_paid: "مدفوع جزئيًا",
  paid: "مدفوع بالكامل",
};

const sortNames = {
  date_desc: "الأحدث تاريخًا",
  date_asc: "الأقدم تاريخًا",
  amount_desc: "الأعلى مبلغًا",
  amount_asc: "الأقل مبلغًا",
} as const;

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; period?: string; from?: string; to?: string; category?: string; status?: string; supplier?: string; sort?: string; archived?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const period = (Object.keys(periodNames) as SalesPeriod[]).includes(params.period as SalesPeriod) ? (params.period as SalesPeriod) : "month";
  const range = getSalesPeriodRange(period, params.from, params.to);
  const sort = (Object.keys(sortNames) as Array<keyof typeof sortNames>).includes(params.sort as keyof typeof sortNames)
    ? (params.sort as keyof typeof sortNames)
    : "date_desc";
  const status = (paymentStatuses as readonly string[]).includes(params.status ?? "") ? (params.status as PaymentStatus) : undefined;
  const categoryId = isUuid(params.category) ? params.category : undefined;
  const supplierId = isUuid(params.supplier) ? params.supplier : undefined;
  const archived = params.archived === "1";

  const [list, dashboard, categories] = await Promise.all([
    listExpenses({
      query: (params.q ?? "").trim(),
      categoryId,
      paymentStatus: status,
      supplierId,
      from: isDate(params.from) ? params.from : undefined,
      to: isDate(params.to) ? params.to : undefined,
      archived,
      sort,
    }),
    expenseDashboard({ start: range.start, end: range.end, yearStart: `${range.end.slice(0, 4)}-01-01` }),
    listCategories(true),
  ]);

  const missing = list.schemaMissing || dashboard.schemaMissing || categories.schemaMissing;
  const { data: supplierRows } = list.schemaMissing
    ? { data: null }
    : await list.supabase.from("suppliers").select("id, name").eq("organization_id", list.organizationId).order("name").limit(500);
  const suppliers = supplierRows ?? [];
  const canCreate = canCreateExpense(list);

  return (
    <QuoteWorkspace activeSection="expenses" companyName={list.organizationName} displayName={list.displayName} email={list.email} title="المصروفات">
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">إدارة المصروفات</p>
          <h2>المصروفات</h2>
          <p className="qp-sub">سجل مصروفات الشركة: الدفعات والمرفقات والربط بفواتير المشتريات.</p>
        </div>
        <div className="qp-head-actions">
          {canManageExpense(list) && (
            <Link className="qp-btn" href="/expenses/categories">
              <Settings2 size={16} aria-hidden="true" />
              <span>التصنيفات</span>
            </Link>
          )}
          {canCreate && (
            <Link className="qp-btn qp-btn-primary" href="/expenses/new">
              <Plus size={16} aria-hidden="true" />
              <span>مصروف جديد</span>
            </Link>
          )}
        </div>
      </div>

      {missing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">
            <Receipt size={18} aria-hidden="true" />
          </span>
          <div>
            <h3>قسم المصروفات يحتاج تهيئة قاعدة البيانات</h3>
            <p>
              طبّق ترحيل <code>202611030001_expenses.sql</code> على قاعدة التطوير بعد التأكد من ترحيلات المشتريات والتصنيفات. لم نُنشئ بيانات تجريبية.
            </p>
          </div>
        </section>
      ) : (
        <>
          {dashboard.stats && (
            <section className="qp-stats" aria-label="مؤشرات المصروفات">
              <Stat label={`مصروفات ${periodNames[period]}`} value={money(dashboard.stats.periodTotal)} />
              <Stat label="مصروفات السنة" value={money(dashboard.stats.yearTotal)} />
              <Stat label="المصروفات المدفوعة" value={money(dashboard.stats.paid)} tone="success" />
              <Stat label="غير المدفوع (المتبقي)" value={money(dashboard.stats.unpaid)} tone="warning" />
              <Stat label="المتأخرة" value={String(dashboard.stats.overdueCount)} tone="danger" />
              <Stat label="عدد المصروفات في الفترة" value={String(dashboard.stats.count)} />
            </section>
          )}

          <nav className="ex-periods" aria-label="الفترة">
            {(Object.keys(periodNames) as SalesPeriod[]).map((value) => (
              <Link className={`ex-period${value === period ? " is-active" : ""}`} href={`/expenses?period=${value}`} key={value}>
                {periodNames[value]}
              </Link>
            ))}
          </nav>

          <form action="/expenses" className="qp-filters">
            <input name="period" type="hidden" value={period} />
            <label className="qp-search">
              <Search size={16} aria-hidden="true" />
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="ابحث باسم المصروف أو الرقم أو المستفيد" />
            </label>
            <select defaultValue={categoryId ?? ""} name="category" aria-label="التصنيف">
              <option value="">كل التصنيفات</option>
              {categories.categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
            <select defaultValue={status ?? ""} name="status" aria-label="حالة الدفع">
              <option value="">كل حالات الدفع</option>
              {paymentStatuses.map((value) => (
                <option key={value} value={value}>{statusNames[value]}</option>
              ))}
            </select>
            <select defaultValue={supplierId ?? ""} name="supplier" aria-label="المورد">
              <option value="">كل الموردين</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
              ))}
            </select>
            <select defaultValue={sort} name="sort" aria-label="الترتيب">
              {(Object.keys(sortNames) as Array<keyof typeof sortNames>).map((value) => (
                <option key={value} value={value}>{sortNames[value]}</option>
              ))}
            </select>
            <label className="ex-check">
              <input defaultChecked={archived} name="archived" type="checkbox" value="1" />
              المؤرشفة
            </label>
            <button className="qp-btn qp-btn-primary" type="submit">تطبيق</button>
          </form>

          <section className="qp-table-card">
            <header className="qp-table-head">
              <h3>{archived ? "المصروفات المؤرشفة" : "قائمة المصروفات"}</h3>
              <span>{list.expenses.length} مصروف</span>
            </header>
            {list.expenses.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table qp-table">
                  <thead>
                    <tr>
                      <th>الرقم</th><th>الاسم</th><th>التصنيف</th><th>المورد / المستفيد</th>
                      <th>التاريخ</th><th>الاستحقاق</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.expenses.map((expense) => (
                      <ExpenseTableRow expense={expense} key={expense.id} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="qp-empty">
                <span className="qp-empty-icon">
                  <Receipt size={22} aria-hidden="true" />
                </span>
                <h4>لا توجد مصروفات في هذه الفترة</h4>
                <p>{canCreate ? "أضف أول مصروف، أو اربط فاتورة مشتريات موجودة." : "لا توجد مصروفات تطابق البحث."}</p>
                {canCreate && <Link className="qp-btn qp-btn-primary" href="/expenses/new">مصروف جديد</Link>}
              </div>
            )}
          </section>
        </>
      )}
    </QuoteWorkspace>
  );
}

function ExpenseTableRow({ expense }: { expense: ExpenseRow }) {
  const overdue = expense.due_date && expense.due_date < new Date().toISOString().slice(0, 10) && expense.payment_status !== "paid";
  return (
    <tr>
      <td><Link className="quote-number-link" href={`/expenses/${expense.id}`}>{expense.expense_number}</Link></td>
      <td>
        {expense.name}
        {expense.source === "purchase_invoice" && <small className="qp-muted">مربوط بفاتورة مشتريات</small>}
      </td>
      <td>{expense.expense_categories?.name ?? "—"}</td>
      <td>{expense.suppliers?.name ?? expense.beneficiary_name ?? "—"}</td>
      <td>{formatDate(expense.expense_date)}</td>
      <td className={overdue ? "ex-overdue" : undefined}>{expense.due_date ? formatDate(expense.due_date) : "—"}</td>
      <td className="qp-amount">{money(Number(expense.total_amount), expense.currency_code)}</td>
      <td>{money(Number(expense.paid_total), expense.currency_code)}</td>
      <td>{money(Number(expense.remaining_total), expense.currency_code)}</td>
      <td><span className={`dash-status status-${expense.payment_status === "paid" ? "approved" : expense.payment_status === "partially_paid" ? "sent" : "pending_approval"}`}>{statusNames[expense.payment_status]}</span></td>
    </tr>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" | "danger" }) {
  return (
    <article className={`qp-stat${tone ? ` tone-${tone}` : ""}`}>
      <span className="qp-stat-label">{label}</span>
      <strong className="qp-stat-value">{value}</strong>
    </article>
  );
}

function money(value: number, currency = "SAR") {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
