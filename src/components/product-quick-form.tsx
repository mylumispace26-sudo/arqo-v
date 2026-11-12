"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { saveProduct, uploadProductImage } from "@/app/products/actions";
import type { ProductFormInput } from "@/lib/products/validation";
import { validateProductImage } from "@/lib/products/image-rules";

// نموذج الإضافة السريعة: الصورة والاسم والكمية فقط. السعر يبدأ من 0 ويُعدَّل من صفحة المنتج.
const defaults: ProductFormInput = {
  name_ar: "",
  sku: "",
  barcode: "",
  description: "",
  unit: "قطعة",
  category_id: "",
  product_type: "product",
  sale_price: "",
  cost_price: "",
  currency_code: "SAR",
  default_discount_type: "fixed",
  default_discount_value: "",
  tax_mode: "default",
  tax_rate: "",
  supplier_id: "",
  internal_notes: "",
  is_active: true,
};

export function ProductQuickForm({ currencyCode }: { currencyCode: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // بعد حفظ المنتج تقتصر إعادة المحاولة على رفع الصورة حتى لا يُنشأ منتج مكرر.
  const [savedProductId, setSavedProductId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof ProductFormInput, string>>>({});

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function handleFileChange(nextFile: File | null) {
    setFile(nextFile);
    setPreviewUrl(nextFile ? URL.createObjectURL(nextFile) : null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFieldErrors({});

    if (file) {
      const imageError = validateProductImage(file);
      if (imageError) {
        setError(imageError);
        return;
      }
    }

    setPending(true);
    let productId = savedProductId;
    try {
      if (!productId) {
        const saved = await saveProduct(null, {
          ...defaults,
          name_ar: name,
          sale_price: "0",
          quantity,
          currency_code: currencyCode,
        });
        if (saved.error || !saved.id) {
          setError(saved.error ?? "تعذر حفظ المنتج.");
          setFieldErrors(saved.fieldErrors ?? {});
          return;
        }
        productId = saved.id;
        setSavedProductId(saved.id);
      }

      if (file) {
        const body = new FormData();
        body.append("image", file);
        const uploaded = await uploadProductImage(productId, body);
        if (uploaded.error) {
          setError(`تم حفظ المنتج لكن الصورة لم تُرفع: ${uploaded.error}. أعد المحاولة أو ارفعها من صفحة المنتج.`);
          return;
        }
      }

      router.push(`/products/${productId}`);
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : "تعذر إكمال حفظ المنتج.";
      setError(
        productId
          ? `تم حفظ المنتج لكن تعذر رفع الصورة: ${message}. أعد المحاولة أو ارفعها من صفحة المنتج.`
          : `تعذر حفظ المنتج: ${message}`,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="product-form product-quick-form" onSubmit={handleSubmit} noValidate>
      {error && <p className="form-message error" role="alert">{error}</p>}

      <section className="product-form-section">
        <div className="product-quick-grid">
          <label className="product-quick-image">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- معاينة محلية لملف لم يُرفع بعد
              <img alt="معاينة صورة المنتج" src={previewUrl} />
            ) : (
              <span aria-hidden="true">＋</span>
            )}
            <strong>{file ? "تغيير الصورة" : "صورة المنتج"}</strong>
            <small>JPG أو PNG أو WebP حتى 2 ميغابايت</small>
            <input
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => handleFileChange(event.target.files?.[0] ?? null)}
              type="file"
            />
          </label>
          <div className="product-quick-fields">
            <label className={`product-field${fieldErrors.name_ar ? " has-error" : ""}`}>
              <span>اسم المنتج</span>
              <input autoFocus disabled={Boolean(savedProductId)} onChange={(event) => setName(event.target.value)} required value={name} />
              {fieldErrors.name_ar && <small className="field-error">{fieldErrors.name_ar}</small>}
            </label>
            <label className={`product-field${fieldErrors.quantity ? " has-error" : ""}`}>
              <span>الكمية</span>
              <input disabled={Boolean(savedProductId)} inputMode="decimal" onChange={(event) => setQuantity(event.target.value)} placeholder="0" value={quantity} />
              {fieldErrors.quantity && <small className="field-error">{fieldErrors.quantity}</small>}
            </label>
          </div>
        </div>
      </section>

      <div className="product-form-actions">
        {savedProductId ? (
          <Link className="button" href={`/products/${savedProductId}`}>فتح المنتج دون صورة</Link>
        ) : (
          <Link className="button" href="/products">إلغاء</Link>
        )}
        <button className="button button-primary" disabled={pending} type="submit">
          {pending ? "جارٍ الحفظ..." : savedProductId ? "إعادة رفع الصورة" : "إضافة المنتج"}
        </button>
      </div>
    </form>
  );
}
