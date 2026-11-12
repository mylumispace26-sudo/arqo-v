// اختبارات استخراج المنتجات من ملفات PDF حقيقية (عربي وإنجليزي، جداول متعددة الصفحات، صفحات ممسوحة).
import assert from "node:assert/strict";
import test from "node:test";
import { extractPdfPages, countPdfPages } from "./pdf-text.ts";
import { extractItemsFromPages, classifyHeader } from "./table-extract.ts";
import { parseMoney, parseTax, detectCurrency, normalizeForMatch, cleanCode } from "./normalize.ts";
import { buildPdf, productTableItems } from "./pdf-fixtures.mjs";

const HEADERS = ["Item", "Model", "Price", "Qty"];

test("money parsing understands separators and Arabic digits, and refuses what it cannot read", () => {
  assert.equal(parseMoney("1,250.50"), 1250.5);
  assert.equal(parseMoney("1.250,50"), 1250.5);
  assert.equal(parseMoney("1,250"), 1250);
  assert.equal(parseMoney("١٢٠٫٥٠"), 120.5);
  assert.equal(parseMoney("SAR 120"), 120);
  assert.equal(parseMoney("ر.س 85.5"), 85.5);
  assert.equal(parseMoney(""), null);
  assert.equal(parseMoney("غير متوفر"), null);
  assert.equal(parseMoney(null), null);
});

test("currency and tax are read only from the text they appear in", () => {
  assert.equal(detectCurrency("SAR 120"), "SAR");
  assert.equal(detectCurrency("120 ريال سعودي"), "SAR");
  assert.equal(detectCurrency("120"), null, "no currency is invented from a bare number");
  assert.deepEqual(parseTax("15%"), { rate: 15, label: "15%" });
  assert.deepEqual(parseTax("VAT 5 %"), { rate: 5, label: "VAT 5 %" });
  assert.equal(parseTax("معفى").rate, 0);
  assert.equal(parseTax("—").rate, null);
});

test("headers are recognised in Arabic and English, with purchase price kept apart from sale price", () => {
  assert.equal(classifyHeader("سعر الشراء"), "purchase_price");
  assert.equal(classifyHeader("سعر البيع"), "sale_price");
  assert.equal(classifyHeader("Unit Price"), "sale_price");
  assert.equal(classifyHeader("Model No."), "model");
  assert.equal(classifyHeader("الموديل"), "model");
  assert.equal(classifyHeader("الاسم"), "name_ar");
  assert.equal(classifyHeader("Product Name"), "name_en");
  assert.equal(classifyHeader("Notes about shipping"), null);
});

test("normalization for matching ignores diacritics, Arabic letter variants and punctuation", () => {
  assert.equal(normalizeForMatch("أَجْهِزَة   Mouse!"), normalizeForMatch("اجهزه mouse"));
  assert.equal(cleanCode(" WM 200 "), "WM200");
  assert.equal(cleanCode("---"), null);
});

test("a bilingual single-page table yields products with page numbers, sources and confidence", async () => {
  const bytes = await buildPdf([{
    items: productTableItems(
      ["Item", "Model", "Price", "Qty"],
      [
        ["Wireless Mouse", "WM-200", "SAR 85.50", "10"],
        ["منتج تجريبي", "AB-1", "120.00", "3"],
        ["USB Cable 2m", "UC-2", "15", "50"],
      ],
    ),
  }]);
  const pages = await extractPdfPages(bytes);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].isScanned, false);
  const items = extractItemsFromPages(pages);

  assert.equal(items.length, 3);
  assert.equal(items[0].name_en, "Wireless Mouse");
  assert.equal(items[0].model, "WM-200");
  assert.equal(items[0].sale_price, 85.5);
  assert.equal(items[0].currency_code, "SAR");
  assert.equal(items[0].quantity, 10);
  assert.equal(items[0].page_number, 1);
  assert.equal(items[0].field_sources.sale_price.page, 1);
  assert.equal(items[0].field_sources.sale_price.text, "SAR 85.50");

  assert.equal(items[1].name_ar, "منتج تجريبي", "Arabic names are kept as Arabic");
  assert.equal(items[1].sale_price, 120);
  assert.equal(items[1].currency_code, null, "no currency is guessed for a bare price");
  assert.ok(items[1].review_reasons.includes("العملة غير مذكورة في المصدر"));

  // الصف بلا عملة ولا مواصفات يحصل على ثقة أقل من الصف المكتمل.
  assert.ok(items[0].confidence > items[2].confidence || items[2].review_reasons.length > 0);
});

test("a table that continues on a second page keeps its column mapping", async () => {
  const bytes = await buildPdf([
    { items: productTableItems(HEADERS, [["Keyboard", "KB-1", "150", "4"]]) },
    { items: productTableItems(HEADERS, [["Monitor 24", "MN-24", "690", "2"]], { startY: 800 }) },
  ]);
  // الصفحة الثانية تحمل رأسها أيضًا؛ نختبر حالة الصفحة بلا رأس بإزالة الرأس منها.
  const bytesNoHeader = await buildPdf([
    { items: productTableItems(HEADERS, [["Keyboard", "KB-1", "150", "4"]]) },
    { items: productTableItems([], [["Monitor 24", "MN-24", "690", "2"]], { startY: 800 }) },
  ]);
  for (const sample of [bytes, bytesNoHeader]) {
    const items = extractItemsFromPages(await extractPdfPages(sample));
    const second = items.find((item) => item.model === "MN-24");
    assert.ok(second, "the product on page 2 is extracted");
    assert.equal(second.page_number, 2);
    assert.equal(second.sale_price, 690);
    assert.equal(second.name_en, "Monitor 24");
  }
});

test("a missing price stays empty and is listed for review; it is never set to zero", async () => {
  const bytes = await buildPdf([{
    items: productTableItems(HEADERS, [["Cable", "CB-9", "", "5"]]),
  }]);
  const [item] = extractItemsFromPages(await extractPdfPages(bytes));
  assert.equal(item.sale_price, null);
  assert.ok(item.review_reasons.some((reason) => reason.includes("سعر بيع")));
});

test("totals and footer lines are not products", async () => {
  const bytes = await buildPdf([{
    items: [
      ...productTableItems(HEADERS, [["Mouse", "M-1", "50", "1"]]),
      { text: "Total", x: 40, y: 600 },
      { text: "50", x: 300, y: 600 },
    ],
  }]);
  const items = extractItemsFromPages(await extractPdfPages(bytes));
  assert.equal(items.length, 1);
});

test("a scanned page has no text layer and is skipped and flagged, not guessed", async () => {
  const bytes = await buildPdf([
    { items: productTableItems(HEADERS, [["Mouse", "M-1", "50", "1"]]) },
    { scanned: true },
  ]);
  const pages = await extractPdfPages(bytes);
  assert.equal(pages[0].isScanned, false);
  assert.equal(pages[1].isScanned, true);
  const items = extractItemsFromPages(pages);
  assert.equal(items.length, 1, "the scanned page contributes no items");
  assert.equal(items[0].page_number, 1);
});

test("a multi-line description is appended to the product above it, not made into a product", async () => {
  const withDescription = ["Item", "Model", "Price", "Qty", "Description"];
  const bytes = await buildPdf([{
    items: [
      ...productTableItems(withDescription, [["Printer", "PR-5", "900", "1", ""]]),
      // سطر ثانٍ تحت الصف بلا اسم ولا رمز ولا سعر، في عمود الوصف فقط.
      { text: "Laser, duplex, 30 ppm", x: 480, y: 736 },
    ],
  }]);
  const items = extractItemsFromPages(await extractPdfPages(bytes));
  assert.equal(items.length, 1);
  assert.match(items[0].description ?? "", /Laser, duplex, 30 ppm/);
});

test("an unreadable file is rejected with a clear error", async () => {
  await assert.rejects(() => extractPdfPages(new Uint8Array([1, 2, 3, 4])));
});

test("reading a PDF does not detach the caller buffer (the upload path still needs its bytes)", async () => {
  const bytes = await buildPdf([{ items: productTableItems(HEADERS, [["Mouse", "M-1", "50", "1"]]) }]);
  await extractPdfPages(bytes);
  await countPdfPages(bytes);
  assert.ok(bytes.byteLength > 0, "buffer must stay readable");
  assert.equal(bytes[0], 0x25);
});
