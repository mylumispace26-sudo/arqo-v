"use client";

import Link from "next/link";
import { useState } from "react";
import { importStoreProducts } from "@/app/products/actions";
import { parseStoreProductFile, type StoreImportParse, type StoreProduct } from "@/lib/products/store-import";

const batchSize = 10;

export function ProductStoreImport() {
  const [parsed, setParsed] = useState<StoreImportParse | null>(null);
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<{ created: number; skipped: number; failures: string[] } | null>(null);
  const [error, setError] = useState("");

  async function handleFile(file: File | undefined) {
    setParsed(null);
    setSummary(null);
    setError("");
    if (!file) return;
    setFileName(file.name);
    setParsed(parseStoreProductFile(await file.text()));
  }

  async function runImport(products: StoreProduct[]) {
    setRunning(true);
    setError("");
    setSummary(null);
    setProgress(0);
    const total = { created: 0, skipped: 0, failures: [] as string[] };
    for (let start = 0; start < products.length; start += batchSize) {
      const result = await importStoreProducts(products.slice(start, start + batchSize));
      if ("error" in result) {
        setError(result.error ?? "تعذر الاستيراد.");
        break;
      }
      total.created += result.created;
      total.skipped += result.skipped;
      total.failures.push(...result.failures);
      setProgress(Math.min(start + batchSize, products.length));
    }
    setRunning(false);
    setSummary(total);
  }

  const products = parsed?.products ?? [];

  return (
    <div className="store-import">
      <section className="quote-table-panel store-import-step">
        <header className="sales-table-heading">
          <div>
            <h3>1. اختر ملف المنتجات</h3>
            <span>ملف JSON من قراءة المتجر: الاسم والسعر وصورة كل منتج. المنتجات المسجلة بنفس الاسم تُتخطى.</span>
          </div>
        </header>
        <label className="purchase-file-picker">
          <input accept=".json,application/json" disabled={running} onChange={(event) => handleFile(event.target.files?.[0])} type="file" />
          <span>{fileName || "اختر ملف JSON"}</span>
        </label>
      </section>

      {parsed && (
        <section className="quote-table-panel store-import-step">
          <header className="sales-table-heading">
            <div>
              <h3>2. معاينة قبل الاستيراد</h3>
              <span>
                {products.length} منتج جاهز
                {parsed.issues.length ? ` · ${parsed.issues.length} تنبيه` : ""}
              </span>
            </div>
          </header>
          {parsed.issues.length > 0 && (
            <ul className="purchase-issue-list">
              {parsed.issues.slice(0, 20).map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          )}
          <div className="quote-table-scroll">
            <table className="quote-table">
              <thead>
                <tr><th>الصورة</th><th>المنتج</th><th>السعر</th></tr>
              </thead>
              <tbody>
                {products.slice(0, 8).map((product) => (
                  <tr key={product.id || product.name}>
                    <td>{product.image ? <span>✓ صورة</span> : <span>بدون صورة</span>}</td>
                    <td>{product.name}</td>
                    <td>{product.price}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {products.length > 8 && <p className="sales-result-limit">وعرض أول 8 منتجات من {products.length}.</p>}
          <div className="purchase-import-actions">
            <button className="button button-primary" disabled={running || !products.length} onClick={() => runImport(products)} type="button">
              {running ? `جارٍ الاستيراد… ${progress} / ${products.length}` : `استيراد ${products.length} منتج`}
            </button>
          </div>
        </section>
      )}

      {error && <p className="form-message error" role="alert">{error}</p>}
      {summary && (
        <section className="quote-table-panel store-import-step">
          <p className="form-message success" role="status">
            تم الاستيراد: {summary.created} جديد · {summary.skipped} متخطى (موجود مسبقًا).
          </p>
          {summary.failures.length > 0 && (
            <ul className="purchase-issue-list">
              {summary.failures.slice(0, 30).map((failure) => <li key={failure}>{failure}</li>)}
            </ul>
          )}
          <Link className="button" href="/products">عرض المنتجات</Link>
        </section>
      )}
    </div>
  );
}
