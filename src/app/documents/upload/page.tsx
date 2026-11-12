import Link from "next/link";
import { connection } from "next/server";
import { InvoiceUploadForm } from "@/components/invoice-upload-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";

export const instant = false;

export default async function InvoiceUploadPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await connection();
  const params = await searchParams;
  const context = await getQuoteWorkspace();
  const kind = params.kind === "purchase" ? "purchase" : "sales";

  return (
    <QuoteWorkspace activeSection="sales" companyName={context.organizationName} displayName={context.displayName} email={context.email} title="رفع فاتورة PDF">
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/documents">← أرشيف الفواتير</Link></p>
          <h2>رفع فاتورة PDF</h2>
          <p>بعد الرفع تظهر بيانات الفاتورة للمراجعة. لا تُحفظ في الأرشيف قبل اعتمادك لها.</p>
        </div>
      </header>
      <InvoiceUploadForm initialKind={kind} />
    </QuoteWorkspace>
  );
}
