import assert from "node:assert/strict";
import test from "node:test";
import { validatePdfUpload, sanitizeFileName, MAX_PDF_BYTES } from "./file-rules.ts";

const pdfBytes = new TextEncoder().encode("%PDF-1.7\n%%EOF");

test("a real PDF is accepted", () => {
  assert.equal(validatePdfUpload({ name: "catalog.pdf", size: pdfBytes.length, bytes: pdfBytes }), null);
});

test("wrong extension, empty file, oversize file and fake PDFs are refused in Arabic", () => {
  assert.match(validatePdfUpload({ name: "sheet.xlsx", size: pdfBytes.length, bytes: pdfBytes }), /PDF/);
  assert.match(validatePdfUpload({ name: "a.pdf", size: 0, bytes: new Uint8Array() }), /فارغ/);
  assert.match(validatePdfUpload({ name: "big.pdf", size: MAX_PDF_BYTES + 1, bytes: pdfBytes }), /25 ميغابايت/);
  const fake = new TextEncoder().encode("<html>not a pdf</html>");
  assert.match(validatePdfUpload({ name: "fake.pdf", size: fake.length, bytes: fake }), /توقيع/);
});

test("file names are shown without paths or control characters", () => {
  const windowsPath = "C:\\Users\\x\\catalog\u0007.pdf";
  assert.equal(sanitizeFileName(windowsPath), "catalog.pdf");
  assert.equal(sanitizeFileName("../../etc/price list.pdf"), "price list.pdf");
});
