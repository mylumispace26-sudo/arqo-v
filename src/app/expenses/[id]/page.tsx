import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArchiveForm, ApproveButton, AttachmentForm, PaymentForm } from "@/components/expense-actions";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getExpenseDetails } from "@/lib/expenses/server";
import { canManageExpense } from "@/lib/expenses/rules";

export const instant = false;

const statusNames = { unpaid: "غير مدفوع", partially_paid: "مدفوع جزئيًا", paid: "مدفوع بالكامل" } as const;
const kindNames: Record<string, string> = { invoice_pdf: "فاتورة PDF", receipt_image: "صورة إيصال", other: "مستند آخر" };
const eventNames: Record<string, string> = {
  created: "تم إنشاء المصروف",
  updated: "تم تعديل المصروف",
  approved: "تم اعتماد المصروف",
  payment_recorded: "تم تسجيل دفعة",
  attachment_added: "تم إرفاق ملف",
  archived: "تمت أرشفة المصروف",
  linked_invoice: "تم ربطه بفاتورة مشتريات",
};

export default async function ExpenseDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();

  const data = await getExpenseDetails(id);
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace activeSection="expenses" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="المصروفات">
        <section className="quote-migration-notice">
          <div>
            <h3>قسم المصروفات يحتاج تهيئة قاعدة البيانات</h3>
            <p>طبّق ترحيل المصروفات على قاعدة التطوير أولًا.</p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }
  if (!data.expense) notFound();

  const { expense } = data;
  const currency = expense.currency_code;
  const canManage = canManageExpense(data);
  const remaining = Number(expense.remaining_total);
  const attachmentLinks = await Promise.all(
    data.attachments.map(async (attachment) => {
      const { data: signed } = await data.supabase.storage.from("expense-attachments").createSignedUrl(attachment.file_path, 3600);
      return { ...attachment, url: signed?.signedUrl ?? null };
    }),
  );

  return (
    <QuoteWorkspace activeSection="expenses" companyName={data.organizationName} displayName={data.displayName} email={data.email} title={expense.name}>
      <p className="ex-back"><Link href="/expenses">← المصروفات</Link></p>
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">{expense.expense_number}</p>
          <h2>{expense.name}</h2>
          <p className="qp-sub">
            {expense.expense_categories?.name ?? "بدون تصنيف"} · {expense.suppliers?.name ?? expense.beneficiary_name ?? "بدون مورد"}
            {expense.source === "purchase_invoice" && " · مربوط بفاتورة مشتريات"}
          </p>
        </div>
        <div className="qp-head-actions">
          <span className={`dash-status status-${expense.payment_status === "paid" ? "approved" : expense.payment_status === "partially_paid" ? "sent" : "pending_approval"}`}>
            {statusNames[expense.payment_status]}
          </span>
          {expense.review_status === "pending" && canManage && !expense.archived_at && <ApproveButton expenseId={id} />}
          {canManage && !expense.archived_at && <Link className="qp-btn" href={`/expenses/${id}/edit`}>تعديل</Link>}
        </div>
      </div>

      {expense.archived_at && (
        <p className="form-message" role="status">مؤرشف: {expense.archive_reason}</p>
      )}

      <section className="qp-stats">
        <Stat label="قبل الضريبة" value={money(Number(expense.subtotal), currency)} />
        <Stat label={`الضريبة (${Number(expense.tax_rate)}%)`} value={money(Number(expense.tax_amount), currency)} />
        <Stat label="الإجمالي" value={money(Number(expense.total_amount), currency)} />
        <Stat label="المدفوع" value={money(Number(expense.paid_total), currency)} tone="success" />
        <Stat label="المتبقي" value={money(remaining, currency)} tone={remaining > 0 ? "warning" : undefined} />
      </section>

      <div className="ex-two">
        <section className="qp-table-card ex-panel">
          <header className="qp-table-head"><h3>بيانات المصروف</h3></header>
          <dl className="ex-dl">
            <div><dt>تاريخ المصروف</dt><dd>{formatDate(expense.expense_date)}</dd></div>
            <div><dt>تاريخ الاستحقاق</dt><dd>{expense.due_date ? formatDate(expense.due_date) : "—"}</dd></div>
            <div><dt>نسبة الضريبة</dt><dd>{Number(expense.tax_rate)}%</dd></div>
            <div><dt>الرقم المرجعي</dt><dd>{expense.reference_number ?? "—"}</dd></div>
            <div><dt>الوصف</dt><dd>{expense.description ?? "—"}</dd></div>
            <div><dt>ملاحظات</dt><dd>{expense.notes ?? "—"}</dd></div>
            <div><dt>حالة الاعتماد</dt><dd>{expense.review_status === "approved" ? "معتمد" : "قيد الاعتماد"}</dd></div>
          </dl>
        </section>

        <section className="qp-table-card ex-panel">
          <header className="qp-table-head"><h3>سجل الدفعات</h3><span>{data.payments.length} دفعة</span></header>
          {data.payments.length ? (
            <ul className="ex-list">
              {data.payments.map((payment) => (
                <li key={payment.id}>
                  <span>{formatDate(payment.payment_date)} · {payment.payment_method ?? "دفعة"}{payment.reference_number ? ` · ${payment.reference_number}` : ""}</span>
                  <strong>{money(Number(payment.amount), currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ex-empty-note">لا توجد دفعات مسجلة بعد.</p>
          )}
          {expense.payment_status === "paid" && !expense.archived_at && (
            <p className="form-message success" role="status">تمت تسوية المصروف بالكامل. لا تُسجَّل دفعات إضافية.</p>
          )}
          {!expense.archived_at && expense.review_status !== "approved" && remaining > 0 && (
            <p className="ex-hint">لا تُسجَّل الدفعات قبل اعتماد المصروف.</p>
          )}
          {canManage && !expense.archived_at && expense.review_status === "approved" && remaining > 0 && (
            <PaymentForm currency={currency} expenseId={id} remaining={remaining} />
          )}
        </section>
      </div>

      <section className="qp-table-card ex-panel">
        <header className="qp-table-head"><h3>المرفقات</h3><span>{attachmentLinks.length} ملف</span></header>
        {attachmentLinks.length ? (
          <ul className="ex-list">
            {attachmentLinks.map((attachment) => (
              <li key={attachment.id}>
                <span>{kindNames[attachment.kind] ?? attachment.kind} · {attachment.file_name}</span>
                {attachment.url ? <a href={attachment.url} rel="noreferrer" target="_blank">معاينة ↗</a> : <span className="ex-empty-note">غير متاح</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="ex-empty-note">لا توجد مرفقات. أرفق فاتورة PDF أو صورة الإيصال.</p>
        )}
        {!expense.archived_at && <AttachmentForm expenseId={id} />}
      </section>

      <section className="qp-table-card ex-panel">
        <header className="qp-table-head"><h3>سجل النشاط</h3></header>
        {data.events.length ? (
          <ul className="ex-list">
            {data.events.map((event) => (
              <li key={event.id}>
                <span>{eventNames[event.event_type] ?? event.event_type}</span>
                <time className="qp-muted" dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ex-empty-note">لا توجد أحداث بعد.</p>
        )}
      </section>

      {canManage && !expense.archived_at && (
        <section className="qp-table-card ex-panel">
          <header className="qp-table-head"><h3>الأرشفة</h3></header>
          <p className="ex-empty-note">لا يُحذف المصروف نهائيًا، بل يُؤرشف مع الاحتفاظ بدفعاته ومرفقاته وسجله.</p>
          <ArchiveForm expenseId={id} />
        </section>
      )}
    </QuoteWorkspace>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" }) {
  return (
    <article className={`qp-stat${tone ? ` tone-${tone}` : ""}`}>
      <span className="qp-stat-label">{label}</span>
      <strong className="qp-stat-value">{value}</strong>
    </article>
  );
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
