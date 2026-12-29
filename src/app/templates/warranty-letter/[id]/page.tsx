import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { WarrantyLetterForm } from "@/components/warranty-letter-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { loadTemplateCustomers } from "@/lib/templates/customers-server";

export const instant = false;

type Letterhead = Record<string, string | undefined>;

export default async function EditWarrantyLetterPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");
  const canCreate = context.permissions.includes("documents.create");
  if (!canView) notFound();

  const [{ data: record }, { data: settings }, { data: organization }] = await Promise.all([
    context.supabase
      .from("warranty_letters")
      .select("id, customer_name, invoice_number, invoice_date, issue_date, devices, warranty_years, maintenance_years, signatory_name")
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
    logoUrl: settings?.logo_url ?? null,
    signatoryDefault: context.displayName.includes("@") ? "" : context.displayName,
  };

  const devices = Array.isArray(record.devices) ? record.devices : [];

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="تعديل خطاب ضمان"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">نماذج جاهزة</p>
          <h2>تعديل خطاب ضمان</h2>
          <p className="qp-sub">
            عند الحفظ تُحدَّث بيانات الخطاب، وتُضاف نسخة PDF جديدة إلى الأرشيف. النسخ السابقة تبقى محفوظة.{" "}
            <Link href="/templates">العودة إلى النماذج</Link>
          </p>
        </div>
      </div>

      <WarrantyLetterForm
          customers={customers}
        canCreate={canCreate}
        company={company}
        initialDate={record.issue_date}
        organizationId={context.organizationId}
        record={{
          id: record.id,
          customerName: record.customer_name,
          invoiceNumber: record.invoice_number,
          invoiceDate: record.invoice_date,
          issueDate: record.issue_date,
          devices: devices.map((device: { name?: string; serial?: string }) => ({
            name: String(device.name ?? ""),
            serial: String(device.serial ?? ""),
          })),
          warrantyYears: String(record.warranty_years ?? 2),
          maintenanceYears: String(record.maintenance_years ?? 2),
          signatoryName: record.signatory_name ?? "",
        }}
      />
    </QuoteWorkspace>
  );
}
