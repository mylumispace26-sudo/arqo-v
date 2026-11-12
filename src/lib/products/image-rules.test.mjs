import assert from "node:assert/strict";
import test from "node:test";
import { productImagePath, validateProductImage } from "./image-rules.ts";

test("accepts JPG, PNG, and WebP up to 2 MB", () => {
  assert.equal(validateProductImage({ type: "image/jpeg", size: 1000 }), null);
  assert.equal(validateProductImage({ type: "image/png", size: 2 * 1024 * 1024 }), null);
  assert.equal(validateProductImage({ type: "image/webp", size: 500 }), null);
});

test("rejects other types, empty files, and oversize files", () => {
  assert.match(validateProductImage({ type: "image/gif", size: 100 }), /نوع الصورة/);
  assert.match(validateProductImage({ type: "image/png", size: 0 }), /فارغ/);
  assert.match(validateProductImage({ type: "image/png", size: 2 * 1024 * 1024 + 1 }), /2 ميغابايت/);
});

test("builds storage paths that start with the organization id", () => {
  const org = "11111111-2222-4333-8444-555555555555";
  const product = "66666666-7777-4888-8999-aaaaaaaaaaaa";
  assert.equal(productImagePath(org, product, "image/png", 123), `${org}/${product}/123.png`);
});

test("refuses malformed ids so a path cannot escape the organization folder", () => {
  assert.throws(() => productImagePath("../x", "66666666-7777-4888-8999-aaaaaaaaaaaa", "image/png"));
});
