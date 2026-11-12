import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductArchiveButton } from "@/components/product-archive-button";
import { ProductDeleteButton } from "@/components/product-delete-button";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canDeleteProduct, canEditProduct, canViewProducts } from "@/lib/catalog/permissions";
import { getProductDetails } from "@/lib/products/server";
import { effectiveTaxRate } from "@/lib/products/validation";

export const instant = false;

const typeNames = { product: "منتج", service: "خدمة" } as const;

export default async function ProductDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const data = await getProductDetails(id);
  if (!canViewProducts(data)) notFound();
  if (data.schemaMissing) {
    return (
      <QuoteWorkspace activeSection="products" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="المنتجات">
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>مكتبة المنتجات تحتاج تهيئة</h3>
            <p>طبّق ترحيل مكتبة المنتجات لعرض التفاصيل.</p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }
  if (!data.product) notFound();

  const { product, analytics } = data;
  const tax = effectiveTaxRate(product, data.defaultTaxRate);
  const currencyCode = product.currency_code;

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title={product.name_ar}
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products">← المنتجات</Link></p>
          <h2>
            <span className="product-thumb large" aria-hidden="true">{product.name_ar.slice(0, 1)}</span>
            {product.name_ar}
          </h2>
          <p>
            {product.sku ? `SKU: ${product.sku}` : "بدون SKU"} · {product.barcode ? `باركود: ${product.barcode}` : "بدون باركود"} ·{" "}
            {typeNames[product.product_type]}
          </p>
        </div>
        <div className="sales-heading-actions">
          <span className={`quote-status ${product.is_active ? "status-paid" : "status-cancelled"}`}>
            {product.is_active ? "نشط" : "مؤرشف"}
          </span>
          {canEditProduct(data) && (
            <Link className="button button-primary" href={`/products/${product.id}/edit`}>تعديل</Link>
          )}
          {canEditProduct(data) && <ProductArchiveButton archived={!product.is_active} productId={product.id} />}
          {canDeleteProduct(data) && (
            <ProductDeleteButton productId={product.id} productName={product.name_ar} redirectTo="/products" />
          )}
        </div>
      </header>

      <section className="sales-stats-grid" aria-label="الأسعار">
        <Stat label="الكمية" value={`${number(Number(product.quantity))} ${product.unit}`} />
        <Stat label="سعر البيع" value={currency(product.sale_price, currencyCode)} />
        <Stat label="سعر الشراء" value={currency(product.cost_price, currencyCode)} />
        <Stat label="الضريبة" value={tax === null ? "حسب الإعدادات" : `${tax}%`} />
        <Stat label="الخصم الافتراضي" value={product.default_discount_type === "percent" ? `${product.default_discount_value}%` : currency(product.default_discount_value, currencyCode)} />
      </section>

      <div className="sales-detail-grid">
        <section className="quote-table-panel">
          <header className="sales-table-heading"><div><h3>بيانات المنتج</h3></div></header>
          <dl className="sales-detail-list">
            <div><dt>التصنيف</dt><dd>{product.product_categories?.name ?? "—"}</dd></div>
            <div><dt>وحدة القياس</dt><dd>{product.unit}</dd></div>
            <div><dt>المورد الافتراضي</dt><dd>{product.suppliers?.name ?? "—"}</dd></div>
            <div><dt>الوصف</dt><dd>{product.description ?? "—"}</dd></div>
            <div><dt>ملاحظات داخلية</dt><dd>{product.internal_notes ?? "—"}</dd></div>
            <div><dt>تاريخ الإنشاء</dt><dd>{formatDateTime(product.created_at)}</dd></div>
            <div><dt>آخر تعديل</dt><dd>{formatDateTime(product.updated_at)}</dd></div>
          </dl>
        </section>

        <section className="quote-table-panel">
          <header className="sales-table-heading">
            <div><h3>السجل التحليلي</h3><span>من البيانات المسجلة فقط</span></div>
          </header>
          <dl className="sales-detail-list">
            <div><dt>مرات الاستخدام في عروض الأسعار</dt><dd>{number(analytics.quoteUsageCount)}</dd></div>
            <div><dt>الكميات المباعة (فواتير دفترة)</dt><dd>{number(analytics.soldQuantity)}</dd></div>
            <div><dt>قيمة المبيعات (فواتير دفترة)</dt><dd>{currency(analytics.soldValue, currencyCode)}</dd></div>
            <div><dt>آخر سعر بيع مسجل</dt><dd>{analytics.lastSalePrice === null ? "—" : currency(analytics.lastSalePrice, currencyCode)}</dd></div>
            <div><dt>المشتريات</dt><dd>تُحسب بعد ربط بنود فواتير المشتريات بالمنتجات</dd></div>
          </dl>
          <p className="product-form-note">
            الأسعار أعلاه هي الأسعار الحالية في المكتبة. الأسعار التاريخية محفوظة داخل كل عرض سعر وفاتورة.
          </p>
        </section>
      </div>
    </QuoteWorkspace>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <article className="quote-stat-card">
      <span className="quote-stat-label">{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function currency(value: string | number, code = "SAR") {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: code, maximumFractionDigits: 2 }).format(Number(value));
}

function number(value: string | number) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn").format(Number(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
