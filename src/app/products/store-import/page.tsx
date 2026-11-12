import Link from "next/link";
import { connection } from "next/server";
import { ProductStoreImport } from "@/components/product-store-import";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateProduct } from "@/lib/catalog/permissions";
import { getProductFormContext } from "@/lib/products/server";

export const instant = false;

export default async function ProductStoreImportPage() {
  await connection();
  const data = await getProductFormContext();

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="استيراد المنتجات من المتجر"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products">← المنتجات</Link></p>
          <h2>استيراد المنتجات من المتجر</h2>
          <p>
            يستورد الأسماء والأسعار والصور من متجر مدماك فيجن. الأسعار كما تظهر في المتجر قبل الضريبة،
            وتُطبَّق ضريبة الشركة عند إضافة المنتج إلى العروض.
          </p>
        </div>
      </header>
      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>مكتبة المنتجات تحتاج تهيئة</h3>
            <p>طبّق ترحيل مكتبة المنتجات والصور قبل الاستيراد.</p>
          </div>
        </section>
      ) : canCreateProduct(data) ? (
          <ProductStoreImport />
        ) : (
          <section className="quote-migration-notice">
            <span className="module-intro-icon">◇</span>
            <div>
              <h3>لا تملك صلاحية استيراد المنتجات</h3>
              <p>الاستيراد يضيف منتجات جديدة، ويتطلب صلاحية إضافة المنتجات.</p>
            </div>
          </section>
        )}
    </QuoteWorkspace>
  );
}
