import Link from "next/link";
import { connection } from "next/server";
import { Archive, ClipboardCheck, HandCoins, ShieldCheck, type LucideIcon } from "lucide-react";
import { QuoteWorkspace } from "@/components/quote-workspace";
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
    key: "archive",
    title: "أرشيف النماذج",
    description: "كل السندات والمحاضر وخطابات الضمان الصادرة، مع تصدير إلى Excel.",
    icon: Archive,
    href: "/templates/archive",
  },
];

export default async function TemplatesPage() {
  await connection();
  const context = await getQuoteWorkspace();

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
    </QuoteWorkspace>
  );
}
