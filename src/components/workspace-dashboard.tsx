import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  FileText,
  Package,
  Plus,
  Upload,
  UserPlus,
  Users,
  Activity,
  type LucideIcon,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import type { DashboardData, InvoiceRecent, QuoteRecent, Section } from "@/lib/dashboard/server";
import { quoteStatusLabels, isQuoteStatus } from "@/lib/quotes/status";

export function WorkspaceDashboard({
  companyName,
  displayName,
  email,
  data,
}: {
  companyName: string;
  displayName: string;
  email: string;
  data: DashboardData;
}) {
  const firstName = displayName.trim().split(/\s+/)[0] || "أهلًا";

  return (
    <AppShell activeSection="overview" companyName={companyName} displayName={displayName} email={email} title="نظرة عامة">
      <section className="dash-hero">
        <div>
          <p className="dash-kicker">{companyName}</p>
          <h2>مرحبًا، {firstName}</h2>
          <p className="dash-sub">ملخص نشاطك في مكان واحد. الأرقام من بياناتك الفعلية فقط.</p>
        </div>
        <div className="dash-actions">
          <Link className="dash-action primary" href="/quotes/new">
            <Plus size={16} aria-hidden="true" /> عرض سعر
          </Link>
          <Link className="dash-action" href="/documents/upload">
            <Upload size={16} aria-hidden="true" /> رفع فاتورة PDF
          </Link>
          <Link className="dash-action" href="/products/new">
            <Package size={16} aria-hidden="true" /> منتج
          </Link>
          <Link className="dash-action" href="/customers/new">
            <UserPlus size={16} aria-hidden="true" /> عميل
          </Link>
        </div>
      </section>

      <section className="dash-metrics" aria-label="المؤشرات">
        <Metric icon={FileText} label="عروض الأسعار" tone="primary" href="/quotes" section={data.quotes} pick={(v) => v.total} />
        <Metric
          icon={Clock}
          label="مرسلة بانتظار الاعتماد"
          tone="warning"
          href="/quotes?status=sent"
          section={data.quotes}
          pick={(v) => v.pending}
        />
        <Metric icon={ArrowUpRight} label="فواتير المبيعات" tone="info" href="/sales" section={data.sales} pick={(v) => v.total} />
        <Metric icon={ArrowDownLeft} label="فواتير المشتريات" tone="success" href="/purchases" section={data.purchases} pick={(v) => v.total} />
        <Metric icon={Users} label="العملاء" tone="primary" href="/customers" section={data.customers} pick={(v) => v.total} />
        <Metric icon={Package} label="المنتجات" tone="success" href="/products" section={data.products} pick={(v) => v.total} />
      </section>

      <div className="dash-grid">
        <Card title="آخر عروض الأسعار" href="/quotes" hrefLabel="كل العروض" className="dash-wide">
          <Recent section={data.quotes} isEmpty={(v) => v.recent.length === 0} empty={{ icon: FileText, title: "لا توجد عروض أسعار بعد", text: "أنشئ أول عرض سعر لعميل، وسيظهر هنا.", href: "/quotes/new", action: "عرض سعر جديد" }}>
            {(value) =>
              value.recent.length === 0 ? null : (
                <ul className="dash-list">
                  {value.recent.map((quote) => (
                    <QuoteRow key={quote.id} quote={quote} />
                  ))}
                </ul>
              )
            }
          </Recent>
        </Card>

        <Card title="آخر فواتير المبيعات" href="/sales" hrefLabel="كل الفواتير">
          <Recent section={data.sales} isEmpty={(v) => v.recent.length === 0} empty={{ icon: ArrowUpRight, title: "لا توجد فواتير مبيعات", text: "استورد فواتيرك من دفترة أو ارفع ملف PDF.", href: "/documents/upload", action: "رفع فاتورة" }}>
            {(value) => <InvoiceList rows={value.recent} kind="sales" />}
          </Recent>
        </Card>

        <Card title="آخر فواتير المشتريات" href="/purchases" hrefLabel="كل الفواتير">
          <Recent section={data.purchases} isEmpty={(v) => v.recent.length === 0} empty={{ icon: ArrowDownLeft, title: "لا توجد فواتير مشتريات", text: "استورد فواتير الموردين من دفترة أو ارفع ملف PDF.", href: "/documents/upload?kind=purchase", action: "رفع فاتورة" }}>
            {(value) => <InvoiceList rows={value.recent} kind="purchase" />}
          </Recent>
        </Card>

        <Card title="آخر النشاطات" className="dash-wide">
          <Recent section={data.activity} isEmpty={(v) => v.length === 0} empty={{ icon: Activity, title: "لا توجد نشاطات بعد", text: "ستظهر هنا العمليات المهمة فور تسجيلها." }}>
            {(value) => (
              <ul className="dash-list">
                {value.map((entry) => (
                  <li className="dash-row" key={entry.id}>
                    <span className="dash-row-main">
                      <strong>{activityLabel(entry.action)}</strong>
                      <small>{entityLabel(entry.entity_type)}</small>
                    </span>
                    <time className="dash-muted" dateTime={entry.created_at}>
                      {formatDateTime(entry.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </Recent>
        </Card>
      </div>
    </AppShell>
  );
}

function Metric<T>({
  icon,
  label,
  tone,
  href,
  section,
  pick,
}: {
  icon: LucideIcon;
  label: string;
  tone: "primary" | "info" | "success" | "warning";
  href: string;
  section: Section<T>;
  pick: (value: T) => number;
}) {
  return <MetricCard icon={icon} label={label} tone={tone} href={href} value={section.available ? pick(section.value) : null} />;
}

// عرض المؤشر: إن كان القسم غير مهيأ يظهر "غير مهيأ" بدل رقم صفري مضلل.
function MetricCard({
  icon: Icon,
  label,
  tone,
  href,
  value,
}: {
  icon: LucideIcon;
  label: string;
  tone: "primary" | "info" | "success" | "warning";
  href: string;
  value: number | null;
}) {
  return (
    <Link className={`dash-metric tone-${tone}`} href={href}>
      <span className="dash-metric-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="dash-metric-label">{label}</span>
      <strong className="dash-metric-value">{value === null ? "غير مهيأ" : new Intl.NumberFormat("ar-SA-u-nu-latn").format(value)}</strong>
    </Link>
  );
}

function Card({
  title,
  href,
  hrefLabel,
  className,
  children,
}: {
  title: string;
  href?: string;
  hrefLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`dash-card${className ? ` ${className}` : ""}`}>
      <header className="dash-card-head">
        <h3>{title}</h3>
        {href && hrefLabel && (
          <Link className="dash-card-link" href={href}>
            {hrefLabel}
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function Recent<T>({
  section,
  isEmpty,
  empty,
  children,
}: {
  section: Section<T>;
  isEmpty: (value: T) => boolean;
  empty: { icon: LucideIcon; title: string; text: string; href?: string; action?: string };
  children: (value: T) => ReactNode;
}) {
  if (!section.available) {
    return <p className="dash-unavailable">هذا القسم يحتاج تهيئة قاعدة البيانات. طبّق ترحيله ليظهر هنا.</p>;
  }
  if (isEmpty(section.value)) return <EmptyState {...empty} />;
  return <>{children(section.value)}</>;
}

function EmptyState({ icon: Icon, title, text, href, action }: { icon: LucideIcon; title: string; text: string; href?: string; action?: string }) {
  return (
    <div className="dash-empty">
      <span className="dash-empty-icon">
        <Icon size={22} aria-hidden="true" />
      </span>
      <h4>{title}</h4>
      <p>{text}</p>
      {href && action && (
        <Link className="dash-action primary" href={href}>
          {action}
        </Link>
      )}
    </div>
  );
}

function QuoteRow({ quote }: { quote: QuoteRecent }) {
  const status = isQuoteStatus(quote.status) ? quoteStatusLabels[quote.status] : quote.status;
  return (
    <li className="dash-row">
      <span className="dash-row-main">
        <Link className="dash-row-title" href={`/quotes/${quote.id}`}>
          {quote.quote_number}
        </Link>
        <small>{quote.customer_snapshot?.name ?? "بدون عميل"}</small>
      </span>
      <span className="dash-row-end">
        <span className={`dash-status status-${quote.status}`}>{status}</span>
        <strong>{formatMoney(quote.grand_total, quote.currency_code)}</strong>
      </span>
    </li>
  );
}

function InvoiceList({ rows, kind }: { rows: InvoiceRecent[]; kind: "sales" | "purchase" }) {
  return (
    <ul className="dash-list">
      {rows.map((invoice) => (
        <li className="dash-row" key={invoice.id}>
          <span className="dash-row-main">
            <span className="dash-row-title">{invoice.invoice_number}</span>
            <small>{(kind === "sales" ? invoice.customer_snapshot?.name : invoice.supplier_snapshot?.name) ?? "—"}</small>
          </span>
          <span className="dash-row-end">
            <small className="dash-muted">{formatDate(invoice.issue_date)}</small>
            <strong>{formatMoney(invoice.source_grand_total, invoice.currency_code)}</strong>
          </span>
        </li>
      ))}
    </ul>
  );
}

const activityLabels: Record<string, string> = {
  organization_created: "تم إنشاء الشركة",
  member_added: "تمت إضافة عضو",
  member_role_changed: "تم تغيير صلاحية عضو",
  "quote.deleted": "تم حذف مسودة عرض",
  "quote.archived": "تمت أرشفة عرض",
  "quote.unarchived": "تمت استعادة عرض",
};

function activityLabel(action: string) {
  return activityLabels[action] ?? action;
}

function entityLabel(entity: string) {
  const labels: Record<string, string> = { quote: "عرض سعر", product: "منتج", customer: "عميل", organization: "الشركة" };
  return labels[entity] ?? entity;
}

function formatMoney(value: string | number | null, currency: string) {
  if (value === null) return "—";
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium" }).format(new Date(`${value}T00:00:00`));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
