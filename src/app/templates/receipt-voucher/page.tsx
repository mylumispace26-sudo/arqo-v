import { connection } from "next/server";
import { ReceiptVoucherForm } from "@/components/receipt-voucher-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { loadTemplateCustomers } from "@/lib/templates/customers-server";

export const instant = false;

type Letterhead = Record<string, string | undefined>;

export default async function ReceiptVoucherPage() {
  await connection();
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");
  const canCreate = context.permissions.includes("documents.create");

  const [{ data: settings }, { data: organization }, { data: last }] = await Promise.all([
    context.supabase
      .from("quote_settings")
      .select("letterhead")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
    context.supabase
      .from("organizations")
      .select("name, tax_number, commercial_registration, address, city")
      .eq("id", context.organizationId)
      .maybeSingle(),
    canView
      ? context.supabase
          .from("receipt_vouchers")
          .select("voucher_number")
          .eq("organization_id", context.organizationId)
          .order("voucher_number", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const customers = await loadTemplateCustomers(context.supabase, context.organizationId);
  const lh: Letterhead = (settings?.letterhead as Letterhead | null) ?? {};
  const address = [organization?.address, organization?.city].filter(Boolean).join("، ");
  const company = {
    nameAr: lh.name_ar || organization?.name || context.organizationName,
    taxAr: lh.tax_ar || organization?.tax_number || "",
    crAr: lh.cr_ar || organization?.commercial_registration || "",
    addressAr: lh.address_ar || address,
  };

  const nextNumber = (last?.voucher_number ?? 0) + 1;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="سند قبض"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">نماذج جاهزة</p>
          <h2>سند قبض</h2>
          <p className="qp-sub">
            أدخل بيانات السند، وسيُكتب المبلغ بالكلمات تلقائيًا. عند الحفظ يُسجَّل السند ويفتح مربع الطباعة، واختر «حفظ كـ PDF».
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
        <ReceiptVoucherForm
          customers={customers}
          canCreate={canCreate}
          company={company}
          initialDate={today}
          initialNumber={nextNumber}
          organizationId={context.organizationId}
        />
      )}
    </QuoteWorkspace>
  );
}
