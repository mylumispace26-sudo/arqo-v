"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createProductImportJob, type ImportResult } from "@/app/products/import/actions";

const initial: ImportResult = {};

export function ProductImportCreate() {
  const router = useRouter();
  const [state, action, pending] = useActionState(createProductImportJob, initial);

  useEffect(() => {
    if (state.jobId) router.push(`/products/import/${state.jobId}`);
  }, [state.jobId, router]);

  return (
    <form action={action} className="product-import-form">
      <label>
        اسم عملية الاستيراد
        <input maxLength={200} name="title" placeholder="مثال: عرض أسعار المورد - نوفمبر" required />
      </label>
      <label>
        العملة الافتراضية للمستند
        <select defaultValue="SAR" name="currency">
          <option value="SAR">ريال سعودي (SAR)</option>
          <option value="AED">درهم إماراتي (AED)</option>
          <option value="USD">دولار أمريكي (USD)</option>
          <option value="EUR">يورو (EUR)</option>
        </select>
      </label>
      <p className="muted">العملة الافتراضية تُستخدم فقط للمنتجات التي تُنشأ ولم تُذكر عملتها في المصدر، وتراجعها قبل الاعتماد.</p>
      <button className="button button-primary" disabled={pending} type="submit">
        {pending ? "جارٍ الإنشاء…" : "إنشاء عملية استيراد"}
      </button>
      {state.error && <p className="assistant-error" role="alert">{state.error}</p>}
    </form>
  );
}
