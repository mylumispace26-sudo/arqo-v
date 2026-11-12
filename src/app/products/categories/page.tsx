import Link from "next/link";
import { canCreateProduct, canDeleteProduct, canEditProduct } from "@/lib/catalog/permissions";
import { connection } from "next/server";
import { CategoryManager } from "@/components/category-manager";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getProductFormContext } from "@/lib/products/server";

export const instant = false;

export default async function ProductCategoriesPage() {
  await connection();
  const data = await getProductFormContext();

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="تصنيفات المنتجات"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products">← المنتجات</Link></p>
          <h2>تصنيفات المنتجات</h2>
          <p>التصنيف غير المستخدم يُحذف، والتصنيف المرتبط بمنتجات يُؤرشف للحفاظ على السجلات.</p>
        </div>
      </header>
      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>مكتبة المنتجات تحتاج تهيئة</h3>
            <p>طبّق ترحيل مكتبة المنتجات لإدارة التصنيفات.</p>
          </div>
        </section>
      ) : (
        <section className="quote-table-panel">
          <CategoryManager
            canCreate={canCreateProduct(data)}
            canDelete={canDeleteProduct(data)}
            canEdit={canEditProduct(data)}
            categories={data.categories}
          />
        </section>
      )}
    </QuoteWorkspace>
  );
}
