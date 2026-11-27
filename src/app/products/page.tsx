import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { ProductDeleteButton } from "@/components/product-delete-button";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateProduct, canDeleteProduct, canEditProduct, canViewProducts } from "@/lib/catalog/permissions";
import { getProductList, type ProductSort } from "@/lib/products/server";
import { notFound } from "next/navigation";

export const instant = false;

const sortNames: Record<ProductSort, string> = {
  name_asc: "الاسم (أ-ي)",
  name_desc: "الاسم (ي-أ)",
  price_desc: "الأعلى سعرًا",
  price_asc: "الأقل سعرًا",
  created_desc: "الأحدث إضافة",
};

const statusNames = { active: "نشطة", archived: "مؤرشفة", all: "الكل" } as const;

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    type?: string;
    status?: string;
    sort?: string;
  }>;
}) {
  await connection();
  const params = await searchParams;
  const categoryId = isUuid(params.category) ? params.category : undefined;
  const productType = params.type === "product" || params.type === "service" ? params.type : undefined;
  const status = (Object.keys(statusNames) as Array<keyof typeof statusNames>).includes(
    params.status as keyof typeof statusNames,
  )
    ? (params.status as keyof typeof statusNames)
    : "active";
  const sort = (Object.keys(sortNames) as ProductSort[]).includes(params.sort as ProductSort)
    ? (params.sort as ProductSort)
    : "name_asc";
  const query = (params.q ?? "").trim().slice(0, 100);

  const data = await getProductList({ query, categoryId, productType, status, sort });
  if (!canViewProducts(data)) notFound();

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="المنتجات"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow">مكتبة مركزية</p>
          <h2>المنتجات والخدمات</h2>
          <p>مرجع موحد لعروض الأسعار والفواتير. تعديل السعر لا يغيّر المستندات القديمة.</p>
        </div>
        <div className="sales-heading-actions">
          {canCreateProduct(data) && <Link className="button" href="/products/store-import">استيراد من المتجر</Link>}
          {canCreateProduct(data) && <Link className="button" href="/products/import">استيراد من PDF</Link>}
          {canEditProduct(data) && <Link className="button" href="/products/categories">التصنيفات</Link>}
          {canCreateProduct(data) && <Link className="button button-primary" href="/products/new">إضافة منتج</Link>}
        </div>
      </header>

      {data.schemaMissing ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>مكتبة المنتجات تحتاج تهيئة</h3>
            <p>طبّق ترحيل <code>supabase/migrations/202611010005_product_library.sql</code> بعد ترحيلات الموردين.</p>
          </div>
        </section>
      ) : (
        <>
          <form action="/products" className="sales-filters">
            <label className="quote-search">
              <span aria-hidden="true">⌕</span>
              <input defaultValue={params.q} maxLength={100} name="q" placeholder="الاسم أو SKU أو الباركود" />
            </label>
            <select defaultValue={categoryId ?? ""} name="category" aria-label="التصنيف">
              <option value="">كل التصنيفات</option>
              {data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <select defaultValue={productType ?? ""} name="type" aria-label="النوع">
              <option value="">منتجات وخدمات</option>
              <option value="product">منتجات</option>
              <option value="service">خدمات</option>
            </select>
            <select defaultValue={status} name="status" aria-label="الحالة">
              {Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select defaultValue={sort} name="sort" aria-label="ترتيب">
              {Object.entries(sortNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button className="button quote-filter-button" type="submit">تطبيق</button>
          </form>

          <section className="quote-table-panel">
            <header className="sales-table-heading">
              <div>
                <h3>قائمة المنتجات</h3>
                <span>{data.products.length} نتيجة</span>
              </div>
            </header>
            {data.products.length ? (
              <div className="quote-table-scroll">
                <table className="quote-table product-compact-table">
                  <thead>
                    <tr>
                      <th className="product-col-image">الصورة</th>
                      <th>المنتج</th>
                      <th>الكمية</th>
                      <th>السعر</th>
                      <th className="product-col-actions"><span className="sr-only">إجراءات</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.map((product) => {
                      const imageUrl = product.image_path ? data.imageUrls[product.image_path] : undefined;
                      return (
                        <tr className={product.is_active ? undefined : "is-archived"} key={product.id}>
                          <td className="product-col-image">
                            <Link aria-label={product.name_ar} href={`/products/${product.id}`}>
                              {imageUrl ? (
                                <Image alt="" className="product-list-image" height={56} src={imageUrl} unoptimized width={56} />
                              ) : (
                                <span className="product-thumb large" aria-hidden="true">{product.name_ar.slice(0, 1)}</span>
                              )}
                            </Link>
                          </td>
                          <td>
                            <Link className="quote-number-link" href={`/products/${product.id}`}>{product.name_ar}</Link>
                            {!product.is_active && <small className="product-archived-tag">مؤرشف</small>}
                          </td>
                          <td className="sales-number">{quantityText(product.quantity)} <small>{product.unit}</small></td>
                          <td className="sales-number">{currency(product.sale_price, product.currency_code)}</td>
                          <td className="product-col-actions">
                            {canEditProduct(data) && (
                              <Link aria-label={`تعديل ${product.name_ar}`} className="product-row-edit" href={`/products/${product.id}/edit`}>
                                تعديل
                              </Link>
                            )}
                            {canDeleteProduct(data) && (
                              <ProductDeleteButton compact productId={product.id} productName={product.name_ar} />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="quote-empty-state">
                <span className="quote-empty-icon">◇</span>
                <h3>{data.products.length || query || categoryId ? "لا توجد نتائج مطابقة" : "لا توجد منتجات بعد"}</h3>
                <p>أضف أول منتج أو خدمة لتظهر في عروض الأسعار والفواتير.</p>
                {canCreateProduct(data) && <Link className="button button-primary" href="/products/new">إضافة منتج</Link>}
              </div>
            )}
          </section>
          {data.products.length === 1000 && (
            <p className="sales-result-limit">تعرض أول 1000 نتيجة. استخدم البحث أو الفلاتر لتضييق القائمة.</p>
          )}
        </>
      )}
    </QuoteWorkspace>
  );
}

function quantityText(value: string | number) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { maximumFractionDigits: 3 }).format(Number(value ?? 0));
}

function currency(value: string | number, code = "SAR") {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
