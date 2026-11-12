"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";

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

export type DeliveryReceiptResult = { error: string } | { ok: true; itemCount: number };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const quantityPattern = /^\d{1,9}(\.\d{1,3})?$/;

export async function saveDeliveryReceipt(input: DeliveryReceiptInput): Promise<DeliveryReceiptResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 180) {
    return { error: "أدخل اسم العميل (حرفان على الأقل)." };
  }
  if (!datePattern.test(input.issueDate)) {
    return { error: "أدخل تاريخ المحضر." };
  }

  const items = input.items
    .map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity.trim(),
      notes: item.notes.trim(),
    }))
    .filter((item) => item.description || item.quantity || item.notes);

  if (items.length === 0) return { error: "أضف بندًا واحدًا على الأقل." };
  if (items.length > 500) return { error: "الحد الأقصى 500 بند في المحضر الواحد." };
  for (const item of items) {
    if (!item.description) return { error: "كل بند يحتاج وصفًا للصنف أو الجهاز." };
    if (!quantityPattern.test(item.quantity) || Number(item.quantity) <= 0) {
      return { error: `كمية البند "${item.description}" يجب أن تكون رقمًا أكبر من صفر.` };
    }
    if (item.description.length > 300 || item.notes.length > 300) {
      return { error: "وصف البند أو ملاحظاته طويل جدًا (300 حرف كحد أقصى)." };
    }
  }

  const { error } = await context.supabase.from("delivery_receipts").insert({
    organization_id: context.organizationId,
    invoice_number: input.invoiceNumber.trim() || null,
    issue_date: input.issueDate,
    customer_name: customerName,
    receiver_name: input.receiverName.trim() || null,
    receiver_id: input.receiverId.trim() || null,
    delivery_place: input.deliveryPlace.trim() || null,
    items,
  });
  if (error) return { error: `تعذر حفظ المحضر: ${error.message}` };

  revalidatePath("/templates/delivery-receipt");
  return { ok: true, itemCount: items.length };
}
