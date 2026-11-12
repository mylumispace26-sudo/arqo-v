"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { removeProductImage, uploadProductImage } from "@/app/products/actions";
import { validateProductImage } from "@/lib/products/image-rules";

export function ProductImageField({
  productId,
  imageUrl,
  productName,
  readOnly = false,
}: {
  productId: string;
  imageUrl: string | null;
  // للقراءة فقط عند غياب products.edit. الحماية الفعلية في التخزين وRLS.
  readOnly?: boolean;
  productName: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const problem = validateProductImage(file);
    if (problem) return setError(problem);
    const body = new FormData();
    body.append("image", file);
    setPending(true);
    setError("");
    try {
      const result = await uploadProductImage(productId, body);
      if (result.error) return setError(result.error);
      router.refresh();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? `تعذر رفع الصورة: ${uploadError.message}` : "تعذر رفع الصورة.");
    } finally {
      setPending(false);
    }
  }

  async function handleRemove() {
    if (!window.confirm("إزالة الصورة من المنتج؟ عروض الأسعار القديمة ستحتفظ بصورتها.")) return;
    setPending(true);
    setError("");
    const result = await removeProductImage(productId);
    setPending(false);
    if (result.error) return setError(result.error);
    router.refresh();
  }

  return (
    <div className="product-image-field">
      <div className="product-image-preview">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img alt={`صورة ${productName}`} src={imageUrl} />
        ) : (
          <span aria-hidden="true">{productName.slice(0, 1)}</span>
        )}
      </div>
      <div className="product-image-actions">
        {!readOnly && (
          <label className="button">
            {imageUrl ? "استبدال الصورة" : "رفع صورة"}
            <input
              accept="image/jpeg,image/png,image/webp"
              disabled={pending}
              hidden
              onChange={(event) => handleFile(event.currentTarget)}
              type="file"
            />
          </label>
        )}
        {!readOnly && imageUrl && (
          <button className="button" disabled={pending} onClick={handleRemove} type="button">
            إزالة
          </button>
        )}
        <small>JPG أو PNG أو WebP حتى 2 ميغابايت. بدون صورة يظهر حرف المنتج الأول في المستند.</small>
      </div>
      {error && <p className="form-message error">{error}</p>}
    </div>
  );
}
