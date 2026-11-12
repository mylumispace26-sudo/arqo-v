"use client";

import { useState } from "react";
import { setProductArchived } from "@/app/products/actions";

export function ProductArchiveButton({ productId, archived }: { productId: string; archived: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    const confirmed = window.confirm(
      archived
        ? "هل تريد إعادة تفعيل هذا المنتج؟"
        : "سيبقى المنتج في المستندات القديمة ولن يظهر في الاختيار للمستندات الجديدة. هل تريد أرشفته؟",
    );
    if (!confirmed) return;
    setPending(true);
    setError("");
    const result = await setProductArchived(productId, !archived);
    setPending(false);
    if (result.error) setError(result.error);
  }

  return (
    <div className="product-archive">
      <button className="button" disabled={pending} onClick={toggle} type="button">
        {pending ? "جارٍ التحديث..." : archived ? "إعادة التفعيل" : "أرشفة المنتج"}
      </button>
      {error && <p className="form-message error">{error}</p>}
    </div>
  );
}
