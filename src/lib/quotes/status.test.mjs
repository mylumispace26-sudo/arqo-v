import assert from "node:assert/strict";
import test from "node:test";
import {
  canTransitionQuoteStatus,
  isQuoteStatus,
  quoteStatusLabels,
  quoteStatuses,
} from "./status.ts";

test("exposes exactly the three statuses with Arabic labels", () => {
  assert.deepEqual(quoteStatuses, ["draft", "sent", "approved"]);
  assert.equal(quoteStatusLabels.draft, "قيد الإعداد");
  assert.equal(quoteStatusLabels.sent, "تم الإرسال");
  assert.equal(quoteStatusLabels.approved, "تم الاعتماد");
});

test("follows the draft, sent, approved path", () => {
  assert.equal(canTransitionQuoteStatus("draft", "sent"), true);
  assert.equal(canTransitionQuoteStatus("sent", "approved"), true);
  assert.equal(canTransitionQuoteStatus("sent", "draft"), true);
  assert.equal(canTransitionQuoteStatus("draft", "approved"), false);
  assert.equal(canTransitionQuoteStatus("approved", "draft"), false);
});

test("rejects unknown and retired status values", () => {
  assert.equal(isQuoteStatus("accepted"), false);
  assert.equal(isQuoteStatus("pending_approval"), false);
  assert.equal(isQuoteStatus("approved"), true);
});