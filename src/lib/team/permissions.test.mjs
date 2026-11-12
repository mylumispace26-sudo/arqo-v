import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  permissionCatalog,
  isPermissionKey,
  isTeamTemplate,
  templatePermissions,
  roleForTemplate,
  hasTeamPermission,
  missingTeamPermissions,
  permissionGroups,
} from "./permissions.ts";
import { createInvitationToken, hashInvitationToken, isWellFormedInvitationToken } from "./token.ts";

const migration = readFileSync(
  new URL("../../../supabase/migrations/202611050002_team_access.sql", import.meta.url),
  "utf8",
);

test("catalog keys are unique and all appear in the migration", () => {
  assert.equal(new Set(permissionCatalog).size, permissionCatalog.length);
  for (const key of permissionCatalog) {
    assert.ok(migration.includes(`'${key}'`), `missing in migration: ${key}`);
  }
});

test("every template only grants catalog keys", () => {
  for (const template of ["admin", "manager", "sales", "purchases", "accountant", "viewer", "member"]) {
    for (const key of templatePermissions(template)) {
      assert.ok(isPermissionKey(key), `${template} grants unknown ${key}`);
    }
  }
});

test("manager cannot manage the team or company profile", () => {
  const keys = templatePermissions("manager");
  assert.ok(!keys.includes("team.manage"));
  assert.ok(!keys.includes("company.manage"));
  assert.ok(keys.includes("sales.delete"));
});

test("member can add and edit but never delete or approve", () => {
  const keys = templatePermissions("member");
  assert.ok(keys.includes("products.create"));
  assert.ok(keys.includes("customers.edit"));
  assert.ok(!keys.some((key) => key.endsWith(".delete")));
  assert.ok(!keys.includes("quotes.approve"));
  assert.ok(!keys.includes("expenses.edit"));
});

test("viewer gets only view permissions and no team access", () => {
  const keys = templatePermissions("viewer");
  assert.ok(keys.every((key) => key.endsWith(".view")));
  assert.ok(!keys.includes("team.view"));
});

test("owner-only admin template is recognised but not offered as a plain template", () => {
  assert.ok(isTeamTemplate("admin"));
  assert.equal(roleForTemplate("admin"), "admin");
  assert.equal(roleForTemplate("sales"), "member");
  assert.equal(roleForTemplate("accountant"), "member");
});

test("unknown template names are rejected, including inherited object keys", () => {
  assert.equal(isTeamTemplate("owner"), false);
  assert.equal(isTeamTemplate("toString"), false);
  assert.equal(isTeamTemplate("__proto__"), false);
});

test("owner has every permission; others only what they hold", () => {
  assert.equal(hasTeamPermission({ role: "owner", permissions: [] }, "team.manage"), true);
  assert.equal(hasTeamPermission({ role: "member", permissions: ["sales.view"] }, "sales.view"), true);
  assert.equal(hasTeamPermission({ role: "member", permissions: ["sales.view"] }, "sales.delete"), false);
});

test("missingTeamPermissions reports what the actor cannot grant", () => {
  const actor = { role: "manager", permissions: ["sales.view", "sales.create"] };
  assert.deepEqual(missingTeamPermissions(["sales.view", "sales.delete"], actor), ["sales.delete"]);
  assert.deepEqual(missingTeamPermissions(["sales.view"], actor), []);
});

test("permission groups cover the whole catalog once", () => {
  const grouped = permissionGroups().flatMap((group) => group.permissions);
  assert.deepEqual(grouped.sort(), [...permissionCatalog].sort());
});

test("invitation tokens are URL-safe, hashed, and unique", () => {
  const first = createInvitationToken();
  const second = createInvitationToken();
  assert.ok(isWellFormedInvitationToken(first.token));
  assert.equal(first.tokenHash, hashInvitationToken(first.token));
  assert.match(first.tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(isWellFormedInvitationToken("short"), false);
});
