import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv, parseSalesInvoiceRows } from "./import-parser.ts";

test("parses quoted CSV values and Arabic-Indic financial values", () => {
  const rows = parseCsv(
    '\uFEFF"Invoice ID","Invoice Number","Issue Date","Customer Name","Grand Total","Paid Amount","Item","Quantity","Unit Price"\r\n' +
      '"daftra-1","INV,001","31/10/2026","عميل، أول","١٬٢٣٤٫٥٠","٢٠٠","بند, وصف","2","500"',
  );
  assert.equal(rows[1][1], "INV,001");
  assert.equal(rows[1][6], "بند, وصف");
  const [invoice] = parseSalesInvoiceRows(rows, [], []);
  assert.equal(invoice.issue_date, "2026-10-31");
  assert.equal(invoice.source_grand_total, "1234.50");
  assert.equal(invoice.source_paid_total, "200");
  assert.equal(invoice.items[0].quantity, "2");
  assert.equal(invoice.errors.length, 0);
});

test("groups repeated invoice lines and links a customer by its exact source identifier", () => {
  const rows = [
    ["Invoice ID", "Invoice Number", "Issue Date", "Customer", "Customer ID", "Grand Total", "SKU", "Item", "Quantity", "Unit Price"],
    ["id-1", "INV-1", "2026-10-31", "ACME", "cust-1", "30", "A-1", "Widget", "1", "10"],
    ["id-1", "INV-1", "2026-10-31", "ACME", "cust-1", "30", "B-2", "Service", "2", "10"],
  ];
  const [invoice] = parseSalesInvoiceRows(
    rows,
    [{ id: "customer-1", name: "ACME", email: null, source_system: "daftra", source_customer_id: "cust-1" }],
    [{ id: "product-1", sku: "A-1", barcode: null, name_ar: "Widget", unit: "قطعة" }],
  );
  assert.deepEqual(invoice.source_rows, [2, 3]);
  assert.equal(invoice.items.length, 2);
  assert.equal(invoice.items[0].product_id, "product-1");
  assert.equal(invoice.customer_id, "customer-1");
  assert.equal(invoice.source_customer_id, "cust-1");
  assert.equal(invoice.source_raw._source_customer_id, "cust-1");
  assert.equal(invoice.errors.length, 0);
});

test("does not link customers based on similar names or ambiguous identity clues", () => {
  const rows = [
    ["Invoice ID", "Invoice Number", "Issue Date", "Customer", "Grand Total"],
    ["id-2", "INV-2", "2026-10-31", "ACME", "30"],
  ];
  const [unmatched] = parseSalesInvoiceRows(
    rows,
    [{ id: "customer-1", name: "ACME", email: null }],
    [],
  );
  assert.equal(unmatched.customer_id, "");

  const emailRows = [
    ["Invoice ID", "Invoice Number", "Issue Date", "Customer", "Customer Email", "Grand Total"],
    ["id-3", "INV-3", "2026-10-31", "ACME", "same@example.com", "30"],
  ];
  const [ambiguous] = parseSalesInvoiceRows(
    emailRows,
    [
      { id: "customer-1", name: "One", email: "same@example.com" },
      { id: "customer-2", name: "Two", email: "same@example.com" },
    ],
    [],
  );
  assert.equal(ambiguous.customer_id, "");
});

test("requires source identity and reports inconsistent repeated invoice headers", () => {
  const rows = [
    ["Invoice ID", "Invoice Number", "Issue Date", "Customer", "Grand Total"],
    ["", "INV-1", "2026-10-31", "ACME", "30"],
    ["source-2", "INV-2", "2026-10-31", "ACME", "30"],
    ["source-2", "INV-2", "2026-10-31", "ACME", "31"],
  ];
  const invoices = parseSalesInvoiceRows(rows, [], []);
  assert.match(invoices[0].errors.join(" "), /معرف الفاتورة الأصلي/);
  assert.match(invoices[1].header_conflicts.join(" "), /غير متطابق/);
});

test("rejects malformed quoted CSV and files without required columns", () => {
  assert.throws(() => parseCsv('"broken'), /علامة اقتباس/);
  assert.throws(() => parseSalesInvoiceRows([["Invoice Number"]], [], []), /عمود مطلوب/);
});
