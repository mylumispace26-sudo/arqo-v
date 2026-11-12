// اختبارات ساكنة لتقوية الامتيازات (202611050005). لا تنفّذ SQL؛ تتحقق من ترتيب الفحوص وقائمة الامتيازات.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hardening = readFileSync(
  new URL("../../../supabase/migrations/202611050005_security_hardening.sql", import.meta.url),
  "utf8",
);

test("the privilege reset runs after every function definition in the migration", () => {
  const reset = hardening.indexOf("revoke all on all functions in schema public from public, anon, authenticated;");
  const lastDefinition = hardening.lastIndexOf("create or replace function");
  assert.ok(reset > 0, "missing global revoke");
  assert.ok(reset > lastDefinition, "a definition appears after the privilege reset");
});

test("no grant in the migration goes to PUBLIC or anon", () => {
  assert.doesNotMatch(hardening, /grant execute on function[^;]*to (public|anon)\b/);
});

test("trigger and internal helpers are not granted to authenticated", () => {
  const granted = [...hardening.matchAll(/grant execute on function public\.([a-z_0-9]+)\(/g)].map((m) => m[1]);
  for (const internal of [
    "handle_new_user", "assign_expense_number", "ensure_quote_settings", "link_imported_sales_invoice_customer",
    "snapshot_quote_company_details", "snapshot_quote_customer_details", "snapshot_quote_item_image",
    "seed_expense_categories", "seed_expense_categories_for_new_company", "create_organization",
  ]) {
    assert.ok(!granted.includes(internal), `${internal} must not be callable by authenticated`);
  }
});

test("the image save checks the caller's permission before any image lookup", () => {
  const start = hardening.indexOf("create or replace function public.save_quote_draft_with_images(");
  const body = hardening.slice(start);
  const permission = body.indexOf("has_permission(target_organization_id, case when target_quote_id is null");
  const imageLookup = body.indexOf("quote_item_image_organization_id(image_path_value)");
  assert.ok(permission > 0 && imageLookup > permission, "permission must be checked before image lookup");
});

test("the image save still verifies that every image belongs to the target company", () => {
  assert.match(hardening, /quote_item_image_organization_id\(image_path_value\) is distinct from target_organization_id/);
});

test("audit function only accepts whitelisted expense actions and expense entities of the same company", () => {
  assert.match(hardening, /Audit action not allowed/);
  assert.match(hardening, /event_entity_type is distinct from 'expense'/);
  assert.match(hardening, /expense\.organization_id = target_organization_id/);
  assert.match(hardening, /insert into public\.audit_logs \(organization_id, actor_user_id, action, entity_type, entity_id, details\)\s+values \(target_organization_id, current_user_id, btrim\(event_action\), 'expense'/);
});
