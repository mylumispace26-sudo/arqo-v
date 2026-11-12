import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientAuditActions } from "./events.ts";

const hardening = readFileSync(
  new URL("../../../supabase/migrations/202611050005_security_hardening.sql", import.meta.url),
  "utf8",
);

function sqlAllowedActions() {
  const block = hardening.match(/allowed_actions constant text\[\] := array\[([\s\S]*?)\];/);
  assert.ok(block, "allowed_actions list not found in migration");
  return [...block[1].matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);
}

test("client audit list matches the SQL whitelist exactly", () => {
  assert.deepEqual([...clientAuditActions].sort(), sqlAllowedActions().sort());
});

test("client audit list contains no administrative events", () => {
  for (const action of clientAuditActions) {
    assert.ok(action.startsWith("expense."), `unexpected client action: ${action}`);
    assert.doesNotMatch(action, /team|company|member|invitation|role|permission/);
  }
});

test("the SQL function rejects non-listed actions and foreign entities", () => {
  assert.match(hardening, /Audit action not allowed/);
  assert.match(hardening, /event_entity_type is distinct from 'expense'/);
  assert.match(hardening, /expense\.organization_id = target_organization_id/);
});
