import Link from "next/link";
import { QuoteEditor } from "@/components/quote-editor";
import { getQuoteEditorData } from "@/lib/quotes/editor-data";
import { canCreateQuote } from "@/lib/quotes/permissions";

export const instant = false;

export default async function NewQuotePage() {
  const data = await getQuoteEditorData();
  if (data.schemaMissing) {
    return (
      <main className="quote-setup-message">
        <h1>قاعدة بيانات عروض الأسعار غير مهيأة</h1>
        <p>طبّق ترحيلات قاعدة البيانات بالترتيب الموضح في README (بما فيها ترحيلات إلغاء العرض ولغة المستند)، ثم أعد المحاولة.</p>
        <Link className="button button-primary" href="/quotes">العودة للعروض</Link>
      </main>
    );
  }

  return (
    <QuoteEditor
      key="new-quote"
      canSave={canCreateQuote(data)}
      companyName={data.organizationName}
      customers={data.customers}
      displayName={data.displayName}
      email={data.email}
      initialItems={[]}
      products={data.products}
      quote={null}
      settings={data.settings}
    />
  );
}
