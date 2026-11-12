import assert from "node:assert/strict";
import test from "node:test";
import { messageRows } from "./rows.ts";

test("every message row carries sources, so a bulk insert never sends null", () => {
  const rows = messageRows({
    conversationId: "c", organizationId: "o", userId: "u", question: "q",
    answer: { content: "a", sources: [] },
  });
  assert.equal(rows.length, 2);
  for (const row of rows) assert.ok(Array.isArray(row.sources));
  assert.equal(rows[0].role, "user");
  assert.equal(rows[1].role, "assistant");
});
