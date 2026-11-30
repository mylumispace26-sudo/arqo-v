"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getSignInErrorMessage } from "@/lib/supabase/auth-errors";
import { isQuoteStatus } from "@/lib/quotes/status";
import { loadMembership } from "@/lib/quotes/membership";
import { legacyRolePermissions } from "@/lib/team/permissions";
import { saudiToday } from "@/lib/sales/period";
import { createClient } from "@/lib/supabase/server";

import {
  calculateQuoteWithDiscount,
  type DiscountType,
} from "@/lib/quotes/calculations";
import {
  quoteItemImageError,
  quoteItemImageExtension,
} from "@/lib/quotes/image-rules";
import { productImageBucket } from "@/lib/products/image-rules";

export type FormState = {
  error?: string;
  success?: string;
  skippedImages?: string[];
  customerId?: string;
  customer?: { id: string; name: string; email: string; phone: string };
  quoteId?: string;
  batchId?: string;
  batchIds?: string[];
  importedCount?: number;
  updatedCount?: number;
  failedCount?: number;
  confirmationEmail?: string;
};

export async function signInAccount(formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "أدخل بريدًا إلكترونيًا صالحًا." };
  }
  if (!password || password.length > 128) {
    return { error: "أدخل كلمة المرور الصحيحة." };
  }

  const supabase = await createClient({ timeoutMs: 15_000 });
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) {
    return {
      error: getSignInErrorMessage(error),
      ...(error.code === "email_not_confirmed" ? { confirmationEmail: email } : {}),
    };
  }
  if (!data.user) {
    return { error: "لم تُرجع خدمة المصادقة حسابًا صالحًا. حاول مرة أخرى." };
  }
  if (!data.user.email_confirmed_at) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      return {
        error: "لم يتم تأكيد البريد الإلكتروني وتعذر إنهاء الجلسة. أعد المحاولة.",
      };
    }
    return {
      error: "أكد بريدك الإلكتروني قبل تسجيل الدخول.",
      confirmationEmail: email,
    };
  }

  return { success: "تم تسجيل الدخول." };
}

type QuoteDraftInput = {
  issueDate: string;
  expiryDate: string;
  deliveryDays: string;
  documentLanguage: "ar" | "en";
  customerId: string;
  title: string;
  notes: string;
  terms: string;
  overallDiscountType: DiscountType;
  overallDiscountValue: string;
  lines: {
    key: string;
    existingItemId: string | null;
    imagePath: string | null;
    productId: string;
    name: string;
    description: string;
    unit: string;
    quantity: string;
    unitPrice: string;
    discountType: DiscountType;
    discountValue: string;
    taxRate: string;
  }[];
};

export async function registerAccount(
  formData: FormData,
): Promise<FormState> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");

  if (formData.get("accept_terms") !== "on") {
    return { error: "يجب الموافقة على الشروط وسياسة الخصوصية للمتابعة." };
  }
  if (fullName.length < 2 || fullName.length > 120) {
    return { error: "الاسم الكامل يجب أن يتراوح بين حرفين و120 حرفًا." };
  }
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "أدخل بريدًا إلكترونيًا صالحًا." };
  }
  if (
    password.length < 8 ||
    password.length > 128 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  ) {
    return { error: "استخدم 8 أحرف على الأقل، مع حرف ورقم." };
  }
  if (password !== confirmation) {
    return { error: "كلمتا المرور غير متطابقتين." };
  }

  const supabase = await createClient({ timeoutMs: 15_000 });
  const requestHeaders = await headers();
  const origin =
    requestHeaders.get("origin") ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    "http://localhost:3124";
  let callbackUrl: URL;
  try {
    callbackUrl = new URL("/auth/callback", origin);
    if (!["http:", "https:"].includes(callbackUrl.protocol)) {
      return { error: "تعذر إعداد رابط تأكيد البريد." };
    }
  } catch {
    return { error: "تعذر إعداد رابط تأكيد البريد." };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
        accepted_terms_at: new Date().toISOString(),
        accepted_terms_version: "1.0",
      },
      emailRedirectTo: callbackUrl.toString(),
    },
  });
  if (error) {
    if (error.code === "user_already_exists") {
      return { error: "تعذر إنشاء الحساب بهذا البريد. إن كان لديك حساب، سجّل الدخول أو استعد كلمة المرور." };
    }
    return { error: `تعذر إنشاء الحساب: ${error.message}` };
  }
  if (!data.user) {
    return { error: "لم تُرجع خدمة المصادقة حسابًا صالحًا. حاول مرة أخرى." };
  }
  if (data.user.identities?.length === 0) {
    return {
      error: "تعذر إنشاء الحساب بهذا البريد. إن كان لديك حساب، سجّل الدخول أو استعد كلمة المرور.",
    };
  }
  if (data.session) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      return {
        error: `تعذر إنهاء جلسة التسجيل قبل تأكيد البريد: ${signOutError.message}`,
      };
    }
  }

  return {
    success: "تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيده قبل الدخول.",
    confirmationEmail: email,
  };
}

async function getQuoteContext() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا.", supabase };
  }
  if (!user.email_confirmed_at) {
    return {
      error: "أكد بريدك الإلكتروني قبل استخدام مساحة العمل.",
      supabase,
    };
  }

  const membershipLookup = await loadMembership(supabase, user.id, legacyRolePermissions);
  const membershipError = membershipLookup.error;
  const membership = membershipLookup.data?.status === "active" ? membershipLookup.data : null;

  if (membershipError) {
    return {
      error: quoteDatabaseError(membershipError),
      supabase,
    };
  }

  // لا فحص للدور هنا: كل عملية تتحقق من صلاحيتها في قاعدة البيانات (quotes.*).
  if (!membership) {
    return {
      error: "لا يوجد ملف شركة مفعّل لهذا الحساب.",
      supabase,
    };
  }

  return { supabase, user, membership };
}

function quoteDatabaseError(error: { code?: string; message?: string }) {
  if (
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.code === "42P01"
  ) {
    return "قاعدة البيانات غير مهيأة لعروض الأسعار. طبّق ترحيل عروض الأسعار من Supabase أولًا.";
  }
  if (error.code === "PGRST204") {
    return "قاعدة البيانات لا تحتوي حقلًا مطلوبًا بعد. طبّق ترحيل بيانات المسؤول على قاعدة التطوير.";
  }
  if (error.code === "42501") {
    return "ليست لديك صلاحية تنفيذ هذا الإجراء.";
  }
  return `تعذر إكمال العملية: ${error.message ?? "خطأ غير معروف"}`;
}

function parseQuoteDraft(value: FormDataEntryValue | null): QuoteDraftInput {
  if (typeof value !== "string" || value.length > 500_000) {
    throw new Error("بيانات العرض غير صالحة أو أكبر من الحد المسموح.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("تعذر قراءة بيانات العرض.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("بيانات العرض غير صالحة.");
  }

  const draft = parsed as Partial<QuoteDraftInput>;
  if (
    typeof draft.issueDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.issueDate) ||
    !["ar", "en"].includes(draft.documentLanguage ?? "") ||
    Number.isNaN(Date.parse(`${draft.issueDate}T00:00:00Z`))
  ) {
    throw new Error("تاريخ إصدار العرض غير صالح.");
  }

  if (
    typeof draft.expiryDate !== "string" ||
    (draft.expiryDate !== "" &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(draft.expiryDate) ||
        Number.isNaN(Date.parse(`${draft.expiryDate}T00:00:00Z`))))
  ) {
    throw new Error("تاريخ انتهاء العرض غير صالح.");
  }

  draft.deliveryDays ??= "";
  if (
    typeof draft.deliveryDays !== "string" ||
    (draft.deliveryDays !== "" &&
      (!/^\d{1,3}$/.test(draft.deliveryDays) || Number(draft.deliveryDays) > 365))
  ) {
    throw new Error("مدة التوريد يجب أن تكون عدد أيام بين 0 و365.");
  }

  if (
    typeof draft.customerId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      draft.customerId,
    )
  ) {
    throw new Error("اختر عميلًا مسجلًا في ملف شركتك.");
  }

  if (
    !Array.isArray(draft.lines) ||
    draft.lines.length < 1 ||
    draft.lines.length > 500
  ) {
    throw new Error("أضف بندًا واحدًا على الأقل، وبحد أقصى 500 بند.");
  }

  if (
    typeof draft.title !== "string" ||
    draft.title.length > 180 ||
    typeof draft.notes !== "string" ||
    draft.notes.length > 10_000 ||
    typeof draft.terms !== "string" ||
    draft.terms.length > 10_000 ||
    !["percent", "fixed"].includes(draft.overallDiscountType ?? "") ||
    typeof draft.overallDiscountValue !== "string" ||
    draft.overallDiscountValue.length > 20
  ) {
    throw new Error("تحقق من عنوان العرض والملاحظات والشروط.");
  }

  for (const [index, line] of draft.lines.entries()) {
    if (
      !line ||
      typeof line.key !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        line.key,
      ) ||
      typeof line.name !== "string" ||
      line.name.trim().length < 1 ||
      line.name.length > 180 ||
      typeof line.description !== "string" ||
      line.description.length > 2_000 ||
      typeof line.unit !== "string" ||
      line.unit.trim().length < 1 ||
      line.unit.length > 40 ||
      typeof line.quantity !== "string" ||
      typeof line.unitPrice !== "string" ||
      typeof line.discountValue !== "string" ||
      typeof line.taxRate !== "string" ||
      !["percent", "fixed"].includes(line.discountType)
    ) {
      throw new Error(`تحقق من بيانات البند رقم ${index + 1}.`);
    }
    if (
      line.productId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        line.productId,
      )
    ) {
      throw new Error(`معرّف المنتج في البند رقم ${index + 1} غير صالح.`);
    }
    if (
      line.existingItemId !== null &&
      (typeof line.existingItemId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          line.existingItemId,
        ))
    ) {
      throw new Error(`معرّف البند رقم ${index + 1} غير صالح.`);
    }
    if (
      line.imagePath !== null &&
      (typeof line.imagePath !== "string" || line.imagePath.length > 500)
    ) {
      throw new Error(`مسار صورة البند رقم ${index + 1} غير صالح.`);
    }
  }

  return draft as QuoteDraftInput;
}

function imageTypeFromBytes(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

async function copyQuoteItemImage(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  sourceBucket: "product-images" | "quote-item-images" | null,
  sourcePath: string | null,
  uploadedFile: File | null,
  itemIndex: number,
) {
  let bytes: Uint8Array;
  let contentType: string | null;
  if (uploadedFile) {
    const validationError = quoteItemImageError(uploadedFile);
    if (validationError) throw new Error(`صورة البند رقم ${itemIndex}: ${validationError}`);
    bytes = new Uint8Array(await uploadedFile.arrayBuffer());
    contentType = imageTypeFromBytes(bytes);
    if (contentType !== uploadedFile.type) {
      throw new Error(`ملف صورة البند رقم ${itemIndex} لا يطابق نوع الصورة المعلن.`);
    }
  } else {
    if (!sourceBucket || !sourcePath) return null;
    if (!sourcePath.startsWith(`${organizationId}/`)) {
      throw new Error(`صورة البند رقم ${itemIndex} لا تخص شركتك.`);
    }
    const { data, error } = await supabase.storage
      .from(sourceBucket)
      .download(sourcePath);
    if (error) {
      throw new Error(`تعذر قراءة صورة البند رقم ${itemIndex}: ${error.message}`);
    }
    if (!data || data.size < 1 || data.size > 5 * 1024 * 1024) {
      throw new Error(`حجم صورة البند رقم ${itemIndex} غير صالح.`);
    }
    bytes = new Uint8Array(await data.arrayBuffer());
    contentType = imageTypeFromBytes(bytes);
    if (!contentType || data.type !== contentType) {
      throw new Error(`صيغة صورة البند رقم ${itemIndex} غير مدعومة أو تالفة.`);
    }
  }

  const extension = contentType ? quoteItemImageExtension(contentType) : null;
  if (!contentType || !extension) {
    throw new Error(`صيغة صورة البند رقم ${itemIndex} غير مدعومة.`);
  }
  const destinationPath = `${organizationId}/items/${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("quote-item-images")
    .upload(destinationPath, bytes, {
      contentType,
      upsert: false,
    });
  if (uploadError) {
    throw new Error(`تعذر حفظ صورة البند رقم ${itemIndex}: ${uploadError.message}`);
  }
  return destinationPath;
}

async function persistQuoteDraft(
  draft: QuoteDraftInput,
  quoteId?: string,
  formData?: FormData,
): Promise<FormState> {
  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };

  const { supabase, membership } = context;
  const productIds = [...new Set(draft.lines.map((line) => line.productId).filter(Boolean))];
  const productsById = new Map<
    string,
    {
      id: string;
      name_ar: string;
      name_en: string | null;
      sku: string | null;
      description: string | null;
      unit: string;
      sale_price: number | string;
      tax_rate: number | string | null;
      is_active: boolean;
      image_path: string | null;
    }
  >();

  if (productIds.length > 0) {
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id, name_ar, name_en, sku, description, unit, sale_price, tax_rate, is_active, image_path")
      .eq("organization_id", membership.organization_id)
      .in("id", productIds);

    if (productsError) return { error: quoteDatabaseError(productsError) };
    for (const product of products ?? []) {
      productsById.set(product.id, product);
    }
  }

  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("id")
    .eq("id", draft.customerId)
    .eq("organization_id", membership.organization_id)
    .maybeSingle();

  if (customerError) return { error: quoteDatabaseError(customerError) };
  if (!customer) return { error: "العميل المختار غير موجود ضمن ملف شركتك." };

  const existingItemsById = new Map<string, { product_id: string | null; image_path: string | null }>();
  if (quoteId) {
    const { data: existingItems, error: existingItemsError } = await supabase
      .from("quote_items")
      .select("id, product_id, image_path")
      .eq("quote_id", quoteId)
      .eq("organization_id", membership.organization_id);
    if (existingItemsError) return { error: quoteDatabaseError(existingItemsError) };
    for (const item of existingItems ?? []) {
      existingItemsById.set(item.id, item);
    }
    const submittedIds = draft.lines
      .map((line) => line.existingItemId)
      .filter((id): id is string => Boolean(id));
    if (
      new Set(submittedIds).size !== submittedIds.length ||
      submittedIds.some((id) => !existingItemsById.has(id))
    ) {
      return { error: "تعذر التحقق من هوية بنود العرض الحالية. أعد تحميل المحرر." };
    }
  } else if (draft.lines.some((line) => line.existingItemId)) {
    return { error: "لا يمكن إعادة استخدام بند محفوظ في عرض جديد." };
  }

  let items: Record<string, string | number | null>[];
  const skippedProductImages: string[] = [];
  let totals: ReturnType<typeof calculateQuoteWithDiscount>["totals"];
  try {
    const preparedLines = draft.lines.map((line, index) => {
      const product = line.productId
        ? productsById.get(line.productId)
        : undefined;
      if (line.productId && (!product || !product.is_active)) {
        throw new Error(`المنتج في البند رقم ${index + 1} غير متاح في شركتك.`);
      }

      const itemName =
        product && draft.documentLanguage === "en" && product.name_en
          ? product.name_en
          : product?.name_ar ?? line.name.trim();
      const itemUnit = line.unit.trim() || product?.unit || "قطعة";
      const itemPrice = line.unitPrice || String(product?.sale_price ?? "0");
      const taxRate =
        line.taxRate || (product?.tax_rate == null ? "0" : String(product.tax_rate));
      return {
        product,
        itemName,
        itemUnit,
        itemPrice,
        taxRate,
        input: {
          quantity: line.quantity,
          unitPrice: itemPrice,
          discountType: line.discountType,
          discountValue: line.discountValue,
          taxRate,
        },
      };
    });

    const result = calculateQuoteWithDiscount(
      preparedLines.map((line) => line.input),
      {
        type: draft.overallDiscountType,
        value: draft.overallDiscountValue || "0",
      },
    );
    items = await Promise.all(preparedLines.map(async (line, index) => {
      const source = draft.lines[index]!;
      const calculated = result.calculatedLines[index]!;
      const fileEntry = formData?.get(`image_${source.key}`);
      const uploadedFile =
        typeof File !== "undefined" && fileEntry instanceof File && fileEntry.size > 0
          ? fileEntry
          : null;
      let sourceBucket: "product-images" | "quote-item-images" | null = null;
      let sourcePath: string | null = null;
      if (uploadedFile) {
        sourceBucket = null;
      } else if (source.imagePath) {
        const existingItem = source.existingItemId
          ? existingItemsById.get(source.existingItemId)
          : null;
        if (
          source.existingItemId &&
          existingItem?.image_path !== source.imagePath
        ) {
          throw new Error(`صورة البند رقم ${index + 1} لم تعد مطابقة للعرض. أعد تحميل المحرر.`);
        }
        sourceBucket = "quote-item-images";
        sourcePath = source.imagePath;
      } else if (line.product?.image_path) {
        // صورة المنتج من الكتالوج اختيارية: إن كان مسارها غير صالح أو الملف مفقودًا
        // نحفظ البند بدون صورة ونخبر المستخدم، بدل أن نمنع حفظ العرض كله.
        // الحد الفعلي للعزل هو بادئة الشركة؛ المسارات القديمة قد تحوي مجلد products/.
        if (line.product.image_path.startsWith(`${membership.organization_id}/`)) {
          sourceBucket = productImageBucket(line.product.image_path);
          sourcePath = line.product.image_path;
        } else {
          skippedProductImages.push(line.product.name_ar ?? line.itemName);
        }
      }
      let imagePath: string | null = null;
      if (sourceBucket && sourcePath && !uploadedFile && line.product?.image_path === sourcePath) {
        try {
          imagePath = await copyQuoteItemImage(
            supabase,
            membership.organization_id,
            sourceBucket,
            sourcePath,
            uploadedFile,
            index + 1,
          );
        } catch {
          skippedProductImages.push(line.product?.name_ar ?? line.itemName);
          imagePath = null;
        }
      } else {
        imagePath = await copyQuoteItemImage(
          supabase,
          membership.organization_id,
          sourceBucket,
          sourcePath,
          uploadedFile,
          index + 1,
        );
      }
      return {
        existing_item_id: source.existingItemId,
        image_path: imagePath,
        product_id: line.product?.id ?? null,
        name: line.itemName,
        description: source.description.trim() || line.product?.description || "",
        sku: line.product?.sku ?? "",
        unit: line.itemUnit,
        quantity: source.quantity,
        unit_price: line.itemPrice,
        discount_type: "fixed",
        discount_value: calculated.discountAmount,
        tax_rate: line.taxRate,
        ...calculated,
      };
    }));
    totals = result.totals;
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "تعذر حساب إجماليات العرض.",
    };
  }

  const { data: savedQuoteId, error: saveError } = await supabase.rpc(
    "save_quote_draft_with_images",
    {
      target_quote_id: quoteId ?? null,
      target_organization_id: membership.organization_id,
      target_document_language: draft.documentLanguage,
      quote_data: {
        issue_date: draft.issueDate,
        expiry_date: draft.expiryDate || null,
        delivery_days: draft.deliveryDays || null,
        customer_id: draft.customerId,
        title: draft.title.trim(),
        notes: draft.notes.trim(),
        terms: draft.terms.trim(),
        totals,
      },
      item_data: items,
    },
  );

  if (saveError) return { error: quoteDatabaseError(saveError) };
  revalidatePath("/quotes");
  revalidatePath("/products");
  revalidatePath(`/quotes/${savedQuoteId}`);
  return {
    quoteId: savedQuoteId,
    success: "تم حفظ مسودة عرض السعر.",
    skippedImages: [...new Set(skippedProductImages)],
  };
}

export async function saveQuoteDraft(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const draft = parseQuoteDraft(formData.get("draft"));
    const quoteId = String(formData.get("quote_id") ?? "");
    if (
      quoteId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        quoteId,
      )
    ) {
      return { error: "معرّف العرض غير صالح." };
    }
    return await persistQuoteDraft(draft, quoteId || undefined, formData);
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "تعذر حفظ العرض.",
    };
  }
}

export async function createQuoteCustomer(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim();
  const contactPerson = String(formData.get("contact_person") ?? "").trim();
  const address = String(formData.get("address") ?? "").trim();

  if (name.length < 2 || name.length > 180) {
    return { error: "اسم العميل يجب أن يتراوح بين حرفين و180 حرفًا." };
  }
  if (contactPerson.length > 120) return { error: "اسم المسؤول أطول من المسموح." };
  if (address.length > 1000) return { error: "العنوان أطول من المسموح." };
  if (email && (email.length > 320 || !/^[^\s@]+@[^\s@]+$/.test(email))) {
    return { error: "البريد الإلكتروني غير صالح." };
  }
  if (phone.length > 40) return { error: "رقم الهاتف أطول من المسموح." };

  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const duplicateChecks = await Promise.all([
    context.supabase
      .from("customers")
      .select("id")
      .eq("organization_id", context.membership.organization_id)
      .eq("name", name)
      .limit(1),
    ...(email
      ? [context.supabase
          .from("customers")
          .select("id")
          .eq("organization_id", context.membership.organization_id)
          .eq("email", email)
          .limit(1)]
      : []),
    ...(phone
      ? [context.supabase
          .from("customers")
          .select("id")
          .eq("organization_id", context.membership.organization_id)
          .eq("phone", phone)
          .limit(1)]
      : []),
  ]);
  if (duplicateChecks.some((check) => check.error)) {
    const failedCheck = duplicateChecks.find((check) => check.error)?.error;
    return { error: quoteDatabaseError(failedCheck ?? {}) };
  }
  if (duplicateChecks.some((check) => check.data?.length)) {
    return {
      error: "توجد بيانات عميل مطابقة أو مشابهة. لم نضف سجلًا جديدًا؛ أغلق النافذة واختر العميل الموجود أو راجع دليل العملاء.",
    };
  }
  const { data: customer, error } = await context.supabase
    .from("customers")
    .insert({
      organization_id: context.membership.organization_id,
      name,
      email: email || null,
      phone: phone || null,
      ...(contactPerson ? { contact_person: contactPerson } : {}),
      address: address || null,
    })
    .select("id")
    .single();

  if (error) return { error: quoteDatabaseError(error) };
  revalidatePath("/quotes/new");
  return {
    customerId: customer.id,
    customer: { id: customer.id, name, email, phone },
    success: "تمت إضافة العميل.",
  };
}

// حذف مسودة نهائيًا بعد تأكيد المستخدم فقط. دالة القاعدة تشترط سببًا لسجل التدقيق، فيُرسل سبب ثابت.
// العروض المرسلة والمعتمدة تُؤرشف بدلًا من حذفها.
export async function deleteQuote(_previousState: FormState, formData: FormData): Promise<FormState> {
  const quoteId = String(formData.get("quote_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(quoteId)) {
    return { error: "معرّف العرض غير صالح." };
  }
  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("delete_quote", {
    target_quote_id: quoteId,
    target_organization_id: context.membership.organization_id,
    delete_reason: "حذف بتأكيد المستخدم",
  });
  if (error) return { error: quoteDatabaseError(error) };
  revalidatePath("/quotes");
  return { success: "تم حذف المسودة." };
}

// استعادة عرض مؤرشف للمالك والمدير والمسؤول فقط. تحتفظ بالحالة السابقة، ولا تعيد العرض إلى المسودة.
export async function unarchiveQuote(_previousState: FormState, formData: FormData): Promise<FormState> {
  const quoteId = String(formData.get("quote_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(quoteId)) {
    return { error: "معرّف العرض غير صالح." };
  }
  if (reason.length < 3 || reason.length > 500) return { error: "اكتب سبب الاستعادة (من 3 إلى 500 حرف)." };
  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("unarchive_quote", {
    target_quote_id: quoteId,
    target_organization_id: context.membership.organization_id,
    restore_reason: reason,
  });
  if (error) return { error: quoteDatabaseError(error) };
  revalidatePath("/quotes");
  return { success: "تمت استعادة العرض." };
}
// أرشفة العرض: لا تحذف البيانات ولا البنود ولا سجل التاريخ، وتُسجّل الهوية والتوقيت والسبب.
export async function archiveQuote(_previousState: FormState, formData: FormData): Promise<FormState> {
  const quoteId = String(formData.get("quote_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(quoteId)) {
    return { error: "معرّف العرض غير صالح." };
  }
  if (reason.length < 3 || reason.length > 500) return { error: "اكتب سبب الأرشفة (من 3 إلى 500 حرف)." };
  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("archive_quote", {
    target_quote_id: quoteId,
    target_organization_id: context.membership.organization_id,
    archive_reason_value: reason,
  });
  if (error) return { error: quoteDatabaseError(error) };
  revalidatePath("/quotes");
  return { success: "تمت أرشفة العرض." };
}
export async function changeQuoteStatus(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const quoteId = String(formData.get("quote_id") ?? "");
  const nextStatus = String(formData.get("status") ?? "");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      quoteId,
    ) ||
    !isQuoteStatus(nextStatus)
  ) {
    return { error: "بيانات تغيير الحالة غير صالحة." };
  }

  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("change_quote_status", {
    target_quote_id: quoteId,
    target_organization_id: context.membership.organization_id,
    next_status: nextStatus,
  });
  if (error) return { error: quoteDatabaseError(error) };
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${quoteId}`);
  return { success: "تم تحديث حالة العرض." };
}

export async function duplicateQuoteDraft(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const quoteId = String(formData.get("quote_id") ?? "");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      quoteId,
    )
  ) {
    return { error: "معرّف العرض غير صالح." };
  }

  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };

  const { data: quote, error: quoteError } = await context.supabase
    .from("quotes")
    .select("issue_date, expiry_date, delivery_days, customer_id, title, notes, terms, document_language")
    .eq("id", quoteId)
    .eq("organization_id", context.membership.organization_id)
    .maybeSingle();

  if (quoteError) return { error: quoteDatabaseError(quoteError) };
  if (!quote) return { error: "العرض غير موجود ضمن ملف شركتك." };

  const { data: items, error: itemsError } = await context.supabase
    .from("quote_items")
    .select(
      "product_id, name_snapshot, description_snapshot, unit_snapshot, quantity, unit_price, discount_type, discount_value, tax_rate, image_path",
    )
    .eq("quote_id", quoteId)
    .eq("organization_id", context.membership.organization_id)
    .order("position", { ascending: true });

  if (itemsError) return { error: quoteDatabaseError(itemsError) };

  const draft: QuoteDraftInput = {
    issueDate: saudiToday(),
    expiryDate:
      quote.expiry_date &&
      quote.expiry_date >= saudiToday()
        ? quote.expiry_date
        : "",
    deliveryDays: quote.delivery_days === null || quote.delivery_days === undefined ? "" : String(quote.delivery_days),
    documentLanguage: quote.document_language ?? "ar",
    customerId: quote.customer_id ?? "",
    title: quote.title ? `${quote.title} (نسخة)` : "",
    notes: quote.notes ?? "",
    terms: quote.terms ?? "",
    overallDiscountType: "fixed",
    overallDiscountValue: "0",
    lines: (items ?? []).map((item) => ({
      key: randomUUID(),
      existingItemId: null,
      imagePath: item.image_path,
      productId: item.product_id ?? "",
      name: item.name_snapshot,
      description: item.description_snapshot ?? "",
      unit: item.unit_snapshot,
      quantity: String(item.quantity),
      unitPrice: String(item.unit_price),
      discountType: item.discount_type as DiscountType,
      discountValue: String(item.discount_value),
      taxRate: String(item.tax_rate),
    })),
  };

  return persistQuoteDraft(draft);
}

export async function saveQuoteSettings(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const numberPrefix = String(formData.get("number_prefix") ?? "").trim();
  const numberPadding = String(formData.get("number_padding") ?? "");
  const defaultTaxRate = String(formData.get("default_tax_rate") ?? "").trim();
  const defaultTerms = String(formData.get("default_terms") ?? "").trim();
  const brandColor = String(formData.get("brand_color") ?? "").trim();
  const showSku = formData.get("show_sku") === "on";
  const showDiscount = formData.get("show_discount") === "on";
  const showTax = formData.get("show_tax") === "on";
  const footer = String(formData.get("footer") ?? "").trim();
  // ترويسة عرض السعر: الاسم والسجل والرقم الضريبي والعنوان بالعربية والإنجليزية.
  const letterheadKeys = ["name_ar", "cr_ar", "tax_ar", "address_ar", "name_en", "cr_en", "tax_en", "address_en"] as const;
  const letterhead: Record<string, string> = {};
  for (const key of letterheadKeys) {
    const value = String(formData.get(`letterhead_${key}`) ?? "").trim();
    if (value.length > 300) return { error: "أحد حقول ترويسة عرض السعر أطول من المسموح." };
    if (value) letterhead[key] = value;
  }
  const companyNameEn = letterhead.name_en ?? "";

  if (!/^[\p{L}\p{N}_-]{1,12}$/u.test(numberPrefix)) {
    return { error: "بادئة الترقيم يجب أن تكون من 1 إلى 12 حرفًا أو رقمًا." };
  }
  if (!/^\d{1,2}$/.test(numberPadding) || Number(numberPadding) < 1 || Number(numberPadding) > 12) {
    return { error: "طول رقم التسلسل يجب أن يكون بين 1 و12." };
  }
  if (
    defaultTaxRate &&
    (!/^\d{1,3}(?:\.\d{1,4})?$/.test(defaultTaxRate) ||
      Number(defaultTaxRate) > 100)
  ) {
    return { error: "نسبة الضريبة الافتراضية يجب أن تكون بين 0 و100." };
  }
  if (
    defaultTerms.length > 10_000 ||
    footer.length > 1000
  ) {
    return { error: "تجاوزت الشروط أو العنوان الحد المسموح." };
  }
  if (!/^#[0-9a-f]{6}$/i.test(brandColor)) {
    return { error: "اختر لونًا صحيحًا للهوية." };
  }
  if (companyNameEn.length > 160) {
    return { error: "الاسم الإنجليزي يتجاوز 160 حرفًا." };
  }

  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const canManageCompany =
    context.membership.role === "owner" ||
    (context.membership.permissions ?? []).includes("company.manage");
  if (!canManageCompany) {
    return { error: "تحتاج صلاحية إدارة ملف الشركة لتعديل إعدادات عروض الأسعار." };
  }

  const { data: updatedSettings, error } = await context.supabase
    .from("quote_settings")
    .update({
      number_prefix: numberPrefix,
      number_padding: Number(numberPadding),
      default_tax_rate: defaultTaxRate || null,
      default_terms: defaultTerms || null,
      brand_color: brandColor,
      show_sku: showSku,
      show_discount: showDiscount,
      show_tax: showTax,
      footer: footer || null,
      company_name_en: companyNameEn || null,
      letterhead,
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", context.membership.organization_id)
    .select("organization_id")
    .maybeSingle();
  if (error) return { error: quoteDatabaseError(error) };
  if (!updatedSettings) return { error: "لم يتم حفظ الإعدادات. تحقق من صلاحيات ملف الشركة." };

  revalidatePath("/quotes");
  revalidatePath("/quotes/settings");
  return { success: "تم حفظ إعدادات عروض الأسعار." };
}

export async function importSalesInvoiceBatch(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const source = String(formData.get("source") ?? "");
  const fileName = String(formData.get("file_name") ?? "").trim();
  const serializedInvoices = formData.get("invoices");
  if (!["daftra", "other"].includes(source)) {
    return { error: "اختر مصدر الاستيراد." };
  }
  if (!fileName || fileName.length > 255) {
    return { error: "اسم ملف الاستيراد غير صالح." };
  }
  if (
    typeof serializedInvoices !== "string" ||
    serializedInvoices.length > 650_000
  ) {
    return { error: "ملف الاستيراد كبير جدًا أو بياناته غير صالحة." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(serializedInvoices);
  } catch {
    return { error: "تعذر قراءة بيانات الفواتير." };
  }
  if (!isSalesInvoiceImportArray(parsed)) {
    return { error: "تأكد من صحة بيانات الفواتير وبنودها قبل الاستيراد." };
  }
  if (parsed.some((invoice) => invoice.errors.length > 0)) {
    return { error: "صحح أخطاء الفواتير في المعاينة قبل اعتماد الاستيراد." };
  }

  const context = await getQuoteContext();
  if ("error" in context) return { error: context.error };
  const { data, error } = await context.supabase.rpc(
    "import_sales_invoice_batch",
    {
      target_organization_id: context.membership.organization_id,
      target_source: source,
      target_file_name: fileName,
      invoice_data: parsed,
    },
  );
  if (error) return { error: quoteDatabaseError(error) };
  const counts = Array.isArray(data) ? data[0] : data;
  if (!counts?.batch_id) {
    return { error: "لم يُرجع الخادم نتيجة صالحة للاستيراد." };
  }

  revalidatePath("/sales");
  revalidatePath("/sales/reports");
  revalidatePath(`/sales/imports/${counts.batch_id}`);
  return {
    batchId: counts.batch_id,
    batchIds: [counts.batch_id],
    importedCount: counts.imported_count,
    updatedCount: counts.updated_count,
    failedCount: counts.failed_count,
    success:
      counts.failed_count > 0
        ? `اكتمل الاستيراد مع ${counts.failed_count} صفوف تحتاج مراجعة.`
        : "اكتمل استيراد فواتير المبيعات.",
  };
}

function isSalesInvoiceImportArray(
  value: unknown,
): value is Array<Record<string, unknown> & { errors: unknown[] }> {
  if (!Array.isArray(value) || value.length < 1 || value.length > 500) {
    return false;
  }
  return value.every((invoice) => {
    if (
      !invoice ||
      typeof invoice !== "object" ||
      Array.isArray(invoice) ||
      !Array.isArray(invoice.errors) ||
      invoice.errors.length > 0 ||
      !Array.isArray(invoice.header_conflicts) ||
      invoice.header_conflicts.length > 0 ||
      !Array.isArray(invoice.items) ||
      invoice.items.length > 500 ||
      !Array.isArray(invoice.payments) ||
      invoice.payments.length > 100 ||
      typeof invoice.source_invoice_id !== "string" ||
      invoice.source_invoice_id.length < 1 ||
      invoice.source_invoice_id.length > 180 ||
      typeof invoice.invoice_number !== "string" ||
      invoice.invoice_number.length < 1 ||
      invoice.invoice_number.length > 100 ||
      typeof invoice.customer_name !== "string" ||
      invoice.customer_name.length < 1 ||
      invoice.customer_name.length > 180 ||
      typeof invoice.source_customer_id !== "string" ||
      invoice.source_customer_id.length > 180 ||
      typeof invoice.issue_date !== "string" ||
      typeof invoice.currency_code !== "string" ||
      !/^[A-Z]{3}$/.test(invoice.currency_code) ||
      typeof invoice.source_grand_total !== "string" ||
      typeof invoice.source_raw !== "object" ||
      invoice.source_raw === null ||
      Array.isArray(invoice.source_raw)
    ) {
      return false;
    }
    return invoice.items.every(
      (item: unknown) =>
        item !== null &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        "name" in item &&
        typeof item.name === "string" &&
        "quantity" in item &&
        typeof item.quantity === "string" &&
        "unit_price" in item &&
        typeof item.unit_price === "string" &&
        "source_raw" in item &&
        typeof item.source_raw === "object" &&
        item.source_raw !== null &&
        !Array.isArray(item.source_raw),
    );
  });
}

export async function createOrganization(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const companyData = readCompanyForm(formData);
  if ("error" in companyData) return { error: companyData.error };
  const slug = `company-${randomUUID().replaceAll("-", "").slice(0, 12)}`;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }

  const { error } = await supabase.rpc("create_organization_profile", {
    organization_slug: slug,
    company_data: companyData,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "حسابك مرتبط بملف شركة بالفعل." };
    }
    if (error.code === "P0001") {
      return { error: "لديك ملف شركة مرتبط بهذا الحساب بالفعل." };
    }
    if (error.code === "42883" || error.code === "PGRST202") {
      return {
        error: "قاعدة البيانات غير مهيأة لملف الشركة. طبّق ترحيل الملف الشخصي والشركة أولًا.",
      };
    }
    return { error: `تعذر إنشاء الشركة: ${error.message}` };
  }

  revalidatePath("/");
  return { success: "تم حفظ ملف الشركة بنجاح." };
}

function readCompanyForm(formData: FormData) {
  const keys = [
    "name",
    "trade_name",
    "business_type",
    "business_description",
    "country",
    "city",
    "address",
    "contact_phone",
    "contact_email",
    "website",
    "tax_number",
    "commercial_registration",
    "national_address",
    "currency_code",
    "document_language",
    "timezone",
    "logo_url",
  ] as const;
  const companyData: Record<string, string | null> = {};
  for (const key of keys) {
    const value = String(formData.get(key) ?? "").trim();
    companyData[key] = value || null;
  }

  const maximumLengths: Record<(typeof keys)[number], number> = {
    name: 120,
    trade_name: 160,
    business_type: 120,
    business_description: 2000,
    country: 100,
    city: 100,
    address: 1000,
    contact_phone: 40,
    contact_email: 320,
    website: 2048,
    tax_number: 80,
    commercial_registration: 80,
    national_address: 200,
    currency_code: 3,
    document_language: 2,
    timezone: 100,
    logo_url: 2048,
  };
  for (const key of keys) {
    const value = companyData[key] ?? "";
    if (value.length > maximumLengths[key]) {
      return { error: `تجاوز حقل ${key} الحد المسموح.` };
    }
  }

  const name = companyData.name ?? "";
  if (name.length < 2) {
    return { error: "اسم الشركة يجب أن يتراوح بين حرفين و120 حرفًا." };
  }
  const email = companyData.contact_email ?? "";
  if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { error: "البريد الإلكتروني للشركة غير صالح." };
  }
  const website = companyData.website ?? "";
  if (website) {
    try {
      if (new URL(website).protocol !== "https:") {
        return { error: "رابط الموقع يجب أن يبدأ بـ HTTPS." };
      }
    } catch {
      return { error: "رابط الموقع غير صالح." };
    }
  }
  const logoUrl = companyData.logo_url ?? "";
  if (logoUrl) {
    // الشعار يُرفع إلى تخزين Supabase الخاص بالمشروع. في التطوير المحلي يكون عنوان التخزين http
    // على 127.0.0.1، لذلك نقبل أصل Supabase المضبوط نفسه إلى جانب الروابط https.
    const supabaseOrigin = (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
      } catch {
        return null;
      }
    })();
    try {
      const parsedLogo = new URL(logoUrl);
      const fromProjectStorage = supabaseOrigin !== null && parsedLogo.origin === supabaseOrigin;
      if (parsedLogo.protocol !== "https:" && !fromProjectStorage) {
        return { error: "رابط الشعار غير صالح." };
      }
    } catch {
      return { error: "رابط الشعار غير صالح." };
    }
  }
  if (
    companyData.currency_code &&
    !/^[A-Za-z]{3}$/.test(companyData.currency_code)
  ) {
    return { error: "رمز العملة يجب أن يتكون من ثلاثة أحرف." };
  }
  if (
    companyData.document_language &&
    !["ar", "en"].includes(companyData.document_language)
  ) {
    return { error: "لغة المستندات غير مدعومة." };
  }
  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: companyData.timezone || "Asia/Riyadh",
    });
  } catch {
    return { error: "المنطقة الزمنية غير صالحة." };
  }

  return {
    ...companyData,
    currency_code: (companyData.currency_code || "SAR").toUpperCase(),
    document_language: companyData.document_language || "ar",
    timezone: companyData.timezone || "Asia/Riyadh",
  };
}

export async function updateOrganizationProfile(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const companyData = readCompanyForm(formData);
  if ("error" in companyData) return { error: companyData.error };

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }

  const { error } = await supabase.rpc("update_organization_profile", {
    company_data: companyData,
  });
  if (error) {
    if (error.code === "42501") {
      return { error: "لا تملك صلاحية تعديل بيانات الشركة." };
    }
    if (error.code === "42883" || error.code === "PGRST202") {
      return { error: "طبّق ترحيل الملف الشخصي والشركة أولًا." };
    }
    return { error: `تعذر حفظ بيانات الشركة: ${error.message}` };
  }

  revalidatePath("/");
  revalidatePath("/company");
  revalidatePath("/quotes");
  revalidatePath("/quotes/settings");
  return { success: "تم حفظ بيانات الشركة." };
}

// الحساب البنكي للشركة يُعرض في كل عروض الأسعار، ويعدّله المالك أو المدير فقط.
export async function updateOrganizationBankDetails(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const bankName = String(formData.get("bank_name") ?? "").trim();
  const bankAccountName = String(formData.get("bank_account_name") ?? "").trim();
  const bankAccountNumber = String(formData.get("bank_account_number") ?? "").trim();
  const bankIban = String(formData.get("bank_iban") ?? "").replace(/\s+/g, "").toUpperCase();

  if (bankIban && !/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(bankIban)) {
    return { error: "رقم الآيبان غير صالح. يبدأ برمز الدولة مثل SA ويتبعه الأرقام." };
  }
  if (
    bankName.length > 160 ||
    bankAccountName.length > 160 ||
    bankAccountNumber.length > 64
  ) {
    return { error: "إحدى البيانات البنكية تتجاوز الحد المسموح." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }

  const { error } = await supabase.rpc("update_organization_bank_details", {
    bank_data: {
      bank_name: bankName,
      bank_account_name: bankAccountName,
      bank_account_number: bankAccountNumber,
      bank_iban: bankIban,
    },
  });
  if (error) {
    if (error.code === "42501") {
      return { error: "تعديل البيانات البنكية متاح لمالك الشركة أو مديرها فقط." };
    }
    if (error.code === "42883" || error.code === "PGRST202") {
      return { error: "طبّق ترحيل البيانات البنكية للشركة أولًا." };
    }
    return { error: "تعذر حفظ البيانات البنكية. حاول مرة أخرى." };
  }

  revalidatePath("/company");
  revalidatePath("/quotes");
  return { success: "تم حفظ الحساب البنكي للشركة." };
}

export async function updateOwnProfile(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  const avatarPath = String(formData.get("avatar_path") ?? "").trim();
  if (
    fullName.length < 2 ||
    fullName.length > 120 ||
    (avatarPath &&
      !/^[0-9a-f-]{36}\/avatar-[0-9a-f-]{36}$/i.test(avatarPath))
  ) {
    return { error: "تحقق من الاسم ورقم الجوال والصورة الشخصية." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }
  if (avatarPath && !avatarPath.startsWith(`${user.id}/avatar-`)) {
    return { error: "مسار الصورة الشخصية غير صالح." };
  }

  const { error } = await supabase.rpc("update_own_profile", {
    full_name_value: fullName,
    phone_value: null,
    avatar_path_value: avatarPath || null,
  });
  if (error) {
    if (error.code === "42883" || error.code === "PGRST202") {
      return { error: "طبّق ترحيل الملف الشخصي والشركة أولًا." };
    }
    return { error: `تعذر حفظ الملف الشخصي: ${error.message}` };
  }

  revalidatePath("/");
  revalidatePath("/profile");
  return { success: "تم حفظ بياناتك الشخصية." };
}

export async function requestEmailChange(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "أدخل بريدًا إلكترونيًا صالحًا." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }
  if (!user.email_confirmed_at) {
    return { error: "أكد بريدك الإلكتروني قبل تغيير بيانات الحساب." };
  }
  if (email.toLowerCase() === user.email?.toLowerCase()) {
    return { error: "هذا البريد هو البريد الحالي للحساب." };
  }

  const { error } = await supabase.auth.updateUser({ email });
  if (error) return { error: `تعذر طلب تغيير البريد: ${error.message}` };
  return { success: "أرسلنا رابط تحقق إلى البريد الجديد. سيبقى بريدك الحالي فعالًا حتى تأكيده." };
}

export async function changeOwnPassword(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");
  if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return { error: "استخدم 8 أحرف على الأقل، مع حرف ورقم." };
  }
  if (password !== confirmation) {
    return { error: "كلمتا المرور غير متطابقتين." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: "انتهت الجلسة. سجّل الدخول مجددًا ثم حاول." };
  }
  if (!user.email_confirmed_at) {
    return { error: "أكد بريدك الإلكتروني قبل تغيير كلمة المرور." };
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: `تعذر تغيير كلمة المرور: ${error.message}` };
  return { success: "تم تغيير كلمة المرور بنجاح." };
}
