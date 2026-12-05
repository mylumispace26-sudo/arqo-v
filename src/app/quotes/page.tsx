import Link from "next/link";
import { connection } from "next/server";
import Decimal from "decimal.js";
import { FileText, Plus, Search, Settings } from "lucide-react";
import { QuoteRowActions } from "@/components/quote-row-actions";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { isQuoteStatus, quoteStatusLabels, quoteStatuses, type QuoteStatus } from "@/lib/quotes/status";

export const instant = false;

type QuoteRow = {
  id: string;
  quote_number: string;
  status: QuoteStatus;
  issue_date: string;
  updated_at: string;
  expiry_date: string | null;
  grand_total: string | number;
  currency_code: string;
  customer_snapshot: { name?: string; email?: string | null; phone?: string | null } | null;
  archived_at: string | null;
};

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    from?: string;
    to?: string;
    sort?: string;
  }>;
}) {
  await connection();
  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 100);
  const status = isQuoteStatus(params.status) ? params.status : undefined;
  // العروض المؤرشفة مخفية افتراضيًا وتظهر عند اختيار "المؤرشفة" فقط.
  const showArchived = params.status === "archived";
  const from = isDateParam(params.from) ? params.from : undefined;
  const to = isDateParam(params.to) ? params.to : undefined;
  const sort = ["oldest", "amount-desc", "amount-asc"].includes(params.sort ?? "") ? params.sort : "newest";
  const ascending = sort === "oldest";
  const context = await getQuoteWorkspace();

  const { data: quoteData, error: quotesError } = await context.supabase
    .from("quotes")
    .select("id, quote_number, status, issue_date, updated_at, expiry_date, grand_total, currency_code, customer_snapshot, archived_at")
    .eq("organization_id", context.organizationId)
    .order("issue_date", { ascending })
    .order("created_at", { ascending })
    .limit(1000)
    .gte("issue_date", from ?? "1900-01-01")
    .lte("issue_date", to ?? "9999-12-31");

  if (quotesError && !isQuotesSchemaMissing(quotesError)) {
    throw new Error(`تعذر تحميل عروض الأسعار: ${quotesError.message}`);
  }

  const schemaMissing = isQuotesSchemaMissing(quotesError ?? {});
  const allQuotes = (quoteData ?? []) as QuoteRow[];
  const filteredQuotes = allQuotes.filter((quote) => {
    const matchesStatus = !status || quote.status === status;
    const matchesArchive = showArchived ? Boolean(quote.archived_at) : !quote.archived_at;
    const needle = query.toLowerCase();
    const matchesSearch =
      !query ||
      quote.quote_number.toLowerCase().includes(needle) ||
      (quote.customer_snapshot?.name ?? "").toLowerCase().includes(needle) ||
      (quote.customer_snapshot?.email ?? "").toLowerCase().includes(needle) ||
      (quote.customer_snapshot?.phone ?? "").toLowerCase().includes(needle);
    return matchesStatus && matchesArchive && matchesSearch;
  });
  if (sort === "amount-desc" || sort === "amount-asc") {
    const direction = sort === "amount-desc" ? -1 : 1;
    filteredQuotes.sort(
      (a, b) => a.currency_code.localeCompare(b.currency_code) || direction * new Decimal(a.grand_total).cmp(new Decimal(b.grand_total)),
    );
  }

  const activeQuotes = allQuotes.filter((quote) => !quote.archived_at);
  const totalsByCurrency = activeQuotes.reduce((totals, quote) => {
    const amount = totals.get(quote.currency_code) ?? new Decimal(0);
    totals.set(quote.currency_code, amount.plus(String(quote.grand_total)));
    return totals;
  }, new Map<string, Decimal>());
  const valueSummary =
    [...totalsByCurrency].map(([currency, total]) => formatCurrency(total.toFixed(2), currency)).join(" · ") ||
    formatCurrency("0", "SAR");
  const countByStatus = (value: QuoteStatus) => activeQuotes.filter((quote) => quote.status === value).length;
  const hasFilters = Boolean(query || status || from || to);

  return (
    <QuoteWorkspace companyName={context.organizationName} displayName={context.displayName} email={context.email} title="عروض الأسعار" activeSection="quotes">
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">إدارة عروضك</p>
          <h2>عروض الأسعار</h2>
          <p className="qp-sub">أنشئ عرضًا مرتبًا، واعتمده، ثم أرسله للعميل.</p>
        </div>
        <div className="qp-head-actions">
          <Link className="qp-btn" href="/quotes/settings">
            <Settings size={16} aria-hidden="true" />
            <span>إعدادات العرض</span>
          </Link>
          <Link className="qp-btn qp-btn-primary" href="/quotes/new">
            <Plus size={16} aria-hidden="true" />
            <span>عرض سعر جديد</span>
          </Link>
        </div>
      </div>

      {schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">▤</span>
          <div>
            <h3>قاعدة بيانات عروض الأسعار تحتاج تهيئة</h3>
            <p>
              السبب: قاعدة التطوير لا تحتوي عمود أرشفة العروض (quotes.archived_at). طبّق الترحيل
              <code>202611020008_quote_manual_status_and_delete.sql</code> بعد التأكد من تطبيق
              <code>202611020005_quote_status_flow.sql</code>. لم نُنشئ بيانات تجريبية.
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="qp-stats" aria-label="ملخص عروض الأسعار">
            <Stat label="العروض" value={String(activeQuotes.length)} hint={allQuotes.length === 1000 ? "أول 1000 عرض" : undefined} />
            <Stat label="قيد الإعداد" value={String(countByStatus("draft"))} tone="warning" />
            <Stat label="تم الإرسال" value={String(countByStatus("sent"))} tone="info" />
            <Stat label="تم الاعتماد" value={String(countByStatus("approved"))} tone="success" />
            <Stat label="إجمالي القيمة" value={valueSummary} hint="إجمالي العروض وليس إيرادات محققة" wide />
          </section>

          <form action="/quotes" className="qp-filters">
            <label className="qp-search">
              <Search size={16} aria-hidden="true" />
              <input defaultValue={query} maxLength={100} name="q" placeholder="ابحث برقم العرض أو اسم العميل أو الهاتف" />
            </label>
            <select defaultValue={status ?? ""} name="status" aria-label="الحالة">
              <option value="">كل الحالات</option>
              {quoteStatuses.map((value) => (
                <option key={value} value={value}>{quoteStatusLabels[value]}</option>
              ))}
              <option value="archived">سلة المحذوفات والمؤرشفة</option>
            </select>
            <input aria-label="من تاريخ" defaultValue={from} name="from" type="date" />
            <input aria-label="إلى تاريخ" defaultValue={to} name="to" type="date" />
            <select defaultValue={sort} name="sort" aria-label="ترتيب العروض">
              <option value="newest">الأحدث أولًا</option>
              <option value="oldest">الأقدم أولًا</option>
              <option value="amount-desc">القيمة الأعلى أولًا</option>
              <option value="amount-asc">القيمة الأقل أولًا</option>
            </select>
            <button className="qp-btn qp-btn-primary" type="submit">تطبيق</button>
          </form>

          <section className="qp-table-card">
            <header className="qp-table-head">
              <h3>قائمة العروض</h3>
              <span>{filteredQuotes.length} عرض</span>
            </header>
            {filteredQuotes.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table qp-table">
                  <thead>
                    <tr>
                      <th>رقم العرض</th>
                      <th>العميل</th>
                      <th>تاريخ الإصدار</th>
                      <th>آخر تحديث</th>
                      <th>الإجمالي</th>
                      <th>الحالة</th>
                      <th>إجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQuotes.map((quote) => (
                      <tr key={quote.id}>
                        <td>
                          <Link className="quote-number-link" href={`/quotes/${quote.id}`}>{quote.quote_number}</Link>
                        </td>
                        <td>{quote.customer_snapshot?.name ?? "—"}</td>
                        <td>{formatDate(quote.issue_date)}</td>
                        <td className="qp-muted">{formatDateTime(quote.updated_at)}</td>
                        <td className="qp-amount">{formatCurrency(quote.grand_total, quote.currency_code)}</td>
                        <td>
                          <span className={`quote-status status-${quote.status}`}>{quoteStatusLabels[quote.status]}</span>
                        </td>
                        <td>
                          <QuoteRowActions quoteId={quote.id} status={quote.status} actor={{ role: context.role, permissions: context.permissions }} archived={Boolean(quote.archived_at)} expiryDate={quote.expiry_date} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="qp-empty">
                <span className="qp-empty-icon">
                  <FileText size={22} aria-hidden="true" />
                </span>
                {hasFilters || allQuotes.length ? (
                  <>
                    <h4>لا توجد عروض تطابق البحث</h4>
                    <p>جرّب تغيير كلمة البحث أو الفلاتر.</p>
                  </>
                ) : (
                  <>
                    <h4>لا توجد عروض أسعار بعد</h4>
                    <p>أنشئ أول عرض سعر لعميل، وسيظهر هنا.</p>
                    <Link className="qp-btn qp-btn-primary" href="/quotes/new">عرض سعر جديد</Link>
                  </>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </QuoteWorkspace>
  );
}

function Stat({ label, value, hint, tone, wide }: { label: string; value: string; hint?: string; tone?: "warning" | "info" | "success"; wide?: boolean }) {
  return (
    <article className={`qp-stat${tone ? ` tone-${tone}` : ""}${wide ? " wide" : ""}`}>
      <span className="qp-stat-label">{label}</span>
      <strong className="qp-stat-value">{value}</strong>
      {hint && <small className="qp-stat-hint">{hint}</small>}
    </article>
  );
}

function formatCurrency(value: string | number, currency: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function isDateParam(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
