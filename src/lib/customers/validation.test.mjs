import assert from "node:assert/strict";
import test from "node:test";
import { validateCustomerInput } from "./validation.ts";

const validInput = {
  name: "شركة الاختبار",
  customer_type: "business",
  is_active: true,
  trade_name: "",
  email: "hello@example.com",
  phone: "",
  website: "",
  country: "",
  city: "",
  address: "",
  tax_number: "",
  commercial_registration: "",
  national_address: "",
  notes: "",
  tags: "مهم،عميل",
};

test("validates optional fields and normalizes customer data", () => {
  const result = validateCustomerInput(validInput);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.tags, ["مهم", "عميل"]);
  assert.equal(result.value.email, "hello@example.com");
});

test("rejects invalid email, website, and overlong tags", () => {
  const result = validateCustomerInput({
    ...validInput,
    email: "not-an-email",
    website: "javascript:alert(1)",
    tags: Array.from({ length: 21 }, (_, index) => `tag${index}`).join(","),
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.email);
  assert.ok(result.errors.website);
  assert.ok(result.errors.tags);
});
