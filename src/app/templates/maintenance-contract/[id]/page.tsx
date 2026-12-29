import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { MaintenanceContractForm, type MaintenanceContractRecord } from "@/components/maintenance-contract-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { loadTemplateCustomers } from "@/lib/templates/customers-server";

export const instant = false;

type Letterhead = Record<string, string | undefined>;

export default async function EditMaintenanceContractPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");
  const canCreate = context.permissions.includes("documents.create");
  if (!canView) notFound();

  const [{ data: record }, { data: settings }, { data: organization }] = await Promise.all([
    context.supabase
      .from("maintenance_contracts")
      .select(
        "id, contract_number, customer_name, customer_address, customer_phone, customer_email, invoice_number, start_date, end_date, sales_representative, annual_visits, contract_value, payment_method, items",
      )
      .eq("id", id)
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
    context.supabase
      .from("quote_settings")
      .select("letterhead, logo_url")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
    context.supabase
      .from("organizations")
      .select("name, tax_number, commercial_registration, contact_phone")
      .eq("id", context.organizationId)
      .maybeSingle(),
  ]);
  if (!record) notFound();
  const customers = await loadTemplateCustomers(context.supabase, context.organizationId);

  const lh: Letterhead = (settings?.letterhead as Letterhead | null) ?? {};
  const company = {
    nameAr: lh.name_ar || organization?.name || context.organizationName,
    nameEn: lh.name_en || "madmak vision for trading",
    crAr: lh.cr_ar || organization?.commercial_registration || "",
    taxAr: lh.tax_ar || organization?.tax_number || "",
    phone: lh.phone || organization?.contact_phone || "",
    address: lh.address || "",
    email: lh.email || "",
    logoUrl: settings?.logo_url ?? null,
  };

  const items = Array.isArray(record.items) ? record.items : [];
  const initial: MaintenanceContractRecord = {
    id: record.id,
    contractNumber: record.contract_number ?? "",
    customerName: record.customer_name ?? "",
    customerAddress: record.customer_address ?? "",
    customerPhone: record.customer_phone ?? "",
    customerEmail: record.customer_email ?? "",
    invoiceNumber: record.invoice_number ?? "",
    startDate: record.start_date ?? "",
    endDate: record.end_date ?? "",
    salesRepresentative: record.sales_representative ?? "",
    annualVisits: record.annual_visits == null ? "" : String(record.annual_visits),
    contractValue: record.contract_value == null ? "" : String(record.contract_value),
    paymentMethod: record.payment_method ?? "",
    items: items.map((item: Record<string, unknown>) => ({
      code: String(item.code ?? ""),
      name: String(item.name ?? ""),
      quantity: String(item.quantity ?? ""),
      unit: String(item.unit ?? ""),
      lot: String(item.lot ?? ""),
    })),
  };

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="تعديل عقد صيانة"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">نماذج جاهزة</p>
          <h2>تعديل عقد صيانة</h2>
          <p className="qp-sub">
            عند الحفظ تُحدَّث بيانات العقد، وتُضاف نسخة PDF جديدة إلى الأرشيف. النسخ السابقة تبقى محفوظة.{" "}
            <Link href="/templates">العودة إلى النماذج</Link>
          </p>
        </div>
      </div>

      <MaintenanceContractForm
        canCreate={canCreate}
        company={company}
        customers={customers}
        organizationId={context.organizationId}
        record={initial}
      />
    </QuoteWorkspace>
  );
}
