"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { canCreateCustomer, canEditCustomer } from "@/lib/catalog/permissions";
import {
  validateCustomerInput,
  type CustomerFormInput,
} from "@/lib/customers/validation";
import type { CustomerImportRow } from "@/lib/customers/import-parser";

export type CustomerActionState = {
  error?: string;
  id?: string;
  fieldErrors?: Partial<Record<keyof CustomerFormInput, string>>;
  success?: string;
};

export type CustomerImportState = {
  error?: string;
  success?: string;
  createdCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  failedRows?: string[];
};

function isCustomerImportDecision(
  row: unknown,
  source: string,
): row is CustomerImportDecision {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const record = row as Record<string, unknown>;
  return (
    ["create", "link", "skip"].includes(String(record.decision)) &&
    typeof record.confirm_duplicate === "boolean" &&
    typeof record.target_customer_id === "string" &&
    record.source_system === source &&
    typeof record.name === "string" &&
    (record.customer_type === "individual" || record.customer_type === "business") &&
    typeof record.is_active === "boolean" &&
    ["trade_name", "email", "phone", "website", "country", "city", "address", "tax_number", "commercial_registration", "national_address", "notes", "source_customer_id"].every(
      (key) => typeof record[key] === "string",
    ) &&
    Array.isArray(record.tags) &&
    record.tags.every((tag) => typeof tag === "string")
  );
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function saveCustomer(
  customerId: string | null,
  input: CustomerFormInput,
): Promise<CustomerActionState> {
  const validation = validateCustomerInput(input);
  if (!validation.ok) {
    return { error: "راجع الحقول المحددة قبل الحفظ.", fieldErrors: validation.errors };
  }
  if (customerId && !uuidPattern.test(customerId)) {
    return { error: "معرّف العميل غير صالح." };
  }

  const context = await getQuoteWorkspace();
    if (!(customerId ? canEditCustomer(context) : canCreateCustomer(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { contact_person: contactPerson, ...customerFields } = validation.value;
  const payload = {
    ...customerFields,
    ...(contactPerson ? { contact_person: contactPerson } : {}),
    email: validation.value.email || null,
    phone: validation.value.phone || null,
    trade_name: validation.value.trade_name || null,
    website: validation.value.website || null,
    country: validation.value.country || null,
    city: validation.value.city || null,
    address: validation.value.address || null,
    tax_number: validation.value.tax_number || null,
    commercial_registration: validation.value.commercial_registration || null,
    national_address: validation.value.national_address || null,
    notes: validation.value.notes || null,
    updated_at: new Date().toISOString(),
  };
  const query = customerId
    ? context.supabase
        .from("customers")
        .update(payload)
        .eq("id", customerId)
        .eq("organization_id", context.organizationId)
        .select("id")
        .maybeSingle()
    : context.supabase
        .from("customers")
        .insert({ ...payload, organization_id: context.organizationId, source_system: "manual" })
        .select("id")
        .single();

  const { data, error } = await query;
  if (error) return { error: `تعذر حفظ العميل: ${error.message}` };
  if (!data) return { error: "العميل غير موجود أو لا تملك صلاحية تعديله." };
  revalidateCustomerPaths(data.id);
  return { id: data.id };
}

export async function setCustomerArchived(customerId: string, archived: boolean) {
  if (!uuidPattern.test(customerId)) return { error: "معرّف العميل غير صالح." };
  const context = await getQuoteWorkspace();
    if (!(canEditCustomer(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { data, error } = await context.supabase
    .from("customers")
    .update({ is_active: !archived, updated_at: new Date().toISOString() })
    .eq("id", customerId)
    .eq("organization_id", context.organizationId)
    .select("id")
    .maybeSingle();
  if (error) return { error: `تعذر تحديث حالة العميل: ${error.message}` };
  if (!data) return { error: "العميل غير موجود أو لا تملك صلاحية تعديله." };
  revalidateCustomerPaths(customerId);
  return { success: archived ? "تمت أرشفة العميل." : "تم تفعيل العميل." };
}

export async function saveCustomerNote(
  customerId: string,
  noteId: string | null,
  content: string,
) {
  if (!uuidPattern.test(customerId) || (noteId && !uuidPattern.test(noteId))) {
    return { error: "معرّف العميل أو الملاحظة غير صالح." };
  }
  const note = content.trim();
  if (note.length < 1 || note.length > 10000) {
    return { error: "يجب أن تتراوح الملاحظة بين حرف واحد و10000 حرف." };
  }
  const context = await getQuoteWorkspace();
    if (!(noteId ? canEditCustomer(context) : canCreateCustomer(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const query = noteId
    ? context.supabase
        .from("customer_notes")
        .update({ content: note, updated_at: new Date().toISOString() })
        .eq("id", noteId)
        .eq("customer_id", customerId)
        .eq("organization_id", context.organizationId)
        .select("id")
        .maybeSingle()
    : context.supabase
        .from("customer_notes")
        .insert({
          organization_id: context.organizationId,
          customer_id: customerId,
          author_user_id: context.user.id,
          content: note,
        })
        .select("id")
        .single();
  const { data, error } = await query;
  if (error) return { error: `تعذر حفظ الملاحظة: ${error.message}` };
  if (!data) return { error: "العميل أو الملاحظة غير موجودة ضمن ملف شركتك." };
  revalidatePath(`/customers/${customerId}`);
  return { success: noteId ? "تم تحديث الملاحظة." : "تمت إضافة الملاحظة." };
}

type CustomerImportDecision = CustomerImportRow & {
  decision: "create" | "link" | "skip";
  confirm_duplicate: boolean;
  target_customer_id: string;
};

export async function importCustomers(
  _previousState: CustomerImportState,
  formData: FormData,
): Promise<CustomerImportState> {
  const source = String(formData.get("source") ?? "");
  const fileName = String(formData.get("file_name") ?? "").trim();
  const serializedRows = formData.get("customers");
  if (!["daftra", "other"].includes(source)) return { error: "اختر مصدر الاستيراد." };
  if (!fileName || fileName.length > 255) return { error: "اسم ملف الاستيراد غير صالح." };
  if (typeof serializedRows !== "string" || serializedRows.length > 650_000) {
    return { error: "ملف الاستيراد كبير جدًا أو بياناته غير صالحة." };
  }

  let rows: unknown;
  try {
    rows = JSON.parse(serializedRows);
  } catch {
    return { error: "تعذر قراءة بيانات العملاء." };
  }
  if (
    !Array.isArray(rows) ||
    rows.length < 1 ||
    rows.length > 500 ||
    rows.some((row) => !isCustomerImportDecision(row, source))
  ) {
    return { error: "تأكد من صحة سجلات العملاء في المعاينة." };
  }

  const context = await getQuoteWorkspace();
    if (!(canCreateCustomer(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const [customersResult] = await Promise.all([
    loadCustomerIdentityRows(context.supabase, context.organizationId),
  ]);
  if ("error" in customersResult) return { error: customersResult.error };
  const knownCustomers = customersResult.customers;
  const processedSourceIds = new Set<string>();
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const failedRows: string[] = [];

  for (const [index, rawRow] of (rows as CustomerImportDecision[]).entries()) {
    const rowNumber = index + 2;
    if (rawRow.decision === "skip") {
      skippedCount += 1;
      continue;
    }
    if (rawRow.source_customer_id.length > 180) {
      failedRows.push(`الصف ${rowNumber}: معرف العميل المصدر أطول من الحد المسموح.`);
      continue;
    }
    if (rawRow.source_customer_id) {
      if (processedSourceIds.has(rawRow.source_customer_id)) {
        failedRows.push(`الصف ${rowNumber}: معرف العميل المصدر مكرر داخل الملف ويحتاج مراجعة.`);
        continue;
      }
      processedSourceIds.add(rawRow.source_customer_id);
    }
    const input: CustomerFormInput = {
      name: rawRow.name,
      customer_type: rawRow.customer_type,
      is_active: rawRow.is_active,
      trade_name: rawRow.trade_name,
      email: rawRow.email,
      phone: rawRow.phone,
      website: rawRow.website,
      country: rawRow.country,
      contact_person: "",
      city: rawRow.city,
      address: rawRow.address,
      tax_number: rawRow.tax_number,
      commercial_registration: rawRow.commercial_registration,
      national_address: rawRow.national_address,
      notes: rawRow.notes,
      tags: rawRow.tags.join(", "),
    };
    const validation = validateCustomerInput(input);
    if (!validation.ok) {
      failedRows.push(`الصف ${rowNumber}: ${Object.values(validation.errors).join(" ")}`);
      continue;
    }

    const sourceMatches = rawRow.source_customer_id
      ? knownCustomers.filter((customer) =>
          customer.source_system === source &&
          customer.source_customer_id === rawRow.source_customer_id,
        )
      : [];
    if (sourceMatches.length > 1) {
      failedRows.push(`الصف ${rowNumber}: معرف المصدر مرتبط بأكثر من عميل؛ يلزم إصلاح الربط يدويًا.`);
      continue;
    }
    const payload = {
      ...validation.value,
      email: validation.value.email || null,
      phone: validation.value.phone || null,
      trade_name: validation.value.trade_name || null,
      website: validation.value.website || null,
      country: validation.value.country || null,
      city: validation.value.city || null,
      address: validation.value.address || null,
      tax_number: validation.value.tax_number || null,
      commercial_registration: validation.value.commercial_registration || null,
      national_address: validation.value.national_address || null,
      notes: validation.value.notes || null,
      source_system: source,
      source_customer_id: rawRow.source_customer_id || null,
      updated_at: new Date().toISOString(),
    };

    if (sourceMatches[0]) {
      const { error } = await context.supabase
        .from("customers")
        .update(payload)
        .eq("id", sourceMatches[0].id)
        .eq("organization_id", context.organizationId);
      if (error) failedRows.push(`الصف ${rowNumber}: تعذر تحديث العميل (${error.message}).`);
      else updatedCount += 1;
      continue;
    }

    const identityMatches = findCustomerIdentityMatches(validation.value, knownCustomers);
    const potentialMatches = findPotentialDuplicateMatches(validation.value, knownCustomers);
    if (rawRow.decision === "link") {
      const selectedMatch = identityMatches.find((customer) => customer.id === rawRow.target_customer_id);
      if (!selectedMatch || !uuidPattern.test(rawRow.target_customer_id)) {
        failedRows.push(`الصف ${rowNumber}: العميل المختار للربط لا يطابق بيانات هذا السجل.`);
        continue;
      }
      if (selectedMatch.source_customer_id && (
        selectedMatch.source_system !== source ||
        selectedMatch.source_customer_id !== rawRow.source_customer_id
      )) {
        failedRows.push(`الصف ${rowNumber}: السجل مرتبط بمعرف مصدر آخر ولا يمكن استبداله تلقائيًا.`);
        continue;
      }
      const { error } = await context.supabase
        .from("customers")
        .update(payload)
        .eq("id", selectedMatch.id)
        .eq("organization_id", context.organizationId);
      if (error) failedRows.push(`الصف ${rowNumber}: تعذر ربط العميل (${error.message}).`);
      else updatedCount += 1;
      continue;
    }
    if (rawRow.decision !== "create") {
      failedRows.push(`الصف ${rowNumber}: قرار الاستيراد غير صالح.`);
      continue;
    }
    if (potentialMatches.length && !rawRow.confirm_duplicate) {
      failedRows.push(`الصف ${rowNumber}: يوجد عميل مشابه (${potentialMatches[0].name}) ويحتاج مراجعة يدوية.`);
      continue;
    }

    const { error } = await context.supabase
      .from("customers")
      .insert({ ...payload, organization_id: context.organizationId });
    if (error) {
      failedRows.push(`الصف ${rowNumber}: تعذر إضافة العميل (${error.message}).`);
      continue;
    }
    createdCount += 1;
    knownCustomers.push({
      id: "",
      name: validation.value.name,
      email: validation.value.email,
      phone: validation.value.phone,
      tax_number: validation.value.tax_number,
      source_system: source,
      source_customer_id: rawRow.source_customer_id || null,
    });
  }

  revalidatePath("/customers");
  revalidatePath("/sales");
  revalidatePath("/quotes/new");
  return {
    createdCount,
    updatedCount,
    skippedCount,
    failedRows,
    success: `اكتمل الاستيراد: ${createdCount} إضافة، ${updatedCount} تحديث، ${skippedCount} تخطٍ${failedRows.length ? `، ${failedRows.length} تحتاج مراجعة` : ""}.`,
  };
}

type CustomerIdentityRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  tax_number: string | null;
  source_system: string;
  source_customer_id: string | null;
};

async function loadCustomerIdentityRows(
  supabase: Awaited<ReturnType<typeof getQuoteWorkspace>>["supabase"],
  organizationId: string,
): Promise<{ customers: CustomerIdentityRow[] } | { error: string }> {
  const customers: CustomerIdentityRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from("customers")
      .select("id, name, email, phone, tax_number, source_system, source_customer_id")
      .eq("organization_id", organizationId)
      .order("id")
      .range(offset, offset + 999);
    if (error) return { error: `تعذر التحقق من العملاء الحاليين: ${error.message}` };
    customers.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { customers };
}

function findCustomerIdentityMatches(
  value: Omit<CustomerFormInput, "tags"> & { tags: string[] },
  customers: CustomerIdentityRow[],
) {
  return customers.filter((customer) =>
    Boolean(
      (value.tax_number && customer.tax_number === value.tax_number) ||
      (value.email && customer.email?.trim().toLowerCase() === value.email) ||
      (value.phone && customer.phone?.trim() === value.phone),
    ),
  );
}

function findPotentialDuplicateMatches(
  value: Omit<CustomerFormInput, "tags"> & { tags: string[] },
  customers: CustomerIdentityRow[],
) {
  const identityMatches = findCustomerIdentityMatches(value, customers);
  if (identityMatches.length) return identityMatches;
  const normalizedName = normalizeCustomerName(value.name);
  return normalizedName
    ? customers.filter((customer) => normalizeCustomerName(customer.name) === normalizedName)
    : [];
}

function normalizeCustomerName(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}
function revalidateCustomerPaths(customerId: string) {
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath(`/customers/${customerId}/edit`);
  revalidatePath("/quotes");
  revalidatePath("/sales");
}
