import { connection } from "next/server";
import { DeliveryReceiptForm } from "@/components/delivery-receipt-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { loadTemplateCustomers } from "@/lib/templates/customers-server";

export const instant = false;

type Letterhead = Record<string, string | undefined>;

export default async function DeliveryReceiptPage() {
  await connection();
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");
  const canCreate = context.permissions.includes("documents.create");

  const { data: settings } = await context.supabase
    .from("quote_settings")
    .select("letterhead, logo_url")
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  const { data: organization } = await context.supabase
    .from("organizations")
    .select("name, tax_number, commercial_registration, contact_phone")
    .eq("id", context.organizationId)
    .maybeSingle();

  const customers = await loadTemplateCustomers(context.supabase, context.organizationId);
  const lh: Letterhead = (settings?.letterhead as Letterhead | null) ?? {};
  const company = {
    nameAr: lh.name_ar || organization?.name || context.organizationName,
    nameEn: lh.name_en || "",
    crAr: lh.cr_ar || organization?.commercial_registration || "",
    taxAr: lh.tax_ar || organization?.tax_number || "",
    phone: lh.phone || organization?.contact_phone || "",
    logoUrl: settings?.logo_url ?? null,
    signatoryDefault: context.displayName.includes("@") ? "" : context.displayName,
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="محضر استلام"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">نماذج جاهزة</p>
          <h2>محضر استلام</h2>
          <p className="qp-sub">
            أدخل بيانات المحضر والبنود، وأضف عددًا غير محدود من البنود. عند الحفظ يفتح مربع الطباعة، واختر «حفظ كـ PDF».
          </p>
        </div>
      </div>

      {!canView ? (
        <section className="quote-migration-notice">
          <div>
            <h3>لا تملك صلاحية عرض المستندات</h3>
            <p>اطلب من مالك الشركة صلاحية المستندات.</p>
          </div>
        </section>
      ) : (
        <DeliveryReceiptForm
          customers={customers}
          canCreate={canCreate}
          company={company}
          initialDate={today}
          organizationId={context.organizationId}
        />
      )}
    </QuoteWorkspace>
  );
}
