import Link from "next/link";
import { connection } from "next/server";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { listInvoiceDocuments } from "@/lib/documents/server";
import { isDate } from "@/lib/sales/period";

export const instant = false;

const kindNames = { sales: "مبيعات", purchase: "مشتريات" } as const;
const statusNames = { pending_review: "قيد المراجعة", approved: "معتمدة" } as const;

export default async function InvoiceArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; status?: string; from?: string; to?: string; min?: string; max?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const kind = params.kind === "sales" || params.kind === "purchase" ? params.kind : undefined;
  const status = params.status === "pending_review" || params.status === "approved" ? params.status : undefined;
  const from = isDate(params.from) ? params.from : undefined;
  const to = isDate(params.to) ? params.to : undefined;
  const amount = (value?: string) => (value && /^\d+(\.\d+)?$/.test(value) ? value : undefined);

  const data = await listInvoiceDocuments({
    query: (params.q ?? "").trim(),
    kind,
    status,
    from,
    to,
    minAmount: amount(params.min),
    maxAmount: amount(params.max),
  });

  const approved = data.documents.filter((document) => document.review_status === "approved");
  const pendingCount = data.documents.length - approved.length;
  const approvedTotal = approved.reduce((sum, document) => sum + Number(document.grand_total ?? 0), 0);

  return (
    <QuoteWorkspace activeSection="sales" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="أرشيف الفواتير">
      <header className="sales-heading">
        <div>
          <p className="eyebrow">أرشيف موحد</p>
          <h2>أرشيف الفواتير</h2>
          <p>
            ملفات الفواتير الأصلية بعد مراجعتها. الفاتورة لا تُعتمد إلا بعد مراجعتك لبياناتها؛ ولا ينشئ النظام فواتير رسمية بديلة.
          </p>
        </div>
        <div className="sales-heading-actions">
          <Link className="button button-primary" href="/documents/upload">رفع فاتورة PDF</Link>
        </div>
      </header>

      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">↗</span>
          <div>
            <h3>أرشيف ملفات الفواتير يحتاج تهيئة</h3>
            <p>
              طبّق ترحيل <code>202611020009_invoice_documents.sql</code> على قاعدة التطوير. لن ننشئ بيانات تجريبية.
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="sales-stats-grid" aria-label="ملخص الأرشيف">
            <article className="quote-stat-card">
              <span className="quote-stat-label">الفواتير المعروضة</span>
              <strong>{data.documents.length}</strong>
            </article>
            <article className="quote-stat-card">
              <span className="quote-stat-label">قيد المراجعة</span>
              <strong>{pendingCount}</strong>
            </article>
            <article className="quote-stat-card">
              <span className="quote-stat-label">إجمالي المعتمدة</span>
              <strong>{new Intl.NumberFormat("ar-SA-u-nu-latn", { maximumFractionDigits: 2 }).format(approvedTotal)}</strong>
            </article>
          </section>

          <form action="/documents" className="sales-filters">
            <label className="quote-search">
              <span aria-hidden="true">⌕</span>
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="رقم الفاتورة أو اسم العميل أو المورد" />
            </label>
            <select defaultValue={kind ?? ""} name="kind" aria-label="نوع الفاتورة">
              <option value="">مبيعات ومشتريات</option>
              <option value="sales">مبيعات</option>
              <option value="purchase">مشتريات</option>
            </select>
            <select defaultValue={status ?? ""} name="status" aria-label="حالة المراجعة">
              <option value="">كل الحالات</option>
              <option value="pending_review">قيد المراجعة</option>
              <option value="approved">معتمدة</option>
            </select>
            <label className="sales-date-filter"><span>من</span><input defaultValue={from} name="from" type="date" /></label>
            <label className="sales-date-filter"><span>إلى</span><input defaultValue={to} name="to" type="date" /></label>
            <input aria-label="أقل مبلغ" defaultValue={params.min} inputMode="decimal" name="min" placeholder="أقل مبلغ" />
            <input aria-label="أعلى مبلغ" defaultValue={params.max} inputMode="decimal" name="max" placeholder="أعلى مبلغ" />
            <button className="button quote-filter-button" type="submit">تطبيق</button>
          </form>

          <section className="quote-table-panel">
            {data.documents.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table sales-invoice-table">
                  <thead>
                    <tr>
                      <th>رقم الفاتورة</th><th>النوع</th><th>الطرف الآخر</th><th>التاريخ</th>
                      <th>الإجمالي</th><th>المتبقي</th><th>الحالة</th><th>الملف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.documents.map((document) => (
                      <tr key={document.id}>
                        <td>
                          <Link className="quote-number-link" href={`/documents/${document.id}`}>
                            {document.invoice_number ?? "بدون رقم"}
                          </Link>
                          {document.duplicate_of && <small>قد تكون مكررة</small>}
                        </td>
                        <td>{kindNames[document.kind]}</td>
                        <td>{document.counterparty_name ?? "—"}</td>
                        <td>{document.issue_date ?? "—"}</td>
                        <td className="sales-number">
                          {document.grand_total === null ? "—" : `${document.grand_total} ${document.currency_code}`}
                        </td>
                        <td>{document.outstanding_total} {document.currency_code}</td>
                        <td>
                          <span className={`quote-status ${document.review_status === "approved" ? "status-approved" : "status-pending_approval"}`}>
                            {statusNames[document.review_status]}
                          </span>
                        </td>
                        <td>{document.file_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="quote-empty-state">
                <span className="quote-empty-icon">↗</span>
                <h3>لا توجد فواتير مطابقة</h3>
                <p>ارفع ملف PDF لفاتورة مبيعات أو مشتريات، وراجع بياناتها قبل اعتمادها.</p>
                <Link className="button button-primary" href="/documents/upload">رفع فاتورة PDF</Link>
              </div>
            )}
          </section>
        </>
      )}
    </QuoteWorkspace>
  );
}
