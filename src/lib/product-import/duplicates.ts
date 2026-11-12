// اكتشاف التكرار: مع منتجات الشركة الموجودة، ومع بنود الملف نفسه.
// الاكتشاف يقترح فقط، ولا يقرر. القرار النهائي للمستخدم، ولا تُكتب بيانات منتج موجود.
import { normalizeCodeKey, normalizeForMatch } from "./normalize.ts";

export type ExistingProduct = {
  id: string;
  sku: string | null;
  barcode: string | null;
  name_ar: string;
  name_en: string | null;
};

export type DuplicateCandidate = {
  sku: string | null;
  model: string | null;
  barcode: string | null;
  name_ar: string | null;
  name_en: string | null;
};

export type ExistingMatch = { product_id: string; reason: string };

// أقوى مطابقة أولًا: الباركود، ثم الرمز، ثم الاسم العربي المطابق بعد التطبيع.
export function findExistingMatch(item: DuplicateCandidate, products: ExistingProduct[]): ExistingMatch | null {
  const barcode = normalizeCodeKey(item.barcode);
  const codes = [normalizeCodeKey(item.sku), normalizeCodeKey(item.model)].filter((code) => code.length > 0);
  const name = normalizeForMatch(item.name_ar ?? item.name_en);

  for (const product of products) {
    if (barcode && normalizeCodeKey(product.barcode) === barcode) {
      return { product_id: product.id, reason: "الباركود مطابق لمنتج موجود" };
    }
  }
  for (const product of products) {
    const productCode = normalizeCodeKey(product.sku);
    if (productCode && codes.includes(productCode)) {
      return { product_id: product.id, reason: "الرمز مطابق لمنتج موجود" };
    }
  }
  if (name) {
    for (const product of products) {
      if (normalizeForMatch(product.name_ar) === name || (product.name_en && normalizeForMatch(product.name_en) === name)) {
        return { product_id: product.id, reason: "الاسم مطابق لمنتج موجود بعد التطبيع" };
      }
    }
  }
  return null;
}

// التكرار داخل الملف: البند الثاني وما بعده بنفس الرمز أو الباركود أو الاسم يُعلَّم، ولا يُحذف.
export function internalDuplicateReasons<T extends DuplicateCandidate>(items: T[]): Map<number, string> {
  const reasons = new Map<number, string>();
  const seenCodes = new Map<string, number>();
  const seenNames = new Map<string, number>();
  items.forEach((item, index) => {
    const keys = [normalizeCodeKey(item.sku), normalizeCodeKey(item.model), normalizeCodeKey(item.barcode)].filter(Boolean);
    const earlier = keys.map((key) => seenCodes.get(key)).find((value) => value !== undefined);
    const name = normalizeForMatch(item.name_ar ?? item.name_en);
    const earlierName = name ? seenNames.get(name) : undefined;
    const duplicateOf = earlier ?? earlierName;
    if (duplicateOf !== undefined) {
      reasons.set(index, `مكرر داخل الملف (البند ${duplicateOf + 1})`);
    }
    keys.forEach((key) => {
      if (!seenCodes.has(key)) seenCodes.set(key, index);
    });
    if (name && !seenNames.has(name)) seenNames.set(name, index);
  });
  return reasons;
}
