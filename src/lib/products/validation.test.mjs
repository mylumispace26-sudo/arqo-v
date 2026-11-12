import assert from "node:assert/strict";
import test from "node:test";
import {
  effectiveTaxRate,
  normalizeBarcode,
  normalizeSku,
  validateProductInput,
} from "./validation.ts";

const valid = {
  name_ar: "ورق طباعة A4",
  sku: " a4-80 ",
  barcode: "6281000012345",
  description: "",
  unit: "",
  category_id: "",
  product_type: "product",
  sale_price: "١٢٥٫٥٠",
  cost_price: "",
  currency_code: "sar",
  default_discount_type: "fixed",
  default_discount_value: "",
  tax_mode: "default",
  tax_rate: "",
  supplier_id: "",
  internal_notes: "",
  is_active: true,
};

test("normalises SKU to upper case and keeps barcode digits", () => {
  assert.deepEqual(normalizeSku("  a4   80 "), { value: "A4 80", valid: true });
  assert.deepEqual(normalizeSku(""), { value: null, valid: true });
  assert.equal(normalizeSku("bad sku!").valid, false);
  assert.equal(normalizeBarcode("6281000012345").valid, true);
  assert.equal(normalizeBarcode("12").valid, false);
});

test("accepts a valid product and applies defaults", () => {
  const result = validateProductInput(valid);
  assert.equal(result.ok, true);
  assert.equal(result.value.sku, "A4-80");
  assert.equal(result.value.sale_price, "125.50");
  assert.equal(result.value.cost_price, "0");
  assert.equal(result.value.unit, "قطعة");
  assert.equal(result.value.currency_code, "SAR");
  assert.equal(result.value.tax_mode, "default");
  assert.equal(result.value.tax_rate, null);
});

test("requires a sale price and a tax rate when tax mode is custom", () => {
  const missingPrice = validateProductInput({ ...valid, sale_price: "" });
  assert.equal(missingPrice.ok, false);
  assert.ok(missingPrice.errors.sale_price);

  const customWithoutRate = validateProductInput({ ...valid, tax_mode: "custom", tax_rate: "" });
  assert.equal(customWithoutRate.ok, false);
  assert.ok(customWithoutRate.errors.tax_rate);

  const customWithRate = validateProductInput({ ...valid, tax_mode: "custom", tax_rate: "5" });
  assert.equal(customWithRate.ok, true);
  assert.equal(customWithRate.value.tax_rate, "5");
});

test("rejects percent discounts above 100 and malformed ids", () => {
  const discount = validateProductInput({
    ...valid,
    default_discount_type: "percent",
    default_discount_value: "150",
  });
  assert.ok(discount.errors.default_discount_value);

  const category = validateProductInput({ ...valid, category_id: "not-a-uuid" });
  assert.ok(category.errors.category_id);
});

test("uses the system default tax rate unless the product overrides it", () => {
  assert.equal(effectiveTaxRate({ tax_mode: "default", tax_rate: null }, "15"), 15);
  assert.equal(effectiveTaxRate({ tax_mode: "exempt", tax_rate: "15" }, "15"), 0);
  assert.equal(effectiveTaxRate({ tax_mode: "custom", tax_rate: "5" }, "15"), 5);
  assert.equal(effectiveTaxRate({ tax_mode: "default", tax_rate: null }, null), null);
});
