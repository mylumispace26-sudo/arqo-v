import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { productImageBucket } from "@/lib/products/image-rules";

export type ProductRow = {
  id: string;
  name_ar: string;
  name_en: string | null;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  unit: string;
  product_type: "product" | "service";
  category_id: string | null;
  product_categories: { name: string } | null;
  sale_price: string | number;
  cost_price: string | number;
  currency_code: string;
  default_discount_type: "fixed" | "percent";
  default_discount_value: string | number;
  tax_mode: "default" | "custom" | "exempt";
  tax_rate: string | number | null;
  supplier_id: string | null;
  suppliers: { name: string } | null;
  internal_notes: string | null;
  is_active: boolean;
  image_path: string | null;
  quantity: string | number;
  created_at: string;
  updated_at: string;
};

export type ProductSort = "name_asc" | "name_desc" | "price_desc" | "price_asc" | "created_desc";

export type CategoryRow = {
  id: string;
  name: string;
  parent_id: string | null;
  is_active: boolean;
};

const productColumns =
  "id, name_ar, name_en, sku, barcode, description, unit, product_type, category_id, product_categories(name), sale_price, cost_price, currency_code, default_discount_type, default_discount_value, tax_mode, tax_rate, supplier_id, suppliers(name), internal_notes, is_active, image_path, quantity, created_at, updated_at";

export async function getProductList({
  query,
  categoryId,
  productType,
  status,
  sort,
}: {
  query: string;
  categoryId?: string;
  productType?: "product" | "service";
  status: "active" | "archived" | "all";
  sort: ProductSort;
}) {
  const context = await getQuoteWorkspace();
  const order =
    sort === "name_desc"
      ? { column: "name_ar", ascending: false }
      : sort === "price_desc"
        ? { column: "sale_price", ascending: false }
        : sort === "price_asc"
          ? { column: "sale_price", ascending: true }
          : sort === "created_desc"
            ? { column: "created_at", ascending: false }
            : { column: "name_ar", ascending: true };

  let productQuery = context.supabase
    .from("products")
    .select(productColumns)
    .eq("organization_id", context.organizationId)
    .order(order.column, { ascending: order.ascending })
    .limit(1000);

  // نزيل الرموز التي لها معنى في فلاتر PostgREST حتى لا يتغير شكل الاستعلام.
  const safeQuery = query.replace(/[,()%*\\]/g, " ").trim().slice(0, 100);
  if (safeQuery) {
    productQuery = productQuery.or(
      `name_ar.ilike.%${safeQuery}%,sku.ilike.%${safeQuery}%,barcode.ilike.%${safeQuery}%`,
    );
  }
  if (categoryId) productQuery = productQuery.eq("category_id", categoryId);
  if (productType) productQuery = productQuery.eq("product_type", productType);
  if (status === "active") productQuery = productQuery.eq("is_active", true);
  if (status === "archived") productQuery = productQuery.eq("is_active", false);

  const [productResult, categoryResult, supplierResult, settingsResult] = await Promise.all([
    productQuery,
    context.supabase
      .from("product_categories")
      .select("id, name, parent_id, is_active")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(500),
    context.supabase
      .from("suppliers")
      .select("id, name")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(1000),
    context.supabase
      .from("quote_settings")
      .select("default_tax_rate, currency_code")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
  ]);

  const results = [productResult, categoryResult, supplierResult, settingsResult];
  if (results.some((result) => result.error && isQuotesSchemaMissing(result.error))) {
    return {
      ...context,
      schemaMissing: true as const,
      products: [] as ProductRow[],
      imageUrls: {} as Record<string, string>,
      categories: [] as CategoryRow[],
      suppliers: [] as { id: string; name: string }[],
      settings: { default_tax_rate: null, currency_code: "SAR" },
    };
  }
  for (const [label, result] of [
    ["المنتجات", productResult],
    ["التصنيفات", categoryResult],
    ["الموردين", supplierResult],
    ["إعدادات الضريبة", settingsResult],
  ] as const) {
    if (result.error) throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
  }

  const products = (productResult.data ?? []) as unknown as ProductRow[];
  return {
    ...context,
    schemaMissing: false as const,
    products,
    imageUrls: await signedImageUrls(context.supabase, products.map((product) => product.image_path)),
    categories: (categoryResult.data ?? []) as CategoryRow[],
    suppliers: supplierResult.data ?? [],
    settings: settingsResult.data ?? { default_tax_rate: null, currency_code: "SAR" },
  };
}

export async function getProductDetails(productId: string) {
  const context = await getQuoteWorkspace();
  const { data: product, error } = await context.supabase
    .from("products")
    .select(productColumns)
    .eq("id", productId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) {
    return { ...emptyProductDetails(context), schemaMissing: true as const };
  }
  if (error) throw new Error(`تعذر تحميل المنتج: ${error.message}`);
  if (!product) return { ...emptyProductDetails(context), schemaMissing: false as const };

  const [quoteUsage, salesLines, settingsResult] = await Promise.all([
    context.supabase
      .from("quote_items")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId)
      .eq("organization_id", context.organizationId),
    context.supabase
      .from("sales_invoice_items")
      .select("quantity, unit_price, total_amount, created_at")
      .eq("product_id", productId)
      .eq("organization_id", context.organizationId)
      .order("created_at", { ascending: false })
      .limit(1000),
    context.supabase
      .from("quote_settings")
      .select("default_tax_rate, currency_code")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
  ]);

  for (const [label, result] of [
    ["عروض الأسعار", quoteUsage],
    ["فواتير المبيعات", salesLines],
    ["إعدادات الضريبة", settingsResult],
  ] as const) {
    if (result.error && !isQuotesSchemaMissing(result.error)) {
      throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
    }
  }

  const sales = salesLines.data ?? [];
  const soldQuantity = sales.reduce((sum, line) => sum + Number(line.quantity), 0);
  const soldValue = sales.reduce((sum, line) => sum + Number(line.total_amount), 0);

  return {
    ...context,
    schemaMissing: false as const,
    product: product as unknown as ProductRow,
    imageUrl: await signedImageUrl(context.supabase, (product as unknown as ProductRow).image_path),
    defaultTaxRate: settingsResult.data?.default_tax_rate ?? null,
    analytics: {
      quoteUsageCount: quoteUsage.count ?? 0,
      soldQuantity,
      soldValue,
      lastSalePrice: sales[0]?.unit_price ?? null,
      // فواتير المشتريات لا تربط البنود بالمنتجات بعد، لذلك لا تُحسب هنا.
      purchasesAvailable: false,
    },
  };
}

export async function getProductFormContext() {
  const context = await getQuoteWorkspace();
  const [categoryResult, supplierResult, settingsResult] = await Promise.all([
    context.supabase
      .from("product_categories")
      .select("id, name, parent_id, is_active")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(500),
    context.supabase
      .from("suppliers")
      .select("id, name")
      .eq("organization_id", context.organizationId)
      .order("name")
      .limit(1000),
    context.supabase
      .from("quote_settings")
      .select("default_tax_rate, currency_code")
      .eq("organization_id", context.organizationId)
      .maybeSingle(),
  ]);
  const results = [categoryResult, supplierResult, settingsResult];
  if (results.some((result) => result.error && isQuotesSchemaMissing(result.error))) {
    return { ...context, schemaMissing: true as const, categories: [] as CategoryRow[], suppliers: [] as { id: string; name: string }[], defaultTaxRate: null, currencyCode: "SAR" };
  }
  for (const [label, result] of [
    ["التصنيفات", categoryResult],
    ["الموردين", supplierResult],
    ["إعدادات الضريبة", settingsResult],
  ] as const) {
    if (result.error) throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
  }
  return {
    ...context,
    schemaMissing: false as const,
    categories: (categoryResult.data ?? []) as CategoryRow[],
    suppliers: supplierResult.data ?? [],
    defaultTaxRate: settingsResult.data?.default_tax_rate ?? null,
    currencyCode: settingsResult.data?.currency_code ?? "SAR",
  };
}

type WorkspaceSupabase = Awaited<ReturnType<typeof getQuoteWorkspace>>["supabase"];

// رابط موقّت يصلح لساعة واحدة؛ لا يُحفظ في قاعدة البيانات.
export async function signedImageUrl(supabase: WorkspaceSupabase, path: string | null) {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(productImageBucket(path))
    .createSignedUrl(path, 3600);
  return error ? null : data.signedUrl;
}

// روابط موقّتة لصور قائمة المنتجات بطلب واحد؛ المفتاح هو مسار الصورة.
export async function signedImageUrls(supabase: WorkspaceSupabase, paths: (string | null)[]) {
  const unique = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (!unique.length) return {} as Record<string, string>;
  const urls: Record<string, string> = {};
  for (const bucket of ["product-images", "quote-item-images"] as const) {
    const bucketPaths = unique.filter((path) => productImageBucket(path) === bucket);
    if (!bucketPaths.length) continue;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(bucketPaths, 3600);
    if (error || !data) continue;
    for (const item of data) {
      if (item.path && item.signedUrl && !item.error) urls[item.path] = item.signedUrl;
    }
  }
  return urls;
}

function emptyProductDetails<T extends object>(context: T) {
  return {
    ...context,
    imageUrl: null as string | null,
    product: null as ProductRow | null,
    defaultTaxRate: null as string | number | null,
    analytics: {
      quoteUsageCount: 0,
      soldQuantity: 0,
      soldValue: 0,
      lastSalePrice: null as string | number | null,
      purchasesAvailable: false,
    },
  };
}
