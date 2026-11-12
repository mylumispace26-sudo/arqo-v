import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductForm } from "@/components/product-form";
import { ProductImageField } from "@/components/product-image-field";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canEditProduct, canViewProducts } from "@/lib/catalog/permissions";
import { getProductDetails, getProductFormContext } from "@/lib/products/server";

export const instant = false;

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const [details, form] = await Promise.all([getProductDetails(id), getProductFormContext()]);
  if (!canViewProducts(form) || !details.product) notFound();
  const readOnly = !canEditProduct(form);

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={form.organizationName}
      displayName={form.displayName}
      email={form.email}
      title={`تعديل ${details.product.name_ar}`}
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href={`/products/${id}`}>← تفاصيل المنتج</Link></p>
          <h2>تعديل {details.product.name_ar}</h2>
          <p>التعديل يطبّق على المنتج في المكتبة فقط، ولا يغيّر الأسعار المحفوظة في المستندات القديمة.</p>
        </div>
      </header>
      <section className="product-form-section">
        <h3>صورة المنتج</h3>
        <ProductImageField
          imageUrl={details.imageUrl}
          productId={id}
          productName={details.product.name_ar}
          readOnly={readOnly}
        />
      </section>
      <ProductForm
        categories={form.categories}
        currencyCode={form.currencyCode}
        defaultTaxRate={form.defaultTaxRate}
        product={details.product}
        readOnly={readOnly}
        suppliers={form.suppliers}
      />
    </QuoteWorkspace>
  );
}

function isUuid(value?: string) {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}
