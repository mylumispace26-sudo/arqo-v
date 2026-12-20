import assert from "node:assert/strict";
import test from "node:test";
import { keepLastRowWithTotals, pageEnds } from "./print-frame.ts";

test("keeps a short document on one page", () => {
  assert.deepEqual(pageEnds([100, 300, 500], 500, 1000), [500]);
});

test("cuts at the last block boundary that fits, never inside a block", () => {
  // ارتفاع الصفحة 300: أكبر حد داخلها هو 240 (وليس 300 الذي يقطع كتلة)
  assert.deepEqual(pageEnds([120, 240, 400, 520], 520, 300), [240, 520]);
});

test("hard-cuts only when a single block is taller than a page", () => {
  assert.deepEqual(pageEnds([900], 1000, 300), [300, 600, 900, 1000]);
});

test("the last page ends exactly at the content bottom", () => {
  const ends = pageEnds([250, 500, 740, 990], 990, 300);
  assert.equal(ends.at(-1), 990);
  assert.ok(ends.every((end, i) => i === 0 || end > ends[i - 1]));
});

test("moves the last row with the totals when a page would hold only totals", () => {
  // الصفحة الأولى تنتهي عند 600، والصف الأخير عند 560، والإجماليات بعدها عند 700 فقط
  assert.deepEqual(keepLastRowWithTotals([600, 700], [200, 400, 560]), [400, 700]);
});

test("leaves page breaks alone when rows already share the last page with the totals", () => {
  assert.deepEqual(keepLastRowWithTotals([600, 700], [200, 400, 620]), [600, 700]);
});
