// اختبار دورة دعوة الموظفين والصلاحيات على Supabase المحلي فقط.
// يرفض العمل إلا إذا كان العنوان 127.0.0.1 أو localhost، ولا يلمس مشروع الإنتاج أبدًا.
// التشغيل: npm run test:local-db  (يتطلب تشغيل `supabase start` وتمرير المفاتيح المحلية).

import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const PROTECTED_PROJECT_REF = "dqlkeufsqijwfnulfstq";
const BASE = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.LOCAL_ANON_KEY;
const SERVICE = process.env.LOCAL_SERVICE_ROLE_KEY;
const DB_CONTAINER = process.env.LOCAL_DB_CONTAINER ?? "supabase_db_arqo-v-local";
const RUN_ID = randomBytes(4).toString("hex");

const url = new URL(BASE);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || BASE.includes(PROTECTED_PROJECT_REF)) {
  throw new Error(`Refusing to run: ${BASE} is not a local Supabase URL.`);
}
if (!ANON || !SERVICE) {
  throw new Error("Set LOCAL_ANON_KEY and LOCAL_SERVICE_ROLE_KEY (from `supabase status -o env`).");
}

const hash = (token) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

function sql(query) {
  return execFileSync(
    "docker",
    ["exec", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-tAc", query],
    { encoding: "utf8" },
  ).trim();
}

async function http(method, path, { token, body, prefer, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token ?? ANON}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };

async function createConfirmedUser(label) {
  const email = `${label}.${RUN_ID}@example.test`;
  const password = `Test-${RUN_ID}-${label}-pass!`;
  const res = await fetch(`${BASE}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const user = await res.json();
  assert.ok(user.id, `create user ${label}: ${JSON.stringify(user)}`);
  const login = await http("POST", "/auth/v1/token?grant_type=password", {
    body: { email, password },
  });
  assert.equal(login.status, 200, `sign in ${label}`);
  return { label, id: user.id, email, token: login.json.access_token };
}

// يستدعي دالة RPC بصفة المستخدم، فتعمل صلاحيات قاعدة البيانات كما في التطبيق.
const rpc = (name, token, args) => http("POST", `/rest/v1/rpc/${name}`, { token, body: args });

function expectError(result, code) {
  assert.ok(result.status >= 400, `expected failure (${code}) but got ${result.status}: ${JSON.stringify(result.json)}`);
  const text = JSON.stringify(result.json);
  assert.ok(text.includes(code), `expected error code ${code} in ${text}`);
}

const state = {};

before(async () => {
  state.owner = await createConfirmedUser("owner");
  state.outsider = await createConfirmedUser("outsider");
  // المسار نفسه الذي يستخدمه التطبيق (createOrganization في src/app/actions.ts).
  const org = await rpc("create_organization_profile", state.owner.token, {
    organization_slug: `test-co-${RUN_ID}`,
    company_data: { name: `Test Co ${RUN_ID}` },
  });
  assert.equal(org.status, 200, `create org: ${JSON.stringify(org.json)}`);
  state.orgId = org.json;
  const outsiderOrg = await rpc("create_organization_profile", state.outsider.token, {
    organization_slug: `other-co-${RUN_ID}`,
    company_data: { name: `Other Co ${RUN_ID}` },
  });
  state.otherOrgId = outsiderOrg.json;
});

after(() => {
  // بيانات الاختبار معزولة بمعرّف التشغيل؛ تُحذف يدويًا عند الحاجة من قاعدة المحلية فقط.
});

async function invite(actor, { email, template, permissions = [], name = "Test Employee" }) {
  const token = newToken();
  const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const res = await rpc("create_organization_invitation", actor.token, {
    target_organization_id: state.orgId,
    invitee_email: email,
    invitee_full_name: name,
    invitee_job_title: "Tester",
    invitee_template: template,
    invitee_permissions: permissions,
    invitation_token_hash: hash(token),
    invitation_expires_at: expires,
  });
  return { res, token };
}

function accept(user, token) {
  return rpc("accept_organization_invitation", user.token, { invitation_token_hash: hash(token) });
}

function membershipOf(userId) {
  return sql(
    `select organization_id || '|' || role || '|' || status from public.org_memberships where user_id = '${userId}'`,
  );
}

test("owner is recorded as the owner of the new company", () => {
  assert.equal(membershipOf(state.owner.id), `${state.orgId}|owner|active`);
});

test("invitation link is copyable: token is URL-safe and the hash is stored, not the token", async () => {
  const email = `invitee-link.${RUN_ID}@example.test`;
  const { res, token } = await invite(state.owner, { email, template: "member" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  const stored = sql(`select token_hash from public.organization_invitations where email = '${email}'`);
  assert.equal(stored, hash(token));
  assert.notEqual(stored, token);
});

test("invited member accepts the link and joins the right company with the right role", async () => {
  const member = await createConfirmedUser("member");
  const { res, token } = await invite(state.owner, {
    email: member.email,
    template: "member",
    permissions: ["products.view"],
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const accepted = await accept(member, token);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal(membershipOf(member.id), `${state.orgId}|member|active`);
  state.member = member;
});

test("an existing member cannot be invited again (P0006, no account enumeration)", async () => {
  const { res } = await invite(state.owner, { email: state.member.email, template: "member" });
  expectError(res, "P0006");
});

test("a link that was already used cannot be accepted a second time", async () => {
  const user = await createConfirmedUser("reuse");
  const { res, token } = await invite(state.owner, { email: user.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal((await accept(user, token)).status, 200);
  expectError(await accept(user, token), "P0002");
});

test("link for another email cannot be accepted by a different account", async () => {
  const intended = await createConfirmedUser("intended");
  const stranger = await createConfirmedUser("stranger");
  const { res, token } = await invite(state.owner, { email: intended.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  expectError(await accept(stranger, token), "42501");
});

test("cancelled invitation cannot be accepted", async () => {
  const user = await createConfirmedUser("cancelled");
  const { res, token } = await invite(state.owner, { email: user.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const invitationId = sql(
    `select id from public.organization_invitations where email = '${user.email}' and status = 'pending'`,
  );
  const cancel = await rpc("cancel_organization_invitation", state.owner.token, {
    target_organization_id: state.orgId,
    target_invitation_id: invitationId,
  });
  assert.ok(cancel.status < 300, JSON.stringify(cancel.json));
  expectError(await accept(user, token), "P0002");
});

test("expired invitation cannot be accepted", async () => {
  const user = await createConfirmedUser("expired");
  const { res, token } = await invite(state.owner, { email: user.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  sql(
    `update public.organization_invitations set expires_at = now() - interval '1 minute' where email = '${user.email}'`,
  );
  expectError(await accept(user, token), "P0002");
});

test("a second pending invitation for the same email is refused", async () => {
  const user = await createConfirmedUser("dup");
  const first = await invite(state.owner, { email: user.email, template: "viewer" });
  assert.equal(first.res.status, 200);
  const second = await invite(state.owner, { email: user.email, template: "viewer" });
  expectError(second.res, "P0005");
});

test("admin role is reserved for the owner: an admin cannot invite an admin", async () => {
  const admin = await createConfirmedUser("adminA");
  const { res, token } = await invite(state.owner, { email: admin.email, template: "admin" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal((await accept(admin, token)).status, 200);
  state.admin = admin;

  const target = await createConfirmedUser("adminTarget");
  const attempt = await invite(state.admin, { email: target.email, template: "admin" });
  expectError(attempt.res, "42501");
});

test("admin cannot grant team.manage to anyone (reserved for the owner)", async () => {
  const target = await createConfirmedUser("grantTarget");
  const attempt = await invite(state.admin, {
    email: target.email,
    template: "member",
    permissions: ["team.manage"],
  });
  expectError(attempt.res, "42501");
});

test("member cannot send invitations", async () => {
  const target = await createConfirmedUser("memberInvite");
  const attempt = await invite(state.member, { email: target.email, template: "viewer" });
  expectError(attempt.res, "42501");
});

test("member cannot change access of the owner", async () => {
  const res = await rpc("update_organization_member_access", state.member.token, {
    target_organization_id: state.orgId,
    target_user_id: state.owner.id,
    new_permissions: [],
    new_job_title: "hacked",
  });
  assert.ok(res.status >= 400, JSON.stringify(res.json));
  assert.equal(membershipOf(state.owner.id), `${state.orgId}|owner|active`);
});

test("viewer can read products but cannot write them (RLS)", async () => {
  const viewer = await createConfirmedUser("viewer");
  const { res, token } = await invite(state.owner, { email: viewer.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal((await accept(viewer, token)).status, 200);

  const before = sql(`select count(*) from public.products where organization_id = '${state.orgId}'`);
  const write = await http("POST", "/rest/v1/products", {
    token: viewer.token,
    prefer: "return=representation",
    body: { organization_id: state.orgId, name_ar: `viewer-${RUN_ID}`, sale_price: 1, currency_code: "SAR" },
  });
  const after = sql(`select count(*) from public.products where organization_id = '${state.orgId}'`);
  assert.ok(write.status >= 400 || write.json?.length === 0, `viewer write must be denied: ${write.status}`);
  assert.equal(after, before, "viewer must not change product count");
  state.viewer = viewer;
});

test("member without products.edit cannot write products directly (RLS)", async () => {
  const before = sql(`select count(*) from public.products where organization_id = '${state.orgId}'`);
  const write = await http("POST", "/rest/v1/products", {
    token: state.member.token,
    prefer: "return=representation",
    body: { organization_id: state.orgId, name_ar: `member-${RUN_ID}`, sale_price: 1, currency_code: "SAR" },
  });
  const after = sql(`select count(*) from public.products where organization_id = '${state.orgId}'`);
  assert.ok(write.status >= 400 || write.json?.length === 0, `member write must be denied: ${write.status}`);
  assert.equal(after, before);
});

test("organization members are not writable directly by any user (team tables)", async () => {
  const res = await http("POST", "/rest/v1/org_memberships", {
    token: state.member.token,
    prefer: "return=representation",
    body: { organization_id: state.orgId, user_id: state.member.id, role: "owner", status: "active" },
  });
  assert.ok(res.status >= 400 || res.json?.length === 0, JSON.stringify(res));
  assert.equal(membershipOf(state.member.id), `${state.orgId}|member|active`);
});

test("another company's owner cannot see or cancel this company's invitations", async () => {
  const target = await createConfirmedUser("crossorg");
  const { res, token } = await invite(state.owner, { email: target.email, template: "viewer" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const invitationId = sql(
    `select id from public.organization_invitations where email = '${target.email}' and status = 'pending'`,
  );

  const visible = await http(
    "GET",
    `/rest/v1/organization_invitations?select=id&organization_id=eq.${state.orgId}`,
    { token: state.outsider.token },
  );
  assert.equal(Array.isArray(visible.json) ? visible.json.length : 0, 0, "outsider sees invitations of another company");

  const cancel = await rpc("cancel_organization_invitation", state.outsider.token, {
    target_organization_id: state.otherOrgId,
    target_invitation_id: invitationId,
  });
  expectError(cancel, "P0002");

  // دعوة شركتنا لا تُقبل ممن يملك حسابًا في شركة أخرى إلا بالبريد المدعو نفسه.
  expectError(await accept(state.outsider, token), "42501");
});

test("outsider from another company cannot read the employees of this company", async () => {
  const res = await http("GET", `/rest/v1/org_memberships?select=user_id&organization_id=eq.${state.orgId}`, {
    token: state.outsider.token,
  });
  assert.equal(Array.isArray(res.json) ? res.json.length : 0, 0);
});
