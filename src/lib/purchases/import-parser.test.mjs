import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv } from "../sales/import-parser.ts";
import { amountText, dateText, parsePurchaseInvoiceRows } from "./import-parser.ts";

const header =
  "Invoice ID,Invoice Number,Supplier Name,Issue Date,Due Date,Currency,Grand Total,Paid Amount,Item,Quantity,Unit Price,Tax Rate";

test("groups item rows under one purchase invoice and keeps the source id", () => {
  const rows = parseCsv(
    [
      header,
      "d-9,PINV-9,مورد الخليج,31/10/2026,30/11/2026,SAR,\"١٬١٥٠\",٥٠٠,ورق طباعة,10,100,15",
      "d-9,PINV-9,مورد الخليج,31/10/2026,30/11/2026,SAR,\"١٬١٥٠\",٥٠٠,حبر,2,450,15",
    ].join("\n"),
  );
  const result = parsePurchaseInvoiceRows(rows);

  assert.deepEqual(result.issues, []);
  assert.equal(result.invoices.length, 1);
  const [invoice] = result.invoices;
  assert.equal(invoice.source_invoice_id, "d-9");
  assert.equal(invoice.issue_date, "2026-10-31");
  assert.equal(invoice.due_date, "2026-11-30");
  assert.equal(invoice.source_grand_total, "1150");
  assert.equal(invoice.source_paid_total, "500");
  assert.equal(invoice.items.length, 2);
  assert.equal(invoice.items[0].name, "ورق طباعة");
  assert.equal(invoice.items[1].unit_price, "450");
});

test("reports a missing required column instead of guessing", () => {
  const rows = parseCsv("Invoice ID,Invoice Number\nd-1,PINV-1");
  const result = parsePurchaseInvoiceRows(rows);

  assert.deepEqual(result.invoices, []);
  assert.equal(result.issues[0].row, 1);
  assert.match(result.issues[0].message, /اسم المورد/);
});

test("rejects an invoice with an invalid date and keeps valid ones", () => {
  const rows = parseCsv(
    [
      header,
      "d-1,PINV-1,مورد A,2026-02-31,,SAR,100,0,بند,1,100,0",
      "d-2,PINV-2,مورد A,2026-02-01,,SAR,100,0,بند,1,100,0",
    ].join("\n"),
  );
  const result = parsePurchaseInvoiceRows(rows);

  assert.equal(result.invoices.length, 1);
  assert.equal(result.invoices[0].source_invoice_id, "d-2");
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].row, 2);
});

test("normalises Arabic-Indic amounts and rejects non-numeric ones", () => {
  assert.equal(amountText("١٬٢٣٤٫٥٠"), "1234.50");
  assert.equal(amountText("1,000"), "1000");
  assert.equal(amountText("-5"), "");
  assert.equal(amountText("abc"), "");
});

test("accepts ISO and day-first dates and rejects impossible dates", () => {
  assert.equal(dateText("2026-10-31"), "2026-10-31");
  assert.equal(dateText("05/11/2026"), "2026-11-05");
  assert.equal(dateText("31/02/2026"), "");
});
