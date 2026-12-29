"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { assertListedCustomer } from "@/lib/templates/customers-server";

export type MaintenanceItemInput = {
  code: string;
  name: string;
  quantity: string;
  unit: string;
  lot: string;
};

// كل الحقول نصوص خام من النموذج؛ التحقق والتحويل يتمان هنا.
// رقم العقد لا يُدخل يدويًا: تعطيه قاعدة البيانات تلقائيًا عند الحفظ حسب ترتيب الإصدار.
export type MaintenanceContractInput = {
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  invoiceNumber: string;
  startDate: string;
  endDate: string;
  salesRepresentative: string;
  annualVisits: string;
  contractValue: string;
  paymentMethod: string;
  items: MaintenanceItemInput[];
};

export type MaintenanceContractResult =
  | { error: string }
  | { ok: true; id: string; contractNumber: string; organizationId: string };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f-]{36}$/i;
const maxItems = 30;

function optionalText(value: string, max: number) {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : null;
}

function validateMaintenanceInput(input: MaintenanceContractInput) {
  const customerName = input.customerName.trim();
  if (customerName.length < 2 || customerName.length > 180) {
    return { ok: false as const, error: "أدخل اسم العميل (حرفان على الأقل)." };
  }

  const texts = {
    customer_address: optionalText(input.customerAddress, 300),
    customer_phone: optionalText(input.customerPhone, 40),
    customer_email: optionalText(input.customerEmail, 120),
    invoice_number: optionalText(input.invoiceNumber, 60),
    sales_representative: optionalText(input.salesRepresentative, 120),
    payment_method: optionalText(input.paymentMethod, 120),
  };
  for (const [field, value] of Object.entries(texts)) {
    if (value === null) return { ok: false as const, error: `طول الحقل "${field}" يتجاوز الحد المسموح.` };
  }

  for (const date of [input.startDate, input.endDate]) {
    if (date && !datePattern.test(date)) return { ok: false as const, error: "صيغة التاريخ غير صحيحة." };
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    return { ok: false as const, error: "تاريخ انتهاء العقد يجب أن يكون بعد تاريخ البداية." };
  }

  let annualVisits: number | null = null;
  if (input.annualVisits.trim() !== "") {
    annualVisits = Number(input.annualVisits);
    if (!Number.isInteger(annualVisits) || annualVisits < 1 || annualVisits > 52) {
      return { ok: false as const, error: "عدد الزيارات السنوية بين 1 و52." };
    }
  }

  let contractValue: number | null = null;
  if (input.contractValue.trim() !== "") {
    contractValue = Number(input.contractValue.replace(/,/g, ""));
    if (!Number.isFinite(contractValue) || contractValue < 0 || contractValue >= 1e12) {
      return { ok: false as const, error: "قيمة العقد يجب أن تكون رقمًا صحيحًا أو عشريًا." };
    }
    contractValue = Math.round(contractValue * 100) / 100;
  }

  const items = input.items
    .map((item) => ({
      code: item.code.trim(),
      name: item.name.trim(),
      quantity: item.quantity.trim(),
      unit: item.unit.trim(),
      lot: item.lot.trim(),
    }))
    .filter((item) => Object.values(item).some(Boolean));
  if (items.length > maxItems) return { ok: false as const, error: `الحد الأقصى ${maxItems} بندًا في العقد الواحد.` };
  for (const item of items) {
    if ([item.code, item.name, item.quantity, item.unit, item.lot].some((value) => value.length > 200)) {
      return { ok: false as const, error: "طول أحد حقول البنود يتجاوز الحد المسموح." };
    }
  }

  return {
    ok: true as const,
    row: {
      customer_name: customerName,
      customer_address: texts.customer_address ?? "",
      customer_phone: texts.customer_phone ?? "",
      customer_email: texts.customer_email ?? "",
      invoice_number: texts.invoice_number ?? "",
      start_date: input.startDate || null,
      end_date: input.endDate || null,
      sales_representative: texts.sales_representative ?? "",
      annual_visits: annualVisits,
      contract_value: contractValue,
      payment_method: texts.payment_method ?? "",
      items,
    },
  };
}

export async function saveMaintenanceContract(input: MaintenanceContractInput): Promise<MaintenanceContractResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const validated = validateMaintenanceInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("maintenance_contracts")
    .insert({ ...validated.row, contract_number: "", organization_id: context.organizationId })
    .select("id, contract_number")
    .single();
  if (error || !data) return { error: `تعذر حفظ العقد: ${error?.message ?? "خطأ غير معروف"}` };

  revalidatePath("/templates/maintenance-contract");
  revalidatePath("/templates");
  return {
    ok: true as const,
    id: data.id,
    contractNumber: data.contract_number,
    organizationId: context.organizationId,
  };
}

export async function updateMaintenanceContract(
  id: string,
  input: MaintenanceContractInput,
): Promise<{ error: string } | { ok: true; organizationId: string }> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية تعديل المستندات." };
  }
  if (!uuidPattern.test(id)) return { error: "العقد غير موجود." };

  const validated = validateMaintenanceInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("maintenance_contracts")
    .update(validated.row)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) return { error: `تعذر تعديل العقد: ${error.message}` };
  if (!data || data.length === 0) return { error: "العقد غير موجود أو ليس لديك صلاحية تعديله." };

  revalidatePath("/templates");
  return { ok: true, organizationId: context.organizationId };
}
