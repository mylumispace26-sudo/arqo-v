// استيراد المنتجات من ملف JSON الناتج عن قراءة متجر مدماك فيجن (منصة سلة).
// الملف يحتوي على الاسم والسعر ورابط الصورة فقط. لا يُستورد أي شيء آخر من المتجر.

export type StoreProduct = {
  id: string;
  name: string;
  price: number;
  image: string | null;
  // true للمنتجات التي سعرها بدون ضريبة القيمة المضافة (تُحفظ بضريبة 0).
  taxExempt?: boolean;
};

export type StoreImportParse = {
  products: StoreProduct[];
  issues: string[];
};

const allowedImageHosts = ["cdn.salla.sa", "cdn.files.salla.network", "cdn.salla.network"];

export function isAllowedStoreImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && allowedImageHosts.includes(url.hostname);
  } catch {
    return false;
  }
}

export function parseStoreProductFile(text: string): StoreImportParse {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { products: [], issues: ["الملف ليس JSON صالحًا."] };
  }

  const list = Array.isArray((data as { products?: unknown })?.products)
    ? ((data as { products: unknown[] }).products)
    : [];
  if (!list.length) return { products: [], issues: ["لم نجد منتجات في الملف."] };

  const products: StoreProduct[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();

  list.forEach((raw, index) => {
    const row = raw as Record<string, unknown>;
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    const price = typeof row?.price === "number" ? row.price : Number(row?.price);
    const id = String(row?.id ?? "");
    const image = typeof row?.image === "string" && row.image ? row.image : null;
    const taxExempt = row?.tax_exempt === true;

    if (name.length < 2 || name.length > 180) {
      issues.push(`الصف ${index + 1}: اسم المنتج غير صالح.`);
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      issues.push(`${name}: السعر غير صالح.`);
      return;
    }
    if (id && seen.has(id)) return;
    if (id) seen.add(id);
    products.push({
      id,
      name,
      price,
      image: image && isAllowedStoreImageUrl(image) ? image : null,
      ...(taxExempt ? { taxExempt } : {}),
    });
  });

  return { products, issues };
}
