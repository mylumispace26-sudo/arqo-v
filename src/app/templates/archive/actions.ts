"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";

const tables = {
  receipt_voucher: "receipt_vouchers",
  delivery_receipt: "delivery_receipts",
  warranty_letter: "warranty_letters",
  maintenance_contract: "maintenance_contracts",
} as const;

export type ArchiveDocumentKey = keyof typeof tables;

const uuidPattern = /^[0-9a-f-]{36}$/i;

// حذف مستند صادر (سند قبض أو محضر استلام أو خطاب ضمان).
// نسخ PDF المؤرشفة تبقى كما هي لأنها سجل مرجعي، فلا تظهر في الأرشيف بعد حذف المستند.
export async function deleteTemplateDocument(
  documentType: ArchiveDocumentKey,
  id: string,
): Promise<{ error: string } | { ok: true }> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.delete")) {
    return { error: "ليس لديك صلاحية حذف المستندات." };
  }
  const table = tables[documentType];
  if (!table) return { error: "نوع المستند غير صالح." };
  if (!uuidPattern.test(id)) return { error: "المستند غير موجود." };

  const { data, error } = await context.supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) return { error: `تعذر حذف المستند: ${error.message}` };
  if (!data || data.length === 0) {
    return { error: "المستند غير موجود، أو ليس لديك صلاحية حذفه." };
  }

  revalidatePath("/templates");
  return { ok: true };
}
