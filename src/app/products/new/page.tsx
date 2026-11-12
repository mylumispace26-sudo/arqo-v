import Link from "next/link";
import { connection } from "next/server";
import { ProductQuickForm } from "@/components/product-quick-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateProduct } from "@/lib/catalog/permissions";
import { getProductFormContext } from "@/lib/products/server";

export const instant = false;

export default async function NewProductPage() {
  await connection();
  const data = await getProductFormContext();

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="إضافة منتج"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products">← المنتجات</Link></p>
          <h2>إضافة منتج</h2>
          <p>الصورة والاسم والكمية. السعر وباقي البيانات تُعدَّل من صفحة المنتج عند الحاجة.</p>
        </div>
      </header>
      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>مكتبة المنتجات تحتاج تهيئة</h3>
            <p>طبّق ترحيل مكتبة المنتجات قبل إضافة منتج جديد.</p>
          </div>
        </section>
      ) : !canCreateProduct(data) ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>لا تملك صلاحية إضافة منتجات</h3>
            <p>اطلب من مالك الشركة أو المدير منحك صلاحية إضافة المنتجات.</p>
          </div>
        </section>
      ) : (
        <ProductQuickForm currencyCode={data.currencyCode} />
      )}
    </QuoteWorkspace>
  );
}
