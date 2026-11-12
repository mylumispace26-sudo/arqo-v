import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { CustomerForm } from "@/components/customer-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canEditCustomer } from "@/lib/catalog/permissions";
import { getCustomerFormContext } from "@/lib/customers/server";

export const instant = false;

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getCustomerFormContext(id);
  if (!data.schemaMissing && !data.customer) notFound();
  return (
    <QuoteWorkspace activeSection="customers" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="تعديل بيانات العميل">
      <header className="sales-heading">
        <div><p className="eyebrow"><Link href={data.customer ? `/customers/${data.customer.id}` : "/customers"}>← ملف العميل</Link></p><h2>تعديل بيانات العميل</h2><p>حدّث بيانات العميل دون التأثير على نسخ بيانات المستندات السابقة.</p></div>
      </header>
      {data.schemaMissing ? (
        <section className="quote-migration-notice"><h3>قاعدة بيانات العملاء تحتاج تهيئة</h3><p>طبّق ترحيل إدارة العملاء في قاعدة التطوير.</p></section>
      ) : <CustomerForm customer={data.customer} readOnly={!canEditCustomer(data)} />}
    </QuoteWorkspace>
  );
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
