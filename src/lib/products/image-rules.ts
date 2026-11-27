// قواعد صور المنتجات: الأنواع المسموحة، والحجم الأقصى، وشكل مسار التخزين.
// المسار يبدأ بمعرف الشركة كما تتحقق منه سياسات التخزين في قاعدة البيانات.

export const PRODUCT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

const extensionByType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function productImageBucket(path: string): "product-images" | "quote-item-images" {
  return path.split("/")[1] === "items" ? "quote-item-images" : "product-images";
}

export function validateProductImage(file: { type: string; size: number }) {
  if (!extensionByType[file.type]) {
    return "نوع الصورة غير مدعوم. استخدم JPG أو PNG أو WebP.";
  }
  if (file.size <= 0) return "الملف فارغ.";
  if (file.size > PRODUCT_IMAGE_MAX_BYTES) return "حجم الصورة يتجاوز 2 ميغابايت.";
  return null;
}

export function productImagePath(organizationId: string, productId: string, contentType: string, now = Date.now()) {
  const extension = extensionByType[contentType];
  if (!extension) throw new Error("نوع صورة غير مدعوم.");
  if (!uuidPattern.test(organizationId) || !uuidPattern.test(productId)) {
    throw new Error("معرف الشركة أو المنتج غير صالح.");
  }
  return `${organizationId}/${productId}/${now}.${extension}`;
}
