"use server";

import { revalidatePath } from "next/cache";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { canCreateProduct, canDeleteProduct, canEditProduct } from "@/lib/catalog/permissions";
import {
  validateProductInput,
  type ProductFormInput,
} from "@/lib/products/validation";
import { productImagePath, validateProductImage } from "@/lib/products/image-rules";
import { isAllowedStoreImageUrl, type StoreProduct } from "@/lib/products/store-import";

const productImageBucket = "product-images";

// الصورة القديمة لا تُحذف من التخزين: عروض الأسعار المحفوظة تحتفظ بمسارها في لقطة البند.
export async function uploadProductImage(productId: string, formData: FormData) {
  const context = await getQuoteWorkspace();
    if (!(canEditProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const file = formData.get("image");
  if (!(file instanceof File)) return { error: "اختر ملف صورة." };

  const problem = validateProductImage(file);
  if (problem) return { error: problem };

  const { data: product, error: productError } = await context.supabase
    .from("products")
    .select("id")
    .eq("id", productId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (productError) return { error: `تعذر تحميل المنتج: ${productError.message}` };
  if (!product) return { error: "المنتج غير موجود أو لا تملك صلاحية تعديله." };

  const path = productImagePath(context.organizationId, productId, file.type);
  const { error: uploadError } = await context.supabase.storage
    .from(productImageBucket)
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (uploadError) return { error: `تعذر رفع الصورة: ${uploadError.message}` };

  const { error: updateError } = await context.supabase
    .from("products")
    .update({ image_path: path, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("organization_id", context.organizationId);
  if (updateError) {
    await context.supabase.storage.from(productImageBucket).remove([path]);
    return { error: `تعذر حفظ الصورة في المنتج: ${updateError.message}` };
  }

  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  return {};
}

type WorkspaceContext = Awaited<ReturnType<typeof getQuoteWorkspace>>;

const storeImportDefaults: ProductFormInput = {
  name_ar: "",
  sku: "",
  barcode: "",
  description: "",
  unit: "قطعة",
  category_id: "",
  product_type: "product",
  sale_price: "",
  cost_price: "",
  currency_code: "SAR",
  default_discount_type: "fixed",
  default_discount_value: "",
  tax_mode: "default",
  tax_rate: "",
  supplier_id: "",
  internal_notes: "",
  is_active: true,
};

// يستورد دفعة من المنتجات من ملف المتجر. المنتج المسجل بالاسم نفسه يُتخطى ولا يُكرَّر.
// الصور تُحمَّل من روابط CDN المسموحة فقط، والدفعة محدودة لتبقى ضمن زمن الطلب.
export async function importStoreProducts(items: StoreProduct[]) {
  const context = await getQuoteWorkspace();
    if (!(canCreateProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  if (!Array.isArray(items) || items.length < 1 || items.length > 25) {
    return { error: "استورد من 1 إلى 25 منتجًا في الدفعة الواحدة." };
  }

  const { data: existing, error: existingError } = await context.supabase
    .from("products")
    .select("name_ar")
    .eq("organization_id", context.organizationId);
  if (existingError) return { error: `تعذر قراءة المنتجات الحالية: ${existingError.message}` };

  const knownNames = new Set((existing ?? []).map((row) => row.name_ar.trim().toLowerCase()));
  let created = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const item of items) {
    const name = item.name.trim();
    if (knownNames.has(name.toLowerCase())) {
      skipped += 1;
      continue;
    }

    const saved = await saveProduct(null, {
      ...storeImportDefaults,
      name_ar: name,
      sale_price: String(item.price),
      tax_mode: item.taxExempt ? "exempt" : "default",
    });
    if (saved.error || !saved.id) {
      failures.push(`${name}: ${saved.error ?? "تعذر الحفظ"}`);
      continue;
    }
    created += 1;
    knownNames.add(name.toLowerCase());

    if (!item.image || !isAllowedStoreImageUrl(item.image)) continue;
    try {
      const response = await fetch(item.image, {
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = (response.headers.get("content-type") ?? "").split(";")[0];
      const file = new File([await response.arrayBuffer()], "store-image", { type });
      const attached = await attachStoreImage(context, saved.id, file);
      if (attached.error) failures.push(`${name} (الصورة): ${attached.error}`);
    } catch {
      failures.push(`${name} (الصورة): تعذر تحميل الصورة من المتجر.`);
    }
  }

  revalidatePath("/products");
  return { created, skipped, failures };
}

async function attachStoreImage(context: WorkspaceContext, productId: string, file: File) {
  const problem = validateProductImage(file);
  if (problem) return { error: problem };

  const path = productImagePath(context.organizationId, productId, file.type);
  const { error: uploadError } = await context.supabase.storage
    .from(productImageBucket)
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (uploadError) return { error: `تعذر رفع الصورة: ${uploadError.message}` };

  const { error: updateError } = await context.supabase
    .from("products")
    .update({ image_path: path, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("organization_id", context.organizationId);
  if (updateError) {
    await context.supabase.storage.from(productImageBucket).remove([path]);
    return { error: `تعذر حفظ الصورة في المنتج: ${updateError.message}` };
  }
  return {};
}

export async function removeProductImage(productId: string) {
  const context = await getQuoteWorkspace();
    if (!(canEditProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { error } = await context.supabase
    .from("products")
    .update({ image_path: null, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("organization_id", context.organizationId);
  if (error) return { error: `تعذر حذف الصورة: ${error.message}` };

  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  return {};
}

export type ProductSaveState = {
  error?: string;
  id?: string;
  fieldErrors?: Partial<Record<keyof ProductFormInput, string>>;
};

export async function saveProduct(
  productId: string | null,
  input: ProductFormInput,
): Promise<ProductSaveState> {
  const context = await getQuoteWorkspace();
    if (!(productId ? canEditProduct(context) : canCreateProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const validation = validateProductInput(input);
  if (!validation.ok) {
    return { error: "راجع الحقول المحددة قبل الحفظ.", fieldErrors: validation.errors };
  }

  const { value } = validation;
  const query = productId
    ? context.supabase
        .from("products")
        .update({ ...value, updated_at: new Date().toISOString() })
        .eq("id", productId)
        .eq("organization_id", context.organizationId)
        .select("id")
        .maybeSingle()
    : context.supabase
        .from("products")
        .insert({ ...value, organization_id: context.organizationId })
        .select("id")
        .single();

  const { data, error } = await query;
  if (error) return productSaveError(error);
  if (!data) return { error: "المنتج غير موجود أو لا تملك صلاحية تعديله." };

  revalidatePath("/products");
  revalidatePath(`/products/${data.id}`);
  return { id: data.id };
}

export async function setProductArchived(productId: string, archived: boolean) {
  const context = await getQuoteWorkspace();
    if (!(canEditProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { error } = await context.supabase
    .from("products")
    .update({ is_active: !archived, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("organization_id", context.organizationId);
  if (error) return { error: `تعذر تحديث حالة المنتج: ${error.message}` };

  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  return {};
}

// حذف نهائي بعد تأكيد المستخدم. سياسة RLS تحصره فيمن يملك صلاحية إدارة العمليات،
// وبنود العروض والفواتير القديمة تبقى بنسختها المحفوظة ويُفرَّغ ربطها بالمنتج فقط.
// صورة المنتج لا تُحذف من التخزين تلقائيًا.
export async function deleteProduct(productId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId)) {
    return { error: "معرّف المنتج غير صالح." };
  }
  const context = await getQuoteWorkspace();
    if (!(canDeleteProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { data, error } = await context.supabase
    .from("products")
    .delete()
    .eq("id", productId)
    .eq("organization_id", context.organizationId)
    .select("id");
  if (error) return { error: `تعذر حذف المنتج: ${error.message}` };
  if (!data?.length) return { error: "المنتج غير موجود أو لا تملك صلاحية حذفه." };

  revalidatePath("/products");
  return {};
}

export async function saveCategory(categoryId: string | null, name: string, parentId: string) {
  const context = await getQuoteWorkspace();
    if (!(categoryId ? canEditProduct(context) : canCreateProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 120) {
    return { error: "اسم التصنيف يجب أن يكون بين حرفين و120 حرفًا." };
  }

  const payload = {
    name: trimmed,
    parent_id: parentId && parentId !== categoryId ? parentId : null,
    updated_at: new Date().toISOString(),
  };
  const query = categoryId
    ? context.supabase
        .from("product_categories")
        .update(payload)
        .eq("id", categoryId)
        .eq("organization_id", context.organizationId)
    : context.supabase
        .from("product_categories")
        .insert({ ...payload, organization_id: context.organizationId });

  const { error } = await query;
  if (error) {
    if (error.code === "23505") return { error: "يوجد تصنيف بهذا الاسم بالفعل." };
    return { error: `تعذر حفظ التصنيف: ${error.message}` };
  }

  revalidatePath("/products/categories");
  revalidatePath("/products");
  return {};
}

// التصنيف غير المستخدم يُحذف، والمستخدم يُؤرشف حتى لا تتأثر المنتجات القائمة.
export async function removeOrArchiveCategory(categoryId: string) {
  const context = await getQuoteWorkspace();
    if (!(canDeleteProduct(context))) return { error: "لا تملك صلاحية تنفيذ هذا الإجراء." };
  const { count, error: countError } = await context.supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("category_id", categoryId)
    .eq("organization_id", context.organizationId);
  if (countError) return { error: `تعذر فحص المنتجات: ${countError.message}` };

  const query =
    (count ?? 0) > 0
      ? context.supabase
          .from("product_categories")
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq("id", categoryId)
          .eq("organization_id", context.organizationId)
      : context.supabase
          .from("product_categories")
          .delete()
          .eq("id", categoryId)
          .eq("organization_id", context.organizationId);

  const { error } = await query;
  if (error) return { error: `تعذر تحديث التصنيف: ${error.message}` };

  revalidatePath("/products/categories");
  revalidatePath("/products");
  return { archived: (count ?? 0) > 0 };
}

function productSaveError(error: { code?: string; message: string }): ProductSaveState {
  if (error.code === "23505") {
    if (error.message.includes("products_organization_sku_idx")) {
      return {
        error: "راجع الحقول المحددة قبل الحفظ.",
        fieldErrors: { sku: "رمز SKU مستخدم لمنتج آخر في شركتك." },
      };
    }
    if (error.message.includes("products_organization_barcode_idx")) {
      return {
        error: "راجع الحقول المحددة قبل الحفظ.",
        fieldErrors: { barcode: "الباركود مستخدم لمنتج آخر في شركتك." },
      };
    }
  }
  if (error.code === "42501") {
    return { error: "لا تملك صلاحية إدارة المنتجات في هذه الشركة." };
  }
  return { error: `تعذر حفظ المنتج: ${error.message}` };
}
