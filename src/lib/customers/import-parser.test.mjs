import assert from "node:assert/strict";
import test from "node:test";
import { parseCustomerRows } from "./import-parser.ts";

test("parses Arabic customer fields and external source identifiers", () => {
  const [customer] = parseCustomerRows([
    ["اسم العميل", "نوع العميل", "البريد الإلكتروني", "الرقم الضريبي", "معرف عميل دفترة", "الوسوم"],
    ["مؤسسة الندى", "شركة", "INFO@EXAMPLE.COM", "123", "daftra-42", "مهم;جديد"],
  ]);
  assert.equal(customer.customer_type, "business");
  assert.equal(customer.email, "info@example.com");
  assert.equal(customer.source_customer_id, "daftra-42");
  assert.deepEqual(customer.tags, ["مهم", "جديد"]);
});

test("rejects files without customer names and invalid email addresses", () => {
  assert.throws(() => parseCustomerRows([["البريد"], ["a@example.com"]]), /اسم العميل/);
  assert.throws(() => parseCustomerRows([["اسم العميل", "البريد"], ["عميل", "bad"]]), /غير صالح/);
});
