import { test } from "node:test";
import assert from "node:assert/strict";
import { loadMembership, isMissingColumnError } from "./membership.ts";

// عميل وهمي: يرجع نتيجة مختلفة حسب الأعمدة المطلوبة، كما تفعل PostgREST مع عمود غير موجود.
function fakeClient({ hasNewColumns, row, legacyRow }) {
  return {
    from() {
      const state = { columns: "" };
      const chain = {
        select(columns) { state.columns = columns; return chain; },
        eq() { return chain; },
        async maybeSingle() {
          if (state.columns.includes("status") && !hasNewColumns) {
            return { data: null, error: { code: "42703", message: "column org_memberships.status does not exist" } };
          }
          const data = state.columns.includes("status") ? row : legacyRow;
          return { data: data ?? null, error: null };
        },
      };
      return chain;
    },
  };
}

const legacyPermissions = (role) => (role === "owner" ? ["company.manage", "quotes.create"] : ["sales.view"]);
const org = { name: "شركة" };

test("uses the full row when the new columns exist", async () => {
  const row = { organization_id: "o1", role: "manager", status: "active", permissions: ["quotes.edit"], organizations: org };
  const result = await loadMembership(fakeClient({ hasNewColumns: true, row }), "u1", legacyPermissions);
  assert.equal(result.legacySchema, false);
  assert.deepEqual(result.data.permissions, ["quotes.edit"]);
});

test("falls back to legacy columns and derives permissions from the role", async () => {
  const legacyRow = { organization_id: "o1", role: "owner", organizations: org };
  const result = await loadMembership(fakeClient({ hasNewColumns: false, legacyRow }), "u1", legacyPermissions);
  assert.equal(result.legacySchema, true);
  assert.equal(result.data.status, "active");
  assert.deepEqual(result.data.permissions, ["company.manage", "quotes.create"]);
});

test("returns null when the user has no membership in either schema", async () => {
  const result = await loadMembership(fakeClient({ hasNewColumns: false, legacyRow: null }), "u1", legacyPermissions);
  assert.equal(result.data, null);
});

test("other query errors are returned, not hidden by the fallback", async () => {
  const client = {
    from() {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        async maybeSingle() { return { data: null, error: { code: "42501", message: "permission denied" } }; },
      };
      return chain;
    },
  };
  const result = await loadMembership(client, "u1", legacyPermissions);
  assert.equal(result.error.code, "42501");
});

test("recognises missing-column errors only", () => {
  assert.equal(isMissingColumnError({ code: "42703" }), true);
  assert.equal(isMissingColumnError({ message: "column org_memberships.permissions does not exist" }), true);
  assert.equal(isMissingColumnError({ code: "42501", message: "permission denied" }), false);
});
