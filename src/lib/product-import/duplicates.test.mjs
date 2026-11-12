import assert from "node:assert/strict";
import test from "node:test";
import { findExistingMatch, internalDuplicateReasons } from "./duplicates.ts";

const products = [
  { id: "p1", sku: "WM-200", barcode: "6221000111", name_ar: "ماوس لاسلكي", name_en: "Wireless Mouse" },
  { id: "p2", sku: "KB-9", barcode: null, name_ar: "لوحة مفاتيح", name_en: null },
];

test("a product with the same barcode is matched first", () => {
  const match = findExistingMatch({ sku: "OTHER", model: null, barcode: "6221000111", name_ar: "x", name_en: null }, products);
  assert.deepEqual(match, { product_id: "p1", reason: "الباركود مطابق لمنتج موجود" });
});

test("SKU and model are compared ignoring case, spaces and punctuation", () => {
  assert.equal(findExistingMatch({ sku: " kb 9 ", model: null, barcode: null, name_ar: null, name_en: null }, products)?.product_id, "p2");
  assert.equal(findExistingMatch({ sku: null, model: "wm200", barcode: null, name_ar: null, name_en: null }, products)?.product_id, "p1");
});

test("the same name is matched after Arabic normalization, with a visible reason", () => {
  const match = findExistingMatch({ sku: null, model: null, barcode: null, name_ar: "لوحَة مفاتيح", name_en: null }, products);
  assert.equal(match?.product_id, "p2");
  assert.equal(match?.reason, "الاسم مطابق لمنتج موجود بعد التطبيع");
});

test("an unrelated product is not matched, so nothing is linked by guesswork", () => {
  assert.equal(findExistingMatch({ sku: "NEW-1", model: null, barcode: null, name_ar: "طابعة", name_en: "Printer" }, products), null);
});

test("duplicates inside one file are flagged on the later item, and the first one is kept", () => {
  const items = [
    { sku: "A-1", model: null, barcode: null, name_ar: "مفك", name_en: null },
    { sku: "a1", model: null, barcode: null, name_ar: "مفك صغير", name_en: null },
    { sku: "B-2", model: null, barcode: null, name_ar: "مفك", name_en: null },
    { sku: "C-3", model: null, barcode: null, name_ar: "مثقب", name_en: null },
  ];
  const reasons = internalDuplicateReasons(items);
  assert.equal(reasons.get(0), undefined);
  assert.equal(reasons.get(1), "مكرر داخل الملف (البند 1)");
  assert.equal(reasons.get(2), "مكرر داخل الملف (البند 1)");
  assert.equal(reasons.get(3), undefined);
});
