"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { assertListedCustomer } from "@/lib/templates/customers-server";

export type WarrantyDeviceInput = {
  name: string;
  serial: string;
};

export type WarrantyLetterInput = {
  customerName: string;
  invoiceNumber: string;
  invoiceDate: string;
  issueDate: string;
  devices: WarrantyDeviceInput[];
  warrantyYears: string;
  maintenanceYears: string;
  signatoryName: string;
};

export type WarrantyLetterResult =
  | { error: string }
  | { ok: true; id: string; deviceCount: number; organizationId: string };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuidPattern = /^[0-9a-f-]{36}$/i;

function validateWarrantyInput(input: WarrantyLetterInput) {
  const customerName = input.customerName.trim();
  const invoiceNumber = input.invoiceNumber.trim();
  const signatoryName = input.signatoryName.trim();
  const warrantyYears = Number(input.warrantyYears);
  const maintenanceYears = Number(input.maintenanceYears);

  if (customerName.length < 2 || customerName.length > 180) {
    return { ok: false as const, error: "أدخل اسم الشركة أو العميل (حرفان على الأقل)." };
  }
  if (!invoiceNumber || invoiceNumber.length > 60) {
    return { ok: false as const, error: "أدخل رقم الفاتورة." };
  }
  if (!datePattern.test(input.invoiceDate) || !datePattern.test(input.issueDate)) {
    return { ok: false as const, error: "أدخل تاريخ الفاتورة وتاريخ الخطاب." };
  }

  const devices = input.devices
    .map((device) => ({ name: device.name.trim(), serial: device.serial.trim() }))
    .filter((device) => device.name || device.serial);
  if (devices.length === 0) return { ok: false as const, error: "أضف جهازًا واحدًا على الأقل." };
  if (devices.length > 50) return { ok: false as const, error: "الحد الأقصى 50 جهازًا في الخطاب الواحد." };
  for (const device of devices) {
    if (device.name.length < 2 || device.name.length > 200) {
      return { ok: false as const, error: "كل جهاز يحتاج اسمًا (حرفان على الأقل)." };
    }
    if (!device.serial || device.serial.length > 80) {
      return { ok: false as const, error: `أدخل الرقم التسلسلي للجهاز "${device.name}".` };
    }
  }

  if (!Number.isInteger(warrantyYears) || warrantyYears < 1 || warrantyYears > 10) {
    return { ok: false as const, error: "مدة الضمان بين سنة و10 سنوات." };
  }
  if (!Number.isInteger(maintenanceYears) || maintenanceYears < 1 || maintenanceYears > 10) {
    return { ok: false as const, error: "مدة الصيانة الدورية بين سنة و10 سنوات." };
  }
  if (signatoryName.length < 2 || signatoryName.length > 120) {
    return { ok: false as const, error: "أدخل اسم المسؤول الذي يوقّع الخطاب." };
  }

  return {
    ok: true as const,
    row: {
      customer_name: customerName,
      invoice_number: invoiceNumber,
      invoice_date: input.invoiceDate,
      issue_date: input.issueDate,
      devices,
      warranty_years: warrantyYears,
      maintenance_years: maintenanceYears,
      signatory_name: signatoryName,
    },
    deviceCount: devices.length,
  } as const;
}

export async function saveWarrantyLetter(input: WarrantyLetterInput): Promise<WarrantyLetterResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const validated = validateWarrantyInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("warranty_letters")
    .insert({ ...validated.row, organization_id: context.organizationId })
    .select("id")
    .single();
  if (error || !data) return { error: `تعذر حفظ الخطاب: ${error?.message ?? "خطأ غير معروف"}` };

  revalidatePath("/templates/warranty-letter");
  revalidatePath("/templates");
  return {
    ok: true as const,
    id: data.id,
    deviceCount: validated.deviceCount,
    organizationId: context.organizationId,
  };
}

export async function updateWarrantyLetter(
  id: string,
  input: WarrantyLetterInput,
): Promise<{ error: string } | { ok: true; organizationId: string }> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية تعديل المستندات." };
  }
  if (!uuidPattern.test(id)) return { error: "الخطاب غير موجود." };

  const validated = validateWarrantyInput(input);
  if (!validated.ok) return { error: validated.error };
  const listError = await assertListedCustomer(context.supabase, context.organizationId, input.customerName);
  if (listError) return { error: listError };

  const { data, error } = await context.supabase
    .from("warranty_letters")
    .update(validated.row)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) return { error: `تعذر تعديل الخطاب: ${error.message}` };
  if (!data || data.length === 0) return { error: "الخطاب غير موجود أو ليس لديك صلاحية تعديله." };

  revalidatePath("/templates");
  return { ok: true, organizationId: context.organizationId };
}
