// اختبارات ساكنة لملفات migration الصلاحيات. لا تنفّذ SQL؛ تتحقق من أن النص يطابق قواعد التصميم.
// التنفيذ الفعلي على قاعدة بيانات تجريبية لا يزال مطلوبًا (انظر التقرير).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { permissionCatalog, templatePermissions } from "./permissions.ts";

const teamMigration = readFileSync(
  new URL("../../../supabase/migrations/202611050002_team_access.sql", import.meta.url),
  "utf8",
);
const enforcementMigration = readFileSync(
  new URL("../../../supabase/migrations/202611050003_permission_enforcement.sql", import.meta.url),
  "utf8",
);
const both = `${teamMigration}\n${enforcementMigration}`;

test("enforcement migration no longer checks role labels", () => {
  assert.doesNotMatch(enforcementMigration, /actor_role/);
  assert.doesNotMatch(enforcementMigration, /membership\.role in/);
  assert.doesNotMatch(enforcementMigration, /role in \('owner'/);
});

test("legacy helpers are removed after their last use", () => {
  assert.match(enforcementMigration, /drop function if exists public\.has_org_permission\(uuid, text\)/);
  assert.match(enforcementMigration, /drop function if exists public\.expense_actor_role\(uuid\)/);
  assert.doesNotMatch(enforcementMigration.replace(/drop function if exists public\.has_org_permission\(uuid, text\);/, ""), /has_org_permission\(/);
  assert.doesNotMatch(enforcementMigration.replace(/drop function if exists public\.expense_actor_role\(uuid\);/, ""), /expense_actor_role\(/);
});

test("broad manage_operations and manage_company checks are gone from policies", () => {
  assert.doesNotMatch(enforcementMigration, /manage_operations'\)/);
  assert.doesNotMatch(enforcementMigration, /manage_company'\)/);
});

test("every permission key used in the migrations exists in the catalog", () => {
  const used = new Set([...both.matchAll(/'((?:quotes|sales|purchases|products|customers|suppliers|expenses|documents|reports|assistant|company|team)\.[a-z]+)'/g)].map((m) => m[1]));
  assert.ok(used.size > 0);
  for (const key of used) {
    assert.ok(permissionCatalog.includes(key), `unknown permission in migration: ${key}`);
  }
});

test("import functions require the module create permission", () => {
  assert.match(enforcementMigration, /has_permission\(target_organization_id, 'sales\.create'\)/);
  assert.match(enforcementMigration, /has_permission\(target_organization_id, 'purchases\.create'\)/);
});

test("accountant template cannot create sales or purchase invoices", () => {
  const keys = templatePermissions("accountant");
  assert.ok(!keys.includes("sales.create"));
  assert.ok(!keys.includes("purchases.create"));
});

test("only the owner can grant or remove team.manage", () => {
  assert.match(teamMigration, /actor_role <> 'owner'\s+and 'team\.manage' = any \(coalesce\(invitee_permissions/);
  assert.match(teamMigration, /actor_role <> 'owner'\s+and \('team\.manage' = any \(normalized_permissions\)\)/);
});

test("invitation errors do not reveal account state", () => {
  assert.match(teamMigration, /errcode = 'P0006'/);
  assert.doesNotMatch(teamMigration, /errcode = 'P0004'/);
  assert.doesNotMatch(teamMigration, /Account belongs to another company/);
});

test("expired pending invitations are marked before the duplicate check", () => {
  const expire = teamMigration.indexOf("set status = 'expired'");
  const duplicate = teamMigration.indexOf("raise exception 'Pending invitation exists'");
  assert.ok(expire > 0 && duplicate > expire);
});

test("audit writes go through the security definer function, not a table policy", () => {
  assert.doesNotMatch(teamMigration, /create policy "Members can record their own audit events"/);
  assert.match(teamMigration, /create or replace function public\.record_audit_event\(/);
});

test("the sender must still hold the invitation permissions when it is accepted", () => {
  assert.match(teamMigration, /Invitation sender no longer holds these permissions' using errcode = 'P0007'/);
});

test("disabled and removed memberships are never accepted as active", () => {
  assert.match(enforcementMigration, /membership\.status <> 'removed'/);
  assert.match(teamMigration, /existing_membership\.status <> 'removed'/);
});

test("definer read helpers check their module view permission, not just membership", () => {
  const coverage = readFileSync(
    new URL("../../../supabase/migrations/202611050004_permission_coverage.sql", import.meta.url),
    "utf8",
  );
  assert.match(coverage, /has_permission\(target_organization_id, 'sales\.view'\)/);
  assert.match(coverage, /has_permission\(target_organization_id, 'customers\.view'\)/);
  assert.doesNotMatch(coverage, /is_org_member\(target_organization_id\)/);
});

test("the team tables are not writable directly by authenticated users", () => {
  assert.match(teamMigration, /revoke insert, update, delete, truncate on public\.organization_invitations from authenticated/);
});
