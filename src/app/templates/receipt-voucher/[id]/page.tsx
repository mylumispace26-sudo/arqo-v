import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ReceiptVoucherForm } from "@/components/receipt-voucher-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { loadTemplateCustomers } from "@/lib/templates/customers-server";

export const instant = false;

type Letterhead = Record<string, string | undefined>;

export default async function EditReceiptVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const context = await getQuoteWorkspace();
  const canView = context.permissions.includes("documents.view");
  const canCreate = context.permissions.includes("documents.create");
  if (!canView) notFound();

  const [{ data: voucher }, { data: settings }, { data: organization }] = await Promise.all([
    context.supabase
      .from("receipt_vouchers")
      .select("id, voucher_number, issue_date, customer_name, amount, reason")
      .eq("id", id)
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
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
  ]);
  if (!voucher) notFound();

  const customers = await loadTemplateCustomers(context.supabase, context.organizationId);
  const lh: Letterhead = (settings?.letterhead as Letterhead | null) ?? {};
  const address = [organization?.address, organization?.city].filter(Boolean).join("، ");
  const company = {
    nameAr: lh.name_ar || organization?.name || context.organizationName,
    taxAr: lh.tax_ar || organization?.tax_number || "",
    crAr: lh.cr_ar || organization?.commercial_registration || "",
    addressAr: lh.address_ar || address,
  };

  return (
    <QuoteWorkspace
      activeSection="templates"
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title="تعديل سند قبض"
    >
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">نماذج جاهزة</p>
          <h2>تعديل سند قبض رقم {String(voucher.voucher_number).padStart(6, "0")}</h2>
          <p className="qp-sub">
            عند الحفظ تُحدَّث بيانات السند، وتُضاف نسخة PDF جديدة إلى الأرشيف. النسخ السابقة تبقى محفوظة.{" "}
            <Link href="/templates">العودة إلى النماذج</Link>
          </p>
        </div>
      </div>

      <ReceiptVoucherForm
          customers={customers}
        canCreate={canCreate}
        company={company}
        initialDate={voucher.issue_date}
        initialNumber={voucher.voucher_number}
        organizationId={context.organizationId}
        record={{
          id: voucher.id,
          voucherNumber: voucher.voucher_number,
          issueDate: voucher.issue_date,
          customerName: voucher.customer_name,
          amount: String(voucher.amount),
          reason: voucher.reason ?? "",
        }}
      />
    </QuoteWorkspace>
  );
}
