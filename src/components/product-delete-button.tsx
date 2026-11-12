"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteProduct } from "@/app/products/actions";

export function ProductDeleteButton({
  productId,
  productName,
  compact = false,
  redirectTo,
}: {
  productId: string;
  productName: string;
  compact?: boolean;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!window.confirm(`هل تريد حذف المنتج «${productName}» نهائيًا؟ لا يمكن التراجع.`)) return;
    setPending(true);
    setError("");
    const result = await deleteProduct(productId);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (redirectTo) router.push(redirectTo);
    else router.refresh();
  }

  return (
    <span className="product-delete">
      <button
        aria-label={`حذف ${productName}`}
        className={compact ? "quote-action-icon quote-action-danger" : "button button-danger"}
        disabled={pending}
        onClick={remove}
        title="حذف"
        type="button"
      >
        {compact ? <Trash2 aria-hidden="true" size={16} /> : pending ? "جارٍ الحذف..." : "حذف المنتج"}
      </button>
      {error && <small className="field-error" role="alert">{error}</small>}
    </span>
  );
}
