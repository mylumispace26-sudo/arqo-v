import assert from "node:assert/strict";
import test from "node:test";
import { duplicateKey, isPdfUpload, validateInvoiceReview } from "./rules.ts";

const pdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const blank = {
  kind: "sales",
  invoice_number: "",
  issue_date: "",
  due_date: "",
  counterparty_name: "",
  counterparty_tax_number: "",
  counterparty_commercial_registration: "",
  currency_code: "SAR",
  subtotal: "",
  tax_total: "",
  grand_total: "",
  paid_total: "",
  payment_status: "",
  notes: "",
};

test("accepts only real PDF files up to 10 MB", () => {
  assert.equal(isPdfUpload({ name: "a.pdf", type: "application/pdf", size: 100 }, pdfHeader), true);
  assert.equal(isPdfUpload({ name: "a.pdf", type: "application/pdf", size: 100 }, new Uint8Array([1, 2, 3, 4])), false);
  assert.equal(isPdfUpload({ name: "a.png", type: "image/png", size: 100 }, pdfHeader), false);
  assert.equal(isPdfUpload({ name: "a.pdf", type: "application/pdf", size: 11 * 1024 * 1024 }, pdfHeader), false);
});

test("a draft review can be saved with missing fields, approval cannot", () => {
  assert.equal(validateInvoiceReview(blank, { approve: false }).ok, true);
  const approve = validateInvoiceReview(blank, { approve: true });
  assert.equal(approve.ok, false);
  assert.ok(approve.errors.invoice_number);
  assert.ok(approve.errors.grand_total);
});

test("normalises Arabic-Indic amounts and rejects due dates before issue", () => {
  const ok = validateInvoiceReview(
    { ...blank, invoice_number: "INV-1", issue_date: "2026-11-01", counterparty_name: "عميل", grand_total: "١٬١٥٠٫٥" },
    { approve: true },
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.value.grand_total, "1150.50");
  assert.equal(ok.value.paid_total, "0.00");
  const bad = validateInvoiceReview({ ...blank, issue_date: "2026-11-05", due_date: "2026-11-01" }, { approve: false });
  assert.ok(bad.errors.due_date);
});

test("duplicate key matches same kind, number, counterparty and total", () => {
  const a = duplicateKey({ kind: "sales", invoice_number: "INV-1", counterparty_name: "Acme", grand_total: "100" });
  const b = duplicateKey({ kind: "sales", invoice_number: "inv-1", counterparty_name: "acme", grand_total: 100 });
  assert.equal(a, b);
  assert.notEqual(a, duplicateKey({ kind: "purchase", invoice_number: "INV-1", counterparty_name: "Acme", grand_total: "100" }));
  assert.equal(duplicateKey({ kind: "sales", invoice_number: null, counterparty_name: "Acme", grand_total: "100" }), null);
});
