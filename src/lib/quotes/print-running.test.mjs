import assert from "node:assert/strict";
import test from "node:test";
import { cssString, quotePrintRunningCss } from "./print-running.ts";

test("escapes values so company data cannot close the style tag or inject rules", () => {
  const value = 'شركة "أ" </style><script>x</script> \\ & \n';
  const css = cssString(value);
  assert.ok(!css.includes("</"), "no raw closing tag");
  assert.ok(!css.includes("<"), "no raw angle bracket");
  assert.ok(!css.includes("&"), "no raw ampersand");
  assert.ok(css.startsWith('"') && css.endsWith('"'));
  assert.ok(css.includes("شركة"));
});

test("builds Arabic running header and footer for quote pages", () => {
  const css = quotePrintRunningCss({
    english: false,
    quoteNumber: "QT-1",
    companyName: "شركة اختبار",
    phone: "0500000000",
    address: "الرياض",
  });
  assert.match(css, /@page quote-document/);
  assert.match(css, /@top-right \{ content: "شركة اختبار"/);
  assert.match(css, /@top-left \{ content: "عرض سعر رقم QT-1"/);
  assert.match(css, /counter\(page\) " من " counter\(pages\)/);
  assert.match(css, /هاتف: 0500000000 \| الرياض/);
});

test("uses English labels for English quotes and collapses whitespace", () => {
  const css = quotePrintRunningCss({
    english: true,
    quoteNumber: "QT-2",
    companyName: "  Acme \n Co  ",
    phone: null,
    address: "",
  });
  assert.match(css, /@top-right \{ content: "Acme Co"/);
  assert.match(css, /counter\(page\) " of " counter\(pages\)/);
  assert.match(css, /@bottom-right \{ content: ""/);
});
