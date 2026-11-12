import Link from "next/link";
import { connection } from "next/server";
import { CustomerImportWizard } from "@/components/customer-import-wizard";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateCustomer } from "@/lib/catalog/permissions";
import { getCustomerList } from "@/lib/customers/server";

export const instant = false;

export default async function ImportCustomersPage() {
  await connection();
  const data = await getCustomerList({ query: "", customerType: "", status: "all" });
  return (
    <QuoteWorkspace activeSection="customers" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="استيراد العملاء">
      <header className="sales-heading">
        <div><p className="eyebrow"><Link href="/customers">← العملاء</Link></p><h2>استيراد العملاء</h2><p>عاين البيانات واكتشف السجلات المتشابهة قبل إضافتها.</p></div>
      </header>
      {data.schemaMissing ? (
        <section className="quote-migration-notice"><h3>قاعدة بيانات العملاء تحتاج تهيئة</h3><p>طبّق ترحيل إدارة العملاء قبل استيراد البيانات.</p></section>
      ) : !canCreateCustomer(data) ? (
        <section className="quote-migration-notice"><h3>لا تملك صلاحية استيراد العملاء</h3><p>الاستيراد يضيف عملاء جددًا، ويتطلب صلاحية إضافة العملاء.</p></section>
      ) : <CustomerImportWizard customers={data.customers.map((customer) => ({
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        tax_number: customer.tax_number,
        source_system: customer.source_system,
        source_customer_id: customer.source_customer_id,
      }))} />}
    </QuoteWorkspace>
  );
}
