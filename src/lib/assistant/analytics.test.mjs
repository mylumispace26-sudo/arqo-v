import test from "node:test";
import assert from "node:assert/strict";
import { answerAssistantQuestion } from "./analytics.ts";

const data = {
  quotes: [
    { id: "q1", quote_number: "QT-1", status: "sent", issue_date: "2026-11-01", expiry_date: "2026-11-20", customer_id: "c1", customer_snapshot: { name: "شركة ألف" }, currency_code: "SAR", grand_total: "120.00" },
    { id: "q2", quote_number: "QT-2", status: "accepted", issue_date: "2026-10-10", expiry_date: null, customer_id: "c1", customer_snapshot: { name: "شركة ألف" }, currency_code: "SAR", grand_total: "80.00" },
  ],
  sales: [
    { id: "s1", invoice_number: "INV-1", issue_date: "2026-11-02", due_date: null, currency_code: "SAR", customer_id: "c1", customer_snapshot: { name: "شركة ألف" }, source_grand_total: "90.00", source_paid_total: "30.00", outstanding_total: "60.00", derived_status: "partially_paid" },
  ],
  purchases: [],
  products: [{ id: "p1", name_ar: "كرسي", name_en: "Chair", sku: "CH-1", sale_price: "25.00", currency_code: "SAR", is_active: true }],
  customers: [{ id: "c1", name: "شركة ألف", is_active: true }],
  quoteLines: [],
  salesLines: [],
  purchaseLines: [],
  unavailableSections: [],
  truncatedSections: [],
  defaultCurrency: "SAR",
};

test("answers Arabic quote questions from the requested period with sources", () => {
  const answer = answerAssistantQuestion("كم عرض سعر هذا الشهر؟", data, new Date("2026-11-02T12:00:00Z"));
  assert.match(answer.content, /1/);
  assert.match(answer.content, /120/);
  assert.equal(answer.sources[0].href, "/quotes/q1");
});

test("answers customer questions by combining saved quotes and imported invoices", () => {
  const answer = answerAssistantQuestion("ملخص شركة ألف", data);
  assert.match(answer.content, /2 عرض سعر، 1 فاتورة/);
  assert.ok(answer.sources.some((source) => source.href === "/sales/s1"));
});

test("answers English product questions without fabricated records", () => {
  const answer = answerAssistantQuestion("What is the price of Chair?", data);
  assert.match(answer.content, /25/);
  assert.equal(answer.sources[0].href, "/products/p1");
});

test("keeps English date ranges in English", () => {
  const answer = answerAssistantQuestion(
    "How many sales invoices this month?",
    data,
    new Date("2026-11-02T12:00:00Z"),
  );
  assert.match(answer.content, /this month/);
  assert.doesNotMatch(answer.content, /هذا الشهر/);
});

test("does not sum invoice amounts across different currencies", () => {
  const mixed = {
    ...data,
    sales: [
      ...data.sales,
      { ...data.sales[0], id: "s2", invoice_number: "INV-2", currency_code: "USD", source_grand_total: "20.00", outstanding_total: "10.00" },
    ],
  };
  const answer = answerAssistantQuestion("كم إجمالي المبيعات؟", mixed);
  assert.match(answer.content, /ر\.س/);
  assert.match(answer.content, /US\$/);
});

test("does not report zero invoices when the sales archive is unavailable", () => {
  const answer = answerAssistantQuestion("كم إجمالي المبيعات؟", {
    ...data,
    unavailableSections: ["sales"],
  });
  assert.match(answer.content, /مصدرها غير متاح/);
  assert.doesNotMatch(answer.content, /عدد فواتير المبيعات.*: 0/);
});

test("reports product usage as unavailable when document lines are missing", () => {
  const answer = answerAssistantQuestion("ما المنتجات الأكثر ظهورًا في المستندات؟", {
    ...data,
    unavailableSections: ["product_lines"],
  });
  assert.match(answer.content, /بنود المستندات/);
  assert.doesNotMatch(answer.content, /ظهورًا.*كرسي/);
});
