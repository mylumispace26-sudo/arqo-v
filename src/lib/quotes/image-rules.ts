export const MAX_QUOTE_ITEM_IMAGE_SIZE = 5 * 1024 * 1024;
export const QUOTE_ITEM_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export function quoteItemImageError(file: { type: string; size: number }) {
  if (!(QUOTE_ITEM_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "اختر صورة بصيغة JPG أو PNG أو WebP.";
  }
  if (file.size < 1 || file.size > MAX_QUOTE_ITEM_IMAGE_SIZE) {
    return "يجب ألا يتجاوز حجم الصورة 5 ميجابايت.";
  }
  return null;
}

export function quoteItemImageExtension(type: string) {
  switch (type) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}
