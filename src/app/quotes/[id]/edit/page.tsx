import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { QuoteEditor } from "@/components/quote-editor";
import { getQuoteEditorData } from "@/lib/quotes/editor-data";
import { canEditQuote } from "@/lib/quotes/permissions";

export const instant = false;

export default async function EditQuotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getQuoteEditorData(id);
  if (data.schemaMissing) {
    return (
      <main className="quote-setup-message">
        <h1>قاعدة بيانات عروض الأسعار غير مهيأة</h1>
        <p>طبّق ترحيلات قاعدة البيانات بالترتيب الموضح في README (بما فيها ترحيلات إلغاء العرض ولغة المستند)، ثم أعد المحاولة.</p>
        <Link className="button button-primary" href="/quotes">العودة للعروض</Link>
      </main>
    );
  }
  if (!data.quote) notFound();
  if (data.quote.status !== "draft") redirect(`/quotes/${id}`);

  return (
    <QuoteEditor
      key={id}
      canSave={canEditQuote(data)}
      companyName={data.organizationName}
      customers={data.customers}
      displayName={data.displayName}
      email={data.email}
      initialItems={data.items}
      products={data.products}
      quote={data.quote}
      settings={data.settings}
    />
  );
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
