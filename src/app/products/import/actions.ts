"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { extractPdfPages, countPdfPages, MAX_PDF_PAGES } from "@/lib/product-import/pdf-text.ts";
import { extractItemsFromPages, type ExtractedItem } from "@/lib/product-import/table-extract.ts";
import { findExistingMatch, internalDuplicateReasons, type ExistingProduct } from "@/lib/product-import/duplicates.ts";
import { validatePdfUpload, sanitizeFileName, MAX_FILES_PER_JOB } from "@/lib/product-import/file-rules.ts";
import { parseMoney, cleanCode } from "@/lib/product-import/normalize.ts";

const filesBucket = "product-import-files";
const pagePath = "/products/import";

type Context = Awaited<ReturnType<typeof getQuoteWorkspace>>;

export type ImportResult = { error?: string; success?: string; jobId?: string; fileId?: string; itemCount?: number; scannedPages?: number; reasons?: string[] };

// رسائل الأخطاء من قاعدة البيانات بالعربية. لا تُعرض رسائل SQL الخام للمستخدم.
function importErrorMessage(error: { code?: string; message?: string }): string {
  if (error.message?.includes("need a name and a sale price")) {
    return "كل بند للإنشاء يحتاج اسمًا عربيًا وسعر بيع من المصدر. صحّح البند أو اجعل قراره تخطّيًا.";
  }
  switch (error.code) {
    case "42501":
      return "ليس لديك صلاحية لتنفيذ هذا الإجراء.";
    case "P0002":
      return "العنصر المطلوب غير موجود أو لم يعد متاحًا.";
    case "P0008":
      return "هذا الملف استُورد من قبل في هذه الشركة، فلا يُستورد مرة أخرى.";
    case "P0009":
      return "هذا الملف مضاف إلى هذه العملية بالفعل.";
    case "P0010":
      return "عملية الاستيراد مقفلة ولا تقبل هذا التعديل.";
    case "P0011":
      return "حدّد قرارًا لكل منتج (إنشاء أو ربط أو تخطٍّ) قبل الاعتماد.";
    case "22023":
      return "البيانات المدخلة غير صالحة. راجع البنود التي تحتاج مراجعة.";
    case "23514":
      return "لا يمكن إنشاء منتج من هذا البند: يحتاج اسمًا عربيًا وسعر بيع من المصدر. صحّحه أو اجعل قراره تخطّيًا.";
    default:
      return "تعذر تنفيذ العملية. حاول مرة أخرى.";
  }
}

async function requireContext(): Promise<Context | { error: string }> {
  try {
    return await getQuoteWorkspace();
  } catch {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }
}

async function loadExistingProducts(ctx: Context): Promise<ExistingProduct[]> {
  const { data, error } = await ctx.supabase
    .from("products")
    .select("id, sku, barcode, name_ar, name_en")
    .eq("organization_id", ctx.organizationId)
    .limit(5000);
  if (error) throw new Error(`تعذر قراءة المنتجات الحالية: ${error.message}`);
  return (data ?? []) as ExistingProduct[];
}

// يحوّل بنود الاستخراج إلى الشكل الذي تقبله دالة الحفظ، ويضيف التكرار كسبب مراجعة صريح.
function toSavePayload(items: ExtractedItem[], existing: ExistingProduct[]) {
  const internal = internalDuplicateReasons(items);
  return items.map((item, index) => {
    const match = findExistingMatch(item, existing);
    const reasons = [...item.review_reasons];
    const duplicateInFile = internal.get(index);
    if (duplicateInFile) reasons.push(duplicateInFile);
    if (match) reasons.push(`يشبه منتجًا موجودًا: ${match.reason}`);
    return {
      ...item,
      review_reasons: reasons,
      matched_product_id: match?.product_id ?? null,
      match_reason: match?.reason ?? null,
    };
  });
}

async function saveExtraction(
  ctx: Context,
  fileId: string,
  bytes: Uint8Array,
): Promise<{ itemCount: number; scannedPages: number; reasons: string[] }> {
  let payload: ReturnType<typeof toSavePayload> = [];
  let scannedPages = 0;
  let extractionError: string | null = null;
  try {
    const pages = await extractPdfPages(bytes);
    scannedPages = pages.filter((page) => page.isScanned).length;
    payload = toSavePayload(extractItemsFromPages(pages), await loadExistingProducts(ctx));
  } catch (error) {
    extractionError = error instanceof Error ? error.message : "تعذر استخراج الملف.";
  }

  const { data, error } = await ctx.supabase.rpc("save_product_import_extraction", {
    target_file_id: fileId,
    target_organization_id: ctx.organizationId,
    extracted_items: payload,
    extracted_images: [],
    scanned_page_count: scannedPages,
    extraction_error: extractionError,
  });
  if (error) throw Object.assign(new Error(importErrorMessage(error)), { code: error.code });

  const reasons = extractionError ? [extractionError] : [];
  if (scannedPages > 0) reasons.push(`${scannedPages} صفحة ممسوحة ضوئيًا لم تُقرأ بعد (تحتاج OCR)`);
  return { itemCount: Number(data ?? 0), scannedPages, reasons };
}

export async function createProductImportJob(_previous: ImportResult, formData: FormData): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const title = String(formData.get("title") ?? "").trim();
  const currency = String(formData.get("currency") ?? "SAR").trim().toUpperCase();
  const { data, error } = await ctx.supabase.rpc("create_product_import_job", {
    target_organization_id: ctx.organizationId,
    job_title: title,
    default_currency: currency,
  });
  if (error) return { error: importErrorMessage(error) };
  revalidatePath(pagePath);
  return { jobId: String(data), success: "تم إنشاء عملية الاستيراد." };
}

export async function uploadProductImportFile(jobId: string, formData: FormData): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return { error: "عملية الاستيراد غير صالحة." };

  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "اختر ملف PDF." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = validatePdfUpload({ name: file.name, size: file.size, bytes });
  if (problem) return { error: problem };

  let pageCount: number;
  try {
    pageCount = await countPdfPages(bytes);
  } catch {
    return { error: "تعذر فتح الملف. تأكد أنه PDF غير تالف." };
  }
  if (pageCount > MAX_PDF_PAGES) return { error: `الملف يحوي ${pageCount} صفحة. الحد الأقصى ${MAX_PDF_PAGES}.` };

  const { count } = await ctx.supabase
    .from("product_import_files")
    .select("id", { count: "exact", head: true })
    .eq("job_id", jobId);
  if ((count ?? 0) >= MAX_FILES_PER_JOB) return { error: `الحد الأقصى ${MAX_FILES_PER_JOB} ملفات في العملية الواحدة.` };

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const storagePath = `${ctx.organizationId}/${jobId}/${randomUUID()}.pdf`;
  const { error: uploadError } = await ctx.supabase.storage
    .from(filesBucket)
    .upload(storagePath, bytes, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: `تعذر رفع الملف: ${uploadError.message}` };

  const { data: fileId, error: registerError } = await ctx.supabase.rpc("register_product_import_file", {
    target_job_id: jobId,
    target_organization_id: ctx.organizationId,
    file_name: sanitizeFileName(file.name),
    storage_path: storagePath,
    size_bytes: bytes.byteLength,
    sha256,
    page_count: pageCount,
  });
  if (registerError) {
    await ctx.supabase.storage.from(filesBucket).remove([storagePath]);
    return { error: importErrorMessage(registerError) };
  }

  try {
    const saved = await saveExtraction(ctx, String(fileId), bytes);
    revalidatePath(`${pagePath}/${jobId}`);
    return { fileId: String(fileId), itemCount: saved.itemCount, scannedPages: saved.scannedPages, reasons: saved.reasons };
  } catch (error) {
    const code = (error as { code?: string }).code;
    return { error: code ? importErrorMessage({ code }) : "تعذر حفظ نتائج الاستخراج." };
  }
}

export async function removeProductImportFile(fileId: string): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const { data: storagePath, error } = await ctx.supabase.rpc("remove_product_import_file", {
    target_file_id: fileId,
    target_organization_id: ctx.organizationId,
  });
  if (error) return { error: importErrorMessage(error) };
  if (storagePath) await ctx.supabase.storage.from(filesBucket).remove([String(storagePath)]);
  revalidatePath(pagePath);
  return { success: "تم حذف الملف من العملية." };
}

const editableFields = [
  "name_ar", "name_en", "sku", "model", "barcode", "description", "category_name", "manufacturer",
  "supplier_name", "purchase_price", "sale_price", "currency_code", "tax_rate", "tax_label", "unit",
  "quantity", "specs", "dimensions", "weight", "warranty",
] as const;
const numericFields = new Set(["purchase_price", "sale_price", "tax_rate", "quantity"]);

export async function updateProductImportItem(itemId: string, jobId: string, formData: FormData): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const patch: Record<string, string | null> = {};
  for (const field of editableFields) {
    if (!formData.has(field)) continue;
    const raw = String(formData.get(field) ?? "").trim();
    if (raw === "") {
      patch[field] = null;
      continue;
    }
    if (numericFields.has(field)) {
      const value = parseMoney(raw);
      if (value === null) return { error: `القيمة في حقل ${field} ليست رقمًا صالحًا.` };
      patch[field] = String(value);
    } else if (field === "sku" || field === "model" || field === "barcode") {
      const code = cleanCode(raw);
      if (!code) return { error: "الرمز أو الباركود غير صالح." };
      patch[field] = code;
    } else {
      patch[field] = raw;
    }
  }
  const { error } = await ctx.supabase.rpc("update_product_import_item", {
    target_item_id: itemId,
    target_organization_id: ctx.organizationId,
    patch,
  });
  if (error) return { error: importErrorMessage(error) };
  revalidatePath(`${pagePath}/${jobId}`);
  return { success: "تم حفظ التعديل." };
}

export async function setProductImportItemDecision(
  itemId: string,
  jobId: string,
  decision: "create" | "link" | "skip" | "pending",
  productId: string | null,
): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const { error } = await ctx.supabase.rpc("set_product_import_item_decision", {
    target_item_id: itemId,
    target_organization_id: ctx.organizationId,
    new_decision: decision,
    target_product_id: productId,
  });
  if (error) return { error: importErrorMessage(error) };
  revalidatePath(`${pagePath}/${jobId}`);
  return { success: "تم حفظ القرار." };
}

export async function cancelProductImport(jobId: string): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const { error } = await ctx.supabase.rpc("cancel_product_import_job", {
    target_job_id: jobId,
    target_organization_id: ctx.organizationId,
  });
  if (error) return { error: importErrorMessage(error) };
  revalidatePath(pagePath);
  return { success: "تم إلغاء عملية الاستيراد. لم يُضَف أي منتج." };
}

// الاعتماد صريح: يتطلب ضغطة من المستخدم، ثم يستورد على دفعات. يمكن استئنافه إذا توقف.
export async function approveAndImportProductImport(jobId: string): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  const approval = await ctx.supabase.rpc("approve_product_import_job", {
    target_job_id: jobId,
    target_organization_id: ctx.organizationId,
  });
  if (approval.error) return { error: importErrorMessage(approval.error) };
  return runImportBatches(ctx, jobId);
}

export async function resumeProductImport(jobId: string): Promise<ImportResult> {
  const ctx = await requireContext();
  if ("error" in ctx) return { error: ctx.error };
  return runImportBatches(ctx, jobId);
}

async function runImportBatches(ctx: Context, jobId: string): Promise<ImportResult> {
  let imported = 0;
  let failed = 0;
  let remaining = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 200 && remaining > 0; round += 1) {
    const { data, error } = await ctx.supabase.rpc("import_product_import_batch", {
      target_job_id: jobId,
      target_organization_id: ctx.organizationId,
      batch_size: 50,
    });
    if (error) {
      revalidatePath(`${pagePath}/${jobId}`);
      return { error: importErrorMessage(error), success: `تم استيراد ${imported} منتج قبل التوقف.`, itemCount: imported };
    }
    const result = data as { imported: number; failed: number; remaining: number };
    imported += result.imported;
    failed += result.failed;
    remaining = result.remaining;
    if (result.imported === 0 && result.failed === 0) break;
  }
  revalidatePath(pagePath);
  revalidatePath(`${pagePath}/${jobId}`);
  revalidatePath("/products");
  return {
    success: `تم استيراد ${imported} منتج${failed ? `، وتخطّي ${failed} بند بسبب تعارض أو خطأ يظهر في المراجعة` : ""}.`,
    itemCount: imported,
  };
}
