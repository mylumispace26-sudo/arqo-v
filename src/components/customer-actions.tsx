"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setCustomerArchived } from "@/app/customers/actions";

export function CustomerArchiveButton({
  customerId,
  archived,
}: {
  customerId: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function toggle() {
    setError("");
    startTransition(async () => {
      const result = await setCustomerArchived(customerId, !archived);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="customer-action">
      <button className="button" disabled={pending} onClick={toggle} type="button">
        {pending ? "جارٍ التحديث…" : archived ? "إعادة تفعيل" : "أرشفة العميل"}
      </button>
      {error && <small className="field-error" role="alert">{error}</small>}
    </div>
  );
}
