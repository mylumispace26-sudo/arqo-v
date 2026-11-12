import Link from "next/link";
import { QuoteSettingsForm } from "@/components/quote-settings-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";

export const instant = false;

export default async function QuoteSettingsPage() {
  const context = await getQuoteWorkspace();
  const [settingsResult, companyResult] = await Promise.all([
    context.supabase
      .from("quote_settings")
      .select(
        "number_prefix, number_padding, currency_code, default_tax_rate, default_terms, company_email, company_phone, company_address, logo_url, brand_color, show_sku, show_discount, show_tax, footer, company_name_en, letterhead",
      )
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
    context.supabase
      .from("organizations")
      .select("name, contact_email, contact_phone, address, logo_url")
      .eq("id", context.organizationId)
      .maybeSingle(),
  ]);
  const { data: settings, error } = settingsResult;

  if (error && !isQuotesSchemaMissing(error)) {
    throw new Error(`تعذر تحميل إعدادات العروض: ${error.message}`);
  }
  if (error) {
    return (
      <main className="quote-setup-message">
        <h1>قاعدة بيانات عروض الأسعار غير مهيأة</h1>
        <p>طبّق ترحيل عروض الأسعار في قاعدة التطوير أولًا، ثم أعد المحاولة.</p>
        <Link className="button button-primary" href="/quotes">العودة للعروض</Link>
      </main>
    );
  }
  if (!settings) {
    throw new Error("إعدادات عروض الأسعار غير موجودة لملف الشركة.");
  }
  if (companyResult.error) {
    throw new Error(`تعذر تحميل بيانات الشركة: ${companyResult.error.message}`);
  }
  if (!companyResult.data) {
    throw new Error("ملف الشركة غير موجود.");
  }

  return (
    <QuoteWorkspace
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="إعدادات عروض الأسعار"
    >
      <header className="quote-editor-heading">
        <div>
          <Link className="quote-back-link" href="/quotes">← العودة للعروض</Link>
          <h2>تخصيص عرض السعر</h2>
          <p>إعدادات الترقيم والعملة والهوية التي تُحفظ كنسخة داخل كل عرض جديد.</p>
        </div>
      </header>
      <QuoteSettingsForm
        canManage={context.role === "owner" || context.permissions.includes("company.manage")}
        company={companyResult.data}
        settings={settings}
      />
    </QuoteWorkspace>
  );
}
