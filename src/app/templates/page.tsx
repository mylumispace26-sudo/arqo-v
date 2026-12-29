import Link from "next/link";
import { connection } from "next/server";
import { ClipboardCheck, HandCoins, ShieldCheck, Wrench, type LucideIcon } from "lucide-react";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { TemplatesArchive, type ArchiveRecord } from "@/components/templates-archive";
import { getQuoteWorkspace } from "@/lib/quotes/server";

export const instant = false;

type ReadyTemplate = {
  key: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href?: string;
};

// النماذج المخطط لها. تفاصيل كل نموذج تُضاف لاحقًا عند اعتماد محتواه.
const readyTemplates: ReadyTemplate[] = [
  {
    key: "receipt-voucher",
    title: "سند قبض",
    description: "إثبات استلام مبلغ من عميل مع بيانات الدفع والمبلغ كتابةً.",
    icon: HandCoins,
    href: "/templates/receipt-voucher",
  },
  {
    key: "warranty",
    title: "خطاب ضمان",
    description: "خطاب ضمان لجهاز طبي مسلَّم للعميل، مع مدة الضمان ومدة الصيانة الدورية.",
    icon: ShieldCheck,
    href: "/templates/warranty-letter",
  },
  {
    key: "delivery-receipt",
    title: "محضر استلام",
    description: "توثيق استلام العميل للمنتجات أو الأعمال وتوقيع الطرفين.",
    icon: ClipboardCheck,
    href: "/templates/delivery-receipt",
  },
  {
    key: "maintenance-contract",
    title: "عقد صيانة",
    description: "عقد صيانة لبضائع مباعة مع بنود المواد والأرقام التشغيلية وشروط الزيارات والدفع.",
    icon: Wrench,
    href: "/templates/maintenance-contract",
  },
];

export default async function TemplatesPage() {
  await connection();
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");

  const records: ArchiveRecord[] = [];
  let filesReadError: string | null = null;
  if (canView) {
    const [vouchers, deliveries, warranties, maintenance] = await Promise.all([
      context.supabase
        .from("receipt_vouchers")
        .select("id, voucher_number, issue_date, customer_name, amount, reason, created_at")
        .eq("organization_id", context.organizationId)
        .order("created_at", { ascending: false })
        .limit(1000),
      context.supabase
        .from("delivery_receipts")
        .select("id, invoice_number, issue_date, customer_name, receiver_name, items, created_at")
        .eq("organization_id", context.organizationId)
        .order("created_at", { ascending: false })
        .limit(1000),
      context.supabase
        .from("warranty_letters")
        .select("id, invoice_number, invoice_date, issue_date, customer_name, devices, created_at")
        .eq("organization_id", context.organizationId)
        .order("created_at", { ascending: false })
        .limit(1000),
      context.supabase
        .from("maintenance_contracts")
        .select("id, contract_number, invoice_number, start_date, customer_name, items, created_at")
        .eq("organization_id", context.organizationId)
        .order("created_at", { ascending: false })
        .limit(1000),
    ]);

    const { data: files, error: filesError } = await context.supabase
      .from("template_document_files")
      .select("document_type, document_id, revision, pdf_path")
      .eq("organization_id", context.organizationId)
      .order("revision", { ascending: false })
      .limit(5000);
    if (filesError) filesReadError = filesError.message;
    // آخر نسخة PDF لكل مستند، وعدد النسخ
    const latestFile = new Map<string, { path: string; revisions: number }>();
    for (const file of files ?? []) {
      const key = `${file.document_type}:${file.document_id}`;
      const current = latestFile.get(key);
      if (current) {
        current.revisions += 1;
      } else {
        latestFile.set(key, { path: file.pdf_path, revisions: 1 });
      }
    }
    const fileFor = (type: string, id: string) => latestFile.get(`${type}:${id}`);

    for (const row of vouchers.data ?? []) {
      const file = fileFor("receipt_voucher", row.id);
      records.push({
        id: row.id,
        documentType: "receipt_voucher",
        pdfPath: file?.path ?? null,
        revisions: file?.revisions ?? 0,
        editHref: `/templates/receipt-voucher/${row.id}`,
        type: "سند قبض",
        number: String(row.voucher_number).padStart(6, "0"),
        date: row.issue_date,
        customer: row.customer_name,
        detail: `${Number(row.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })} ر.س${row.reason ? ` — ${row.reason}` : ""}`,
        createdAt: row.created_at,
      });
    }
    for (const row of deliveries.data ?? []) {
      const items = Array.isArray(row.items) ? row.items : [];
      const file = fileFor("delivery_receipt", row.id);
      records.push({
        id: row.id,
        documentType: "delivery_receipt",
        pdfPath: file?.path ?? null,
        revisions: file?.revisions ?? 0,
        editHref: `/templates/delivery-receipt/${row.id}`,
        type: "محضر استلام",
        number: row.invoice_number ? `فاتورة ${row.invoice_number}` : "—",
        date: row.issue_date,
        customer: row.customer_name,
        detail: `${items.length} بند${row.receiver_name ? ` — المستلم: ${row.receiver_name}` : ""}`,
        createdAt: row.created_at,
      });
    }
    for (const row of warranties.data ?? []) {
      const devices = Array.isArray(row.devices) ? row.devices : [];
      const file = fileFor("warranty_letter", row.id);
      records.push({
        id: row.id,
        documentType: "warranty_letter",
        pdfPath: file?.path ?? null,
        revisions: file?.revisions ?? 0,
        editHref: `/templates/warranty-letter/${row.id}`,
        type: "خطاب ضمان",
        number: `فاتورة ${row.invoice_number}`,
        date: row.issue_date,
        customer: row.customer_name,
        detail: `${devices.length} جهاز`,
        createdAt: row.created_at,
      });
    }
    for (const row of maintenance.data ?? []) {
      const items = Array.isArray(row.items) ? row.items : [];
      const file = fileFor("maintenance_contract", row.id);
      records.push({
        id: row.id,
        documentType: "maintenance_contract",
        pdfPath: file?.path ?? null,
        revisions: file?.revisions ?? 0,
        editHref: `/templates/maintenance-contract/${row.id}`,
        type: "عقد صيانة",
        number: row.contract_number ? `عقد ${row.contract_number}` : "—",
        date: row.start_date ?? "",
        customer: row.customer_name,
        detail: `${items.length} بند${row.invoice_number ? ` — فاتورة ${row.invoice_number}` : ""}`,
        createdAt: row.created_at,
      });
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="نماذج جاهزة"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">مستندات الشركة</p>
          <h2>نماذج جاهزة</h2>
          <p className="qp-sub">نماذج رسمية بهوية شركتك تُصدر وتُطبع مباشرة.</p>
        </div>
      </div>

      <section className="templates-grid" aria-label="النماذج المتاحة">
        {readyTemplates.map((template) => {
          const Icon = template.icon;
          if (template.href) {
            return (
              <Link className="template-card" href={template.href} key={template.key}>
                <span className="template-card-icon" aria-hidden="true">
                  <Icon size={22} />
                </span>
                <div className="template-card-body">
                  <h3>{template.title}</h3>
                  <p>{template.description}</p>
                </div>
              </Link>
            );
          }
          return (
            <article className="template-card is-soon" key={template.key}>
              <span className="template-card-icon" aria-hidden="true">
                <Icon size={22} />
              </span>
              <div className="template-card-body">
                <h3>{template.title}</h3>
                <p>{template.description}</p>
              </div>
              <span className="template-card-badge">قريبًا</span>
            </article>
          );
        })}
      </section>

      <section aria-label="المستندات الصادرة" style={{ marginTop: 32 }}>
        <div className="qp-page-head">
          <div>
            <p className="qp-kicker">سجل النماذج</p>
            <h3>المستندات الصادرة</h3>
            <p className="muted">كل سند قبض ومحضر استلام وخطاب ضمان تم حفظه، مرتبًا من الأحدث.</p>
          </div>
        </div>
        {canView ? (
          <>
            {filesReadError && (
              <p className="form-message" role="alert">
                تعذر قراءة ملفات PDF المحفوظة، لذلك تظهر السجلات دون روابط الملفات: {filesReadError}
              </p>
            )}
            <TemplatesArchive records={records} />
          </>
        ) : (
          <p className="form-message" role="status">ليست لديك صلاحية عرض المستندات.</p>
        )}
      </section>
    </QuoteWorkspace>
  );
}
