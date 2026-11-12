import assert from "node:assert/strict";
import test from "node:test";
import { amountInWords } from "./amount-words.ts";

test("writes Arabic riyal amounts the way quote documents show them", () => {
  assert.equal(amountInWords("11400.00", "ar", "SAR"), "أحد عشر ألف وأربعمائة ريال سعودي فقط لا غير");
  assert.equal(amountInWords("2000.00", "ar", "SAR"), "ألفان ريال سعودي فقط لا غير");
  assert.equal(amountInWords("3000.00", "ar", "SAR"), "ثلاثة آلاف ريال سعودي فقط لا غير");
  assert.equal(amountInWords("0", "ar", "SAR"), "صفر ريال سعودي فقط لا غير");
});

test("adds halalas to the Arabic phrase", () => {
  assert.equal(amountInWords("100.50", "ar", "SAR"), "مائة ريال سعودي وخمسون هللة فقط لا غير");
  assert.equal(amountInWords("100.05", "ar", "SAR"), "مائة ريال سعودي وخمس هللة فقط لا غير");
});

test("writes English amounts with Saudi riyals", () => {
  assert.equal(amountInWords("11400.00", "en", "SAR"), "Eleven thousand four hundred Saudi riyals only");
  assert.equal(amountInWords("21.25", "en", "SAR"), "Twenty-one Saudi riyals and twenty-five halalas only");
});

test("returns null for currencies it cannot word correctly", () => {
  assert.equal(amountInWords("100.00", "ar", "USD"), null);
});
