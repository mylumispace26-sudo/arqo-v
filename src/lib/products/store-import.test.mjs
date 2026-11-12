import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedStoreImageUrl, parseStoreProductFile } from "./store-import.ts";

test("accepts only HTTPS images from Salla CDN hosts", () => {
  assert.equal(isAllowedStoreImageUrl("https://cdn.salla.sa/nEvboN/a.png"), true);
  assert.equal(isAllowedStoreImageUrl("http://cdn.salla.sa/a.png"), false);
  assert.equal(isAllowedStoreImageUrl("https://evil.example.com/a.png"), false);
  assert.equal(isAllowedStoreImageUrl("not a url"), false);
});

test("parses products, keeps names, prices and safe image links", () => {
  const text = JSON.stringify({
    products: [
      { id: "1", name: "جهاز التحفيز", price: 4600, image: "https://cdn.salla.sa/x.png" },
      { id: "2", name: "كرسي متحرك", price: 0, image: "https://evil.example.com/y.png" },
    ],
  });
  const result = parseStoreProductFile(text);
  assert.deepEqual(result.issues, []);
  assert.equal(result.products.length, 2);
  assert.equal(result.products[0].price, 4600);
  assert.equal(result.products[1].image, null);
});

test("skips duplicate ids and reports invalid rows without stopping", () => {
  const text = JSON.stringify({
    products: [
      { id: "1", name: "منتج أ", price: 10, image: null },
      { id: "1", name: "منتج أ", price: 10, image: null },
      { id: "2", name: "x", price: 10, image: null },
      { id: "3", name: "منتج ب", price: -1, image: null },
    ],
  });
  const result = parseStoreProductFile(text);
  assert.equal(result.products.length, 1);
  assert.equal(result.issues.length, 2);
});

test("rejects files that are not JSON or have no products", () => {
  assert.match(parseStoreProductFile("nope").issues[0], /JSON/);
  assert.match(parseStoreProductFile('{"products":[]}').issues[0], /لم نجد/);
});
