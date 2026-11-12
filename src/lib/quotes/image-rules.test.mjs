import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_QUOTE_ITEM_IMAGE_SIZE,
  quoteItemImageError,
  quoteItemImageExtension,
} from "./image-rules.ts";

test("allows supported quote item image types up to 5 MB", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    assert.equal(
      quoteItemImageError({ type, size: MAX_QUOTE_ITEM_IMAGE_SIZE }),
      null,
    );
  }
});

test("rejects unsupported, empty, and oversized quote item images", () => {
  assert.match(
    quoteItemImageError({ type: "image/gif", size: 12 }) ?? "",
    /JPG أو PNG أو WebP/,
  );
  assert.match(
    quoteItemImageError({ type: "image/png", size: 0 }) ?? "",
    /5 ميجابايت/,
  );
  assert.match(
    quoteItemImageError({
      type: "image/png",
      size: MAX_QUOTE_ITEM_IMAGE_SIZE + 1,
    }) ?? "",
    /5 ميجابايت/,
  );
});

test("returns only canonical extensions for allowed image MIME types", () => {
  assert.equal(quoteItemImageExtension("image/jpeg"), "jpg");
  assert.equal(quoteItemImageExtension("image/png"), "png");
  assert.equal(quoteItemImageExtension("image/webp"), "webp");
  assert.equal(quoteItemImageExtension("image/svg+xml"), null);
});
