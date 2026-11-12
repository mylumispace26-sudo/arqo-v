import Link from "next/link";
import { PurchaseImportWizard } from "@/components/purchase-import-wizard";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";

export const instant = false;

export default async function PurchaseImportPage() {
  const context = await getQuoteWorkspace();

  return (
    <QuoteWorkspace
      activeSection="purchases"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="استيراد فواتير المشتريات"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">
            <Link href="/purchases">← فواتير المشتريات</Link>
          </p>
          <h2>استيراد فواتير المشتريات</h2>
          <p>
            الاستيراد من ملفات دفترة الرسمية فقط. الفاتورة المستوردة مرتبطة بمعرفها الأصلي، فإعادة استيراد
            الملف تحدّث الفاتورة ولا تكررها.
          </p>
        </div>
      </header>
      <PurchaseImportWizard />
    </QuoteWorkspace>
  );
}
