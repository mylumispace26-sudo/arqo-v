import Link from "next/link";
import { connection } from "next/server";
import { ProductImportReview, type ReviewItem } from "@/components/product-import-review";
import { ProductImportUpload } from "@/components/product-import-upload";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateProduct, canViewProducts } from "@/lib/catalog/permissions";
import { getProductFormContext } from "@/lib/products/server";

export const instant = false;

const statusLabels: Record<string, string> = {
  draft: "مسودة: أضف ملفات PDF ثم عالجها",
  review: "قيد المراجعة: راجع البنود ثم اعتمد",
  importing: "جارٍ الاستيراد",
  completed: "مكتمل",
  cancelled: "ملغاة",
};

export default async function ProductImportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const data = await getProductFormContext();
  const canView = canViewProducts(data);
  const canCreate = canCreateProduct(data);

  if (!canView || !/^[0-9a-f-]{36}$/i.test(id)) {
    return (
      <QuoteWorkspace activeSection="products" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="استيراد المنتجات">
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>{canView ? "عملية الاستيراد غير موجودة" : "لا تملك صلاحية عرض المنتجات"}</h3>
            <p><Link href="/products/import">العودة إلى الاستيراد</Link></p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }

  const [jobResult, filesResult, itemsResult] = await Promise.all([
    data.supabase
      .from("product_import_jobs")
      .select("id, title, status, default_currency_code, imported_count, created_at")
      .eq("id", id)
      .maybeSingle(),
    data.supabase
      .from("product_import_files")
      .select("id, file_name, size_bytes, page_count, status, scanned_pages, error_message, created_at")
      .eq("job_id", id)
      .order("created_at"),
    data.supabase
      .from("product_import_items")
      .select("*")
      .eq("job_id", id)
      .order("page_number")
      .order("row_index")
      .limit(2000),
  ]);
  const firstError = jobResult.error ?? filesResult.error ?? itemsResult.error;
  if (firstError) throw new Error(`تعذر تحميل عملية الاستيراد: ${firstError.message}`);
  const job = jobResult.data;
  if (!job) {
    return (
      <QuoteWorkspace activeSection="products" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="استيراد المنتجات">
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>عملية الاستيراد غير موجودة</h3>
            <p><Link href="/products/import">العودة إلى الاستيراد</Link></p>
          </div>
        </section>
      </QuoteWorkspace>
    );
  }

  const files = filesResult.data ?? [];
  const rawItems = itemsResult.data ?? [];
  const matchIds = [...new Set(rawItems.map((item) => item.matched_product_id).filter((value): value is string => Boolean(value)))];
  const { data: matchedProducts } = matchIds.length
    ? await data.supabase.from("products").select("id, name_ar").in("id", matchIds)
    : { data: [] as { id: string; name_ar: string }[] };
  const matchNames = new Map((matchedProducts ?? []).map((product) => [product.id, product.name_ar]));

  const items: ReviewItem[] = rawItems.map((item) => ({
    id: item.id,
    page_number: item.page_number,
    row_index: item.row_index,
    name_ar: item.name_ar,
    name_en: item.name_en,
    sku: item.sku,
    model: item.model,
    barcode: item.barcode,
    description: item.description,
    category_name: item.category_name,
    manufacturer: item.manufacturer,
    supplier_name: item.supplier_name,
    purchase_price: item.purchase_price === null ? null : Number(item.purchase_price),
    sale_price: item.sale_price === null ? null : Number(item.sale_price),
    currency_code: item.currency_code,
    tax_rate: item.tax_rate === null ? null : Number(item.tax_rate),
    tax_label: item.tax_label,
    unit: item.unit,
    quantity: item.quantity === null ? null : Number(item.quantity),
    specs: item.specs,
    dimensions: item.dimensions,
    weight: item.weight,
    warranty: item.warranty,
    confidence: Number(item.confidence),
    review_reasons: item.review_reasons ?? [],
    matched_product_id: item.matched_product_id,
    matched_product_name: item.matched_product_id ? matchNames.get(item.matched_product_id) ?? null : null,
    match_reason: item.match_reason,
    decision: item.decision,
    decision_error: item.decision_error,
    imported_at: item.imported_at,
    field_sources: item.field_sources as ReviewItem["field_sources"],
  }));

  const canUpload = canCreate && (job.status === "draft" || job.status === "review");

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title={`استيراد: ${job.title}`}
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products/import">← عمليات الاستيراد</Link></p>
          <h2>{job.title}</h2>
          <p>{statusLabels[job.status] ?? job.status} · العملة الافتراضية {job.default_currency_code} · المنتجات المستوردة {job.imported_count}</p>
        </div>
      </header>

      {canUpload && (
        <section className="account-card">
          <h3>ملفات PDF</h3>
          <ProductImportUpload existingFiles={files.length} jobId={id} />
        </section>
      )}

      <section className="account-card">
        <h3>الملفات في هذه العملية</h3>
        {files.length === 0 ? (
          <p className="muted">لم تُضف ملفات بعد.</p>
        ) : (
          <ul className="product-import-files">
            {files.map((file) => (
              <li key={file.id}>
                <strong>{file.file_name}</strong>
                <span className="muted"> · {file.page_count} صفحة · {(file.size_bytes / (1024 * 1024)).toFixed(1)} ميغابايت</span>
                <span className={`product-import-file-status is-${file.status}`}>
                  {file.status === "extracted" ? "تم الاستخراج" : file.status === "failed" ? "فشل الاستخراج" : "مرفوع"}
                </span>
                {file.scanned_pages > 0 && <span className="muted"> · {file.scanned_pages} صفحة ممسوحة تحتاج OCR</span>}
                {file.error_message && <div className="assistant-error">{file.error_message}</div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="account-card">
        <h3>مراجعة المنتجات</h3>
        {items.length === 0 ? (
          <p className="muted">لا توجد بنود مستخرجة بعد.</p>
        ) : (
          <ProductImportReview canEdit={canCreate} items={items} jobId={id} jobStatus={job.status} />
        )}
      </section>
    </QuoteWorkspace>
  );
}
