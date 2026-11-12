import Link from "next/link";
import { connection } from "next/server";
import { SalesImportWizard } from "@/components/sales-import-wizard";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getSalesInvoiceContext } from "@/lib/sales/server";
import { isQuotesSchemaMissing } from "@/lib/quotes/server";

export const instant = false;

export default async function ImportSalesPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const source = params.source === "other" ? "other" : "daftra";
  const context = await getSalesInvoiceContext();
  const [customersResult, productsResult, settingsResult] = await Promise.all([
    context.supabase
      .from("customers")
      .select("id, name, email, phone, tax_number, source_system, source_customer_id")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(1000),
    context.supabase
      .from("products")
      .select("id, sku, barcode, name_ar, unit")
      .eq("organization_id", context.organizationId)
      .eq("is_active", true)
      .order("name_ar")
      .limit(1000),
    context.supabase
      .from("quote_settings")
      .select("currency_code")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
  ]);
  const schemaMissing = [customersResult, productsResult, settingsResult].some(
    (result) => result.error && isQuotesSchemaMissing(result.error),
  );
  for (const [label, result] of [
    ["العملاء", customersResult],
    ["المنتجات", productsResult],
    ["إعدادات الشركة", settingsResult],
  ] as const) {
    if (result.error && !isQuotesSchemaMissing(result.error)) {
      throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
    }
  }

  return (
    <QuoteWorkspace activeSection="sales" companyName={context.organizationName} displayName={context.displayName} email={context.email} title="استيراد فواتير المبيعات">
      <header className="sales-heading">
        <div><p className="eyebrow"><Link href="/sales">← فواتير المبيعات</Link></p><h2>استيراد فواتير المبيعات</h2><p>استيراد أرشيفي فقط؛ لا يعدّل ARQO V الفواتير في المصدر.</p></div>
        <div className="sales-heading-actions">
          <Link className={`button${source === "daftra" ? " button-primary" : ""}`} href="/sales/import?source=daftra">دفترة</Link>
          <Link className={`button${source === "other" ? " button-primary" : ""}`} href="/sales/import?source=other">مصدر آخر</Link>
        </div>
      </header>
      {schemaMissing ? (
        <section className="quote-migration-notice"><h3>قاعدة بيانات المبيعات والعملاء تحتاج تهيئة</h3><p>طبّق ترحيلات عروض الأسعار والمنتجات والمبيعات وإدارة العملاء بالترتيب.</p></section>
      ) : (
        <SalesImportWizard
          currencyCode={settingsResult.data?.currency_code ?? "SAR"}
          customers={customersResult.data ?? []}
          products={productsResult.data ?? []}
          source={source}
        />
      )}
    </QuoteWorkspace>
  );
}
