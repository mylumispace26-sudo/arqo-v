"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";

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

export type WarrantyLetterResult = { error: string } | { ok: true; deviceCount: number };

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export async function saveWarrantyLetter(input: WarrantyLetterInput): Promise<WarrantyLetterResult> {
  const context = await getQuoteWorkspace();
  if (!context.permissions.includes("documents.create")) {
    return { error: "ليس لديك صلاحية إصدار المستندات." };
  }

  const customerName = input.customerName.trim();
  const invoiceNumber = input.invoiceNumber.trim();
  const signatoryName = input.signatoryName.trim();
  const warrantyYears = Number(input.warrantyYears);
  const maintenanceYears = Number(input.maintenanceYears);

  if (customerName.length < 2 || customerName.length > 180) {
    return { error: "أدخل اسم الشركة أو العميل (حرفان على الأقل)." };
  }
  if (!invoiceNumber || invoiceNumber.length > 60) {
    return { error: "أدخل رقم الفاتورة." };
  }
  if (!datePattern.test(input.invoiceDate) || !datePattern.test(input.issueDate)) {
    return { error: "أدخل تاريخ الفاتورة وتاريخ الخطاب." };
  }

  const devices = input.devices
    .map((device) => ({ name: device.name.trim(), serial: device.serial.trim() }))
    .filter((device) => device.name || device.serial);
  if (devices.length === 0) return { error: "أضف جهازًا واحدًا على الأقل." };
  if (devices.length > 50) return { error: "الحد الأقصى 50 جهازًا في الخطاب الواحد." };
  for (const device of devices) {
    if (device.name.length < 2 || device.name.length > 200) {
      return { error: "كل جهاز يحتاج اسمًا (حرفان على الأقل)." };
    }
    if (!device.serial || device.serial.length > 80) {
      return { error: `أدخل الرقم التسلسلي للجهاز "${device.name}".` };
    }
  }

  if (!Number.isInteger(warrantyYears) || warrantyYears < 1 || warrantyYears > 10) {
    return { error: "مدة الضمان بين سنة و10 سنوات." };
  }
  if (!Number.isInteger(maintenanceYears) || maintenanceYears < 1 || maintenanceYears > 10) {
    return { error: "مدة الصيانة الدورية بين سنة و10 سنوات." };
  }
  if (signatoryName.length < 2 || signatoryName.length > 120) {
    return { error: "أدخل اسم المسؤول الذي يوقّع الخطاب." };
  }

  const { error } = await context.supabase.from("warranty_letters").insert({
    organization_id: context.organizationId,
    customer_name: customerName,
    invoice_number: invoiceNumber,
    invoice_date: input.invoiceDate,
    issue_date: input.issueDate,
    devices,
    warranty_years: warrantyYears,
    maintenance_years: maintenanceYears,
    signatory_name: signatoryName,
  });
  if (error) return { error: `تعذر حفظ الخطاب: ${error.message}` };

  revalidatePath("/templates/warranty-letter");
  return { ok: true, deviceCount: devices.length };
}
