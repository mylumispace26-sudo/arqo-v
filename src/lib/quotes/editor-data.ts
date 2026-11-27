import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { productImageBucket } from "@/lib/products/image-rules";

export async function getQuoteEditorData(quoteId?: string) {
  const context = await getQuoteWorkspace();
  const { supabase, organizationId } = context;
  const [customersResult, productsResult, settingsResult] = await Promise.all([
    supabase
      .from("customers")
      .select("id, name, email, phone, is_active")
      .eq("organization_id", organizationId)
      .order("name")
      .limit(1000),
    supabase
      .from("products")
      .select(
        "id, sku, barcode, name_ar, name_en, description, unit, sale_price, tax_rate, is_active, image_path",
      )
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name_ar")
      .limit(1000),
    supabase
      .from("quote_settings")
      .select(
        "number_prefix, next_number, number_padding, currency_code, default_tax_rate, default_terms, company_email, company_phone, company_address, logo_url, brand_color, show_sku, show_discount, show_tax, footer",
      )
      .eq("organization_id", organizationId)
      .maybeSingle(),
  ]);
  const results = [customersResult, productsResult, settingsResult];
  if (
    results.some(
      (result) => result.error && isQuotesSchemaMissing(result.error),
    )
  ) {
    return { ...context, schemaMissing: true as const };
  }
  for (const result of results) {
    if (result.error) {
      throw new Error(
        `تعذر تحميل بيانات محرر عروض الأسعار: ${result.error.message}`,
      );
    }
  }

  const settings = settingsResult.data ?? {
    number_prefix: "QT",
    next_number: 1,
    number_padding: 5,
    currency_code: "SAR",
    default_tax_rate: null,
    default_terms: "",
    company_email: null,
    company_phone: null,
    company_address: null,
    logo_url: null,
    brand_color: "#157565",
    show_sku: true,
    show_discount: true,
    show_tax: true,
    footer: null,
  };
  const productRows = productsResult.data ?? [];
  const productImagePaths = [
    ...new Set(
      productRows
        .map((product) => product.image_path)
        .filter((path): path is string => Boolean(path)),
    ),
  ];
  const productImageUrls = new Map<string, string>();
  if (productImagePaths.length) {
    for (const bucket of ["product-images", "quote-item-images"] as const) {
      const bucketPaths = productImagePaths.filter((path) => productImageBucket(path) === bucket);
      if (!bucketPaths.length) continue;
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrls(bucketPaths, 3600);
      if (error) {
        throw new Error(`تعذر تحميل صور المنتجات لمحرر العروض: ${error.message}`);
      }
      for (const image of data ?? []) {
        if (image.path && image.signedUrl) {
          productImageUrls.set(image.path, image.signedUrl);
        }
      }
    }
  }
  let quote = null;
  let items: Array<{
    id: string;
    product_id: string | null;
    name_snapshot: string;
    description_snapshot: string | null;
    unit_snapshot: string;
    quantity: string | number;
    unit_price: string | number;
    discount_type: string;
    discount_value: string | number;
    tax_rate: string | number;
    image_path: string | null;
    image_url: string | null;
  }> = [];

  if (quoteId) {
    const { data, error } = await supabase
      .from("quotes")
      .select(
        "id, quote_number, status, issue_date, expiry_date, delivery_days, document_language, customer_id, customer_snapshot, company_snapshot, title, notes, terms, currency_code",
      )
      .eq("id", quoteId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(`تعذر تحميل عرض السعر: ${error.message}`);
    quote = data;
    if (quote) {
      const { data: itemData, error: itemError } = await supabase
        .from("quote_items")
        .select(
          "id, product_id, name_snapshot, description_snapshot, unit_snapshot, quantity, unit_price, discount_type, discount_value, tax_rate, image_path",
        )
        .eq("quote_id", quoteId)
        .eq("organization_id", organizationId)
        .order("position", { ascending: true });
      if (itemError) {
        throw new Error(`تعذر تحميل بنود العرض: ${itemError.message}`);
      }
      const itemImagePaths = [
        ...new Set(
          (itemData ?? [])
            .map((item) => item.image_path)
            .filter((path): path is string => Boolean(path)),
        ),
      ];
      const itemImageUrls = new Map<string, string>();
      if (itemImagePaths.length) {
        const { data: signedImages, error: signedImagesError } =
          await supabase.storage
            .from("quote-item-images")
            .createSignedUrls(itemImagePaths, 3600);
        if (signedImagesError) {
          throw new Error(
            `تعذر تحميل صور بنود العرض: ${signedImagesError.message}`,
          );
        }
        for (const image of signedImages ?? []) {
          if (image.path && image.signedUrl) {
            itemImageUrls.set(image.path, image.signedUrl);
          }
        }
      }
      items = (itemData ?? []).map((item) => ({
        ...item,
        image_url: item.image_path
          ? itemImageUrls.get(item.image_path) ?? null
          : null,
      }));
    }
  }

  return {
    ...context,
    schemaMissing: false as const,
    customers: (customersResult.data ?? []).filter(
      (customer) => customer.is_active || customer.id === quote?.customer_id,
    ),
    products: productRows.map(({ image_path, ...product }) => ({
      ...product,
      image_url: image_path ? productImageUrls.get(image_path) ?? null : null,
    })),
    settings,
    quote,
    items,
  };
}
