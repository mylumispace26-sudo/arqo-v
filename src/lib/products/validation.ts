export type ProductFormInput = {
  name_ar: string;
  sku: string;
  barcode: string;
  description: string;
  unit: string;
  category_id: string;
  product_type: string;
  sale_price: string;
  cost_price: string;
  currency_code: string;
  default_discount_type: string;
  default_discount_value: string;
  tax_mode: string;
  tax_rate: string;
  supplier_id: string;
  internal_notes: string;
  is_active: boolean;
  quantity?: string;
};

export type ProductRecord = {
  name_ar: string;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  unit: string;
  category_id: string | null;
  product_type: "product" | "service";
  sale_price: string;
  cost_price: string;
  currency_code: string;
  default_discount_type: "fixed" | "percent";
  default_discount_value: string;
  tax_mode: "default" | "custom" | "exempt";
  tax_rate: string | null;
  supplier_id: string | null;
  internal_notes: string | null;
  is_active: boolean;
  quantity?: string;
};

export type ProductValidation =
  | { ok: true; value: ProductRecord; errors: Record<string, never> }
  | { ok: false; errors: Partial<Record<keyof ProductFormInput, string>> };

// يحوّل الأرقام الهندية وفواصل الآلاف إلى صيغة رقمية، ويعيد نصًا فارغًا لأي قيمة غير صالحة.
function amountText(value: string) {
  const normalized = value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٬|,|\s/g, "")
    .replace(/٫/g, ".");
  return /^\d+(\.\d+)?$/.test(normalized) ? normalized : "";
}

const uuidPattern =/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// SKU يُحفظ بحروف كبيرة بعد إزالة المسافات الزائدة؛ الاختلاف في حالة الأحرف لا يصنع SKU جديدًا.
export function normalizeSku(value: string) {
  const sku = value.trim().replace(/\s+/g, " ").toUpperCase();
  if (!sku) return { value: null, valid: true };
  return { value: sku, valid: sku.length <= 80 && /^[A-Z0-9][A-Z0-9._\-/ ]*$/.test(sku) };
}

export function normalizeBarcode(value: string) {
  const barcode = value.trim();
  if (!barcode) return { value: null, valid: true };
  return { value: barcode, valid: /^[0-9A-Za-z\-]{4,64}$/.test(barcode) };
}

export function validateProductInput(input: ProductFormInput): ProductValidation {
  const errors: Partial<Record<keyof ProductFormInput, string>> = {};

  const name = input.name_ar.trim();
  if (name.length < 2 || name.length > 180) errors.name_ar = "اسم المنتج يجب أن يكون بين حرفين و180 حرفًا.";

  const sku = normalizeSku(input.sku);
  if (!sku.valid) errors.sku = "رمز SKU يجب أن يحتوي على أحرف وأرقام وشرطات فقط، ولا يتجاوز 80 حرفًا.";

  const barcode = normalizeBarcode(input.barcode);
  if (!barcode.valid) errors.barcode = "الباركود يجب أن يكون من 4 إلى 64 حرفًا أو رقمًا أو شرطة.";

  const unit = input.unit.trim() || "قطعة";
  if (unit.length > 40) errors.unit = "وحدة القياس طويلة جدًا.";

  const description = input.description.trim();
  if (description.length > 2000) errors.description = "الوصف يتجاوز 2000 حرف.";

  const internalNotes = input.internal_notes.trim();
  if (internalNotes.length > 5000) errors.internal_notes = "الملاحظات الداخلية تتجاوز 5000 حرف.";

  const productType = input.product_type === "service" ? "service" : "product";

  const salePrice = amountText(input.sale_price);
  if (!salePrice) errors.sale_price = "سعر البيع غير صالح.";
  const costPrice = input.cost_price.trim() ? amountText(input.cost_price) : "0";
  if (!costPrice) errors.cost_price = "سعر الشراء غير صالح.";

  const currencyCode = (input.currency_code || "SAR").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) errors.currency_code = "رمز العملة يجب أن يكون ثلاثة أحرف.";

  const discountType = input.default_discount_type === "percent" ? "percent" : "fixed";
  const discountValue = input.default_discount_value.trim()
    ? amountText(input.default_discount_value)
    : "0";
  if (!discountValue || (discountType === "percent" && Number(discountValue) > 100)) {
    errors.default_discount_value = "قيمة الخصم الافتراضي غير صالحة.";
  }

  const taxMode = (["default", "custom", "exempt"] as const).includes(
    input.tax_mode as "default" | "custom" | "exempt",
  )
    ? (input.tax_mode as "default" | "custom" | "exempt")
    : "default";
  let taxRate: string | null = null;
  if (taxMode === "custom") {
    taxRate = amountText(input.tax_rate);
    if (!taxRate || Number(taxRate) > 100) errors.tax_rate = "نسبة الضريبة يجب أن تكون بين 0 و100.";
  }

  const categoryId = input.category_id.trim();
  if (categoryId && !uuidPattern.test(categoryId)) errors.category_id = "التصنيف المختار غير صالح.";
  const supplierId = input.supplier_id.trim();
  if (supplierId && !uuidPattern.test(supplierId)) errors.supplier_id = "المورد المختار غير صالح.";

  // الكمية اختيارية في المدخلات: غيابها يعني عدم تغيير الكمية المحفوظة.
  let quantity: string | undefined;
  if (input.quantity !== undefined) {
    quantity = input.quantity.trim() ? amountText(input.quantity) : "0";
    if (!quantity || !/^\d{1,11}(\.\d{1,3})?$/.test(quantity)) {
      errors.quantity = "الكمية يجب أن تكون رقمًا موجبًا بثلاث خانات عشرية كحد أقصى.";
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    errors: {},
    value: {
      name_ar: name,
      sku: sku.value,
      barcode: barcode.value,
      description: description || null,
      unit,
      category_id: categoryId || null,
      product_type: productType,
      sale_price: salePrice,
      cost_price: costPrice,
      currency_code: currencyCode,
      default_discount_type: discountType,
      default_discount_value: discountValue,
      tax_mode: taxMode,
      tax_rate: taxRate,
      supplier_id: supplierId || null,
      internal_notes: internalNotes || null,
      is_active: input.is_active,
      ...(quantity !== undefined ? { quantity } : {}),
    },
  };
}

// يحسب الضريبة من إعدادات النظام عند وضع "افتراضي" ولا يفترض نسبة ثابتة.
export function effectiveTaxRate(product: { tax_mode: string; tax_rate: string | number | null }, defaultTaxRate: string | number | null) {
  if (product.tax_mode === "exempt") return 0;
  if (product.tax_mode === "custom") return Number(product.tax_rate ?? 0);
  return defaultTaxRate === null || defaultTaxRate === undefined ? null : Number(defaultTaxRate);
}
