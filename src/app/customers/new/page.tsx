import Link from "next/link";
import { connection } from "next/server";
import { CustomerForm } from "@/components/customer-form";
import { canCreateCustomer } from "@/lib/catalog/permissions";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getCustomerFormContext } from "@/lib/customers/server";

export const instant = false;

export default async function NewCustomerPage() {
  await connection();
  const data = await getCustomerFormContext();
  return (
    <QuoteWorkspace activeSection="customers" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="إضافة عميل">
      <header className="sales-heading">
        <div><p className="eyebrow"><Link href="/customers">← العملاء</Link></p><h2>إضافة عميل</h2><p>أدخل بيانات الاتصال الأساسية، ويمكنك استكمال التفاصيل لاحقًا.</p></div>
      </header>
      {data.schemaMissing ? <MigrationNotice /> : canCreateCustomer(data) ? <CustomerForm customer={null} /> : (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">♙</span>
          <div>
            <h3>لا تملك صلاحية إضافة العملاء</h3>
            <p>اطلب من مالك الشركة أو المدير منحك صلاحية إضافة العملاء.</p>
          </div>
        </section>
      )}
    </QuoteWorkspace>
  );
}

function MigrationNotice() {
  return <section className="quote-migration-notice"><span className="module-intro-icon">♙</span><div><h3>قاعدة بيانات العملاء تحتاج تهيئة</h3><p>طبّق ترحيل إدارة العملاء في قاعدة التطوير قبل إضافة العملاء.</p><Link className="button" href="/customers">العودة إلى العملاء</Link></div></section>;
}
