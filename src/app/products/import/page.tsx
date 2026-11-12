import Link from "next/link";
import { connection } from "next/server";
import { ProductImportCreate } from "@/components/product-import-create";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { canCreateProduct, canViewProducts } from "@/lib/catalog/permissions";
import { getProductFormContext } from "@/lib/products/server";

export const instant = false;

const statusLabels: Record<string, string> = {
  draft: "مسودة",
  review: "قيد المراجعة",
  importing: "جارٍ الاستيراد",
  completed: "مكتمل",
  cancelled: "ملغاة",
};

export default async function ProductImportListPage() {
  await connection();
  const data = await getProductFormContext();
  const canView = canViewProducts(data);
  const canCreate = canCreateProduct(data);

  const { data: jobs, error } = canView
    ? await data.supabase
        .from("product_import_jobs")
        .select("id, title, status, imported_count, created_at, completed_at")
        .order("created_at", { ascending: false })
        .limit(100)
    : { data: [], error: null };

  return (
    <QuoteWorkspace
      activeSection="products"
      companyName={data.organizationName}
      displayName={data.displayName}
      email={data.email}
      title="استيراد المنتجات من PDF"
    >
      <header className="sales-heading">
        <div>
          <p className="eyebrow"><Link href="/products">← المنتجات</Link></p>
          <h2>استيراد المنتجات من ملفات PDF</h2>
          <p>
            ارفع عروض الموردين والكتالوجات وقوائم الأسعار. يستخرج النظام المنتجات والأسعار والصور مع رقم الصفحة لكل معلومة،
            ثم تراجعها وتعتمدها. لا يُضاف أي منتج قبل اعتمادك الصريح.
          </p>
        </div>
      </header>

      {!canView ? (
        <section className="quote-migration-notice">
          <span className="module-intro-icon">◇</span>
          <div>
            <h3>لا تملك صلاحية عرض المنتجات</h3>
            <p>اطلب من مالك الشركة صلاحية عرض المنتجات.</p>
          </div>
        </section>
      ) : (
        <>
          {canCreate && (
            <section className="account-card product-import-new">
              <h3>عملية استيراد جديدة</h3>
              <ProductImportCreate />
            </section>
          )}
          <section className="account-card">
            <h3>العمليات السابقة</h3>
            {error && <p className="assistant-error" role="alert">تعذر تحميل العمليات: {error.message}</p>}
            {jobs && jobs.length > 0 ? (
              <div className="product-import-table-wrap">
                <table className="product-import-table">
                  <thead>
                    <tr>
                      <th>العملية</th>
                      <th>الحالة</th>
                      <th>المنتجات المستوردة</th>
                      <th>تاريخ الإنشاء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job) => (
                      <tr key={job.id}>
                        <td><Link href={`/products/import/${job.id}`}>{job.title}</Link></td>
                        <td>{statusLabels[job.status] ?? job.status}</td>
                        <td>{job.imported_count}</td>
                        <td>{new Date(job.created_at).toLocaleDateString("ar-SA-u-nu-latn")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">لا توجد عمليات استيراد بعد.</p>
            )}
          </section>
        </>
      )}
    </QuoteWorkspace>
  );
}
