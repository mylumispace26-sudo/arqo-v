"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { assertListedCustomer } from "@/lib/templates/customers-server";

export type DeliveryItemInput = {
  description: string;
  quantity: string;
  notes: string;
};

export type DeliveryReceiptInput = {
  invoiceNumber: string;
  issueDate: string;
  customerName: string;
  receiverName: string;
  receiverId: string;
  deliveryPlace: string;
  items: DeliveryItemInput[];
};

export type DeliveryReceiptResult =
  | { error: string }
  | { ok: true; id: string; itemCount: number; organizationId: string };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const quantityPattern = /^\d{1,9}(\.\d{1,3})?$/;
const uuidPattern = /^[0-9a-f-]{36}$/i;

function validateDeliveryInput(input: DeliveryReceiptInput) {
  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 180) {
    return { ok: false as const, error: "أدخل اسم العميل (حرفان على الأقل)." };
  }
  if (!datePattern.test(input.issueDate)) {
    return { ok: false as const, error: "أدخل تاريخ المحضر." };
  }

  const items = input.items
    .map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity.trim(),
      notes: item.notes.trim(),
    }))
    .filter((item) => item.description || item.quantity || item.notes);

  if (items.length === 0) return { ok: false as const, error: "أضف بندًا واحدًا على الأقل." };
  if (items.length > 500) return { ok: false as const, error: "الحد الأقصى 500 بند في المحضر الواحد." };
  for (const item of items) {
    if (!item.description) return { ok: false as const, error: "كل بند يحتاج وصفًا للصنف أو الجهاز." };
    if (!quantityPattern.test(item.quantity) || Number(item.quantity) <= 0) {
      return { ok: false as const, error: `كمية البند "${item.description}" يجب أن تكون رقمًا أكبر من صفر.` };
    }
    if (item.description.length > 300 || item.notes.length > 300) {
      return { ok: false as const, error: "وصف البند أو ملاحظاته طويل جدًا (300 حرف كحد أقصى)." };
    }
  }

  return {
    ok: true as const,
    row: {
      invoice_number: input.invoiceNumber.trim() || null,
      issue_date: input.issueDate,
      customer_name: customerName,
      receiver_name: input.receiverName.trim() || null,
      receiver_id: input.receiverId.trim() || null,
      delivery_place: input.deliveryPlace.trim() || null,
      items,
    },
    itemCount: items.length,
  } as const;
}

export async function saveDeliveryReceipt(input: DeliveryReceiptInput): Promise<DeliveryReceiptResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const validated = validateDeliveryInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("delivery_receipts")
    .insert({ ...validated.row, organization_id: context.organizationId })
    .select("id")
    .single();
  if (error || !data) return { error: `تعذر حفظ المحضر: ${error?.message ?? "خطأ غير معروف"}` };

  revalidatePath("/templates/delivery-receipt");
  revalidatePath("/templates");
  return { ok: true, id: data.id, itemCount: validated.itemCount, organizationId: context.organizationId };
}

export async function updateDeliveryReceipt(
  id: string,
  input: DeliveryReceiptInput,
): Promise<{ error: string } | { ok: true; organizationId: string }> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية تعديل المستندات." };
  }
  if (!uuidPattern.test(id)) return { error: "المحضر غير موجود." };

  const validated = validateDeliveryInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("delivery_receipts")
    .update(validated.row)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) return { error: `تعذر تعديل المحضر: ${error.message}` };
  if (!data || data.length === 0) return { error: "المحضر غير موجود أو ليس لديك صلاحية تعديله." };

  revalidatePath("/templates");
  return { ok: true, organizationId: context.organizationId };
}
