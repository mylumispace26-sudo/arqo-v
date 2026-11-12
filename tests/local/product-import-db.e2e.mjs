// اختبار طبقة قاعدة البيانات لاستيراد المنتجات من PDF على Supabase المحلي فقط.
// يتحقق من الصلاحيات وعزل الشركات والتكرار وبوابة الاعتماد والاستيراد المستأنف.
// التشغيل: npm run test:local-import-db

import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { test, before } from "node:test";
import assert from "node:assert/strict";

const PROTECTED_PROJECT_REF = "dqlkeufsqijwfnulfstq";
const API = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.LOCAL_ANON_KEY;
const SERVICE = process.env.LOCAL_SERVICE_ROLE_KEY;
const DB_CONTAINER = process.env.LOCAL_DB_CONTAINER ?? "supabase_db_arqo-v-local";
const RUN = randomBytes(4).toString("hex");
const PASSWORD = `Imp-${RUN}-pass-1!`;

if (!["127.0.0.1", "localhost"].includes(new URL(API).hostname) || API.includes(PROTECTED_PROJECT_REF)) {
  throw new Error(`Refusing to run against non-local URL: ${API}`);
}
if (!ANON || !SERVICE) throw new Error("Set LOCAL_ANON_KEY and LOCAL_SERVICE_ROLE_KEY.");

const sql = (query) =>
  execFileSync("docker", ["exec", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-tAc", query], {
    encoding: "utf8",
  }).trim();
const sha = (text) => createHash("sha256").update(text).digest("hex");

async function createUser(label) {
  const email = `imp-${label}.${RUN}@example.test`;
  const res = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  const user = await res.json();
  assert.ok(user.id, `create ${label}`);
  const login = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return { label, id: user.id, email, token: (await login.json()).access_token };
}

async function http(method, path, { token, body, prefer } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token ?? ANON}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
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

const rpc = (name, token, args) => http("POST", `/rest/v1/rpc/${name}`, { token, body: args });

function expectError(result, code) {
  assert.ok(result.status >= 400, `expected ${code} but got ${result.status}: ${JSON.stringify(result.json)}`);
  assert.ok(JSON.stringify(result.json).includes(code), `expected ${code} in ${JSON.stringify(result.json)}`);
}

const S = {};

before(async () => {
  S.owner = await createUser("owner");
  S.viewer = await createUser("viewer");
  S.staff = await createUser("staff");
  S.outsider = await createUser("outsider");
  const org = await rpc("create_organization_profile", S.owner.token, {
    organization_slug: `imp-co-${RUN}`,
    company_data: { name: `Import Co ${RUN}` },
  });
  assert.equal(org.status, 200, JSON.stringify(org.json));
  S.orgId = org.json;
  const other = await rpc("create_organization_profile", S.outsider.token, {
    organization_slug: `imp-other-${RUN}`,
    company_data: { name: `Other ${RUN}` },
  });
  S.otherOrgId = other.json;

  // المشاهد يملك products.view فقط؛ الموظف يملك products.view و products.edit دون products.create.
  const ownerRow = sql(`select id from public.org_memberships where user_id='${S.owner.id}'`);
  assert.ok(ownerRow, "owner membership");
  const addMember = (user, permissions, role) =>
    sql(`insert into public.org_memberships (organization_id, user_id, role, permissions, status, job_title, full_name, created_by)
         values ('${S.orgId}', '${user.id}', '${role}', array[${permissions.map((p) => `'${p}'`).join(",")}]::text[], 'active', 'اختبار', 'اختبار', '${S.owner.id}')
         returning user_id`);
  addMember(S.viewer, ["products.view"], "viewer");
  addMember(S.staff, ["products.view", "products.edit"], "member");

  // منتج موجود بنفس الرمز، لاختبار منع الكتابة فوقه.
  const existing = await http("POST", "/rest/v1/products", {
    token: S.owner.token,
    prefer: "return=representation",
    body: { organization_id: S.orgId, name_ar: "منتج قائم", sku: "EXIST-1", sale_price: 50, currency_code: "SAR" },
  });
  assert.equal(existing.status, 201, JSON.stringify(existing.json));
  S.existingId = existing.json[0].id;
});

test("a viewer cannot create an import job or write anything directly", async () => {
  expectError(await rpc("create_product_import_job", S.viewer.token, { target_organization_id: S.orgId, job_title: "x", default_currency: "SAR" }), "42501");
  const direct = await http("POST", "/rest/v1/product_import_jobs", {
    token: S.owner.token,
    prefer: "return=representation",
    body: { organization_id: S.orgId, created_by: S.owner.id, title: "direct", default_currency_code: "SAR" },
  });
  assert.ok(direct.status >= 400, `direct insert must fail: ${direct.status}`);
});

test("only members with products.view can read import rows; outsiders read nothing", async () => {
  const jobId = (await rpc("create_product_import_job", S.owner.token, { target_organization_id: S.orgId, job_title: "مستورد اختبار", default_currency: "SAR" })).json;
  S.jobId = jobId;
  const viewerRead = await http("GET", `/rest/v1/product_import_jobs?select=id&id=eq.${jobId}`, { token: S.viewer.token });
  assert.equal(viewerRead.json.length, 1);
  const outsiderRead = await http("GET", `/rest/v1/product_import_jobs?select=id&id=eq.${jobId}`, { token: S.outsider.token });
  assert.equal(outsiderRead.json.length, 0);
});

test("a member without products.create cannot register a file or extract items", async () => {
  expectError(await rpc("register_product_import_file", S.staff.token, {
    target_job_id: S.jobId, target_organization_id: S.orgId, file_name: "a.pdf",
    storage_path: `${S.orgId}/${S.jobId}/a.pdf`, size_bytes: 100, sha256: sha("a"), page_count: 1,
  }), "42501");
});

test("a file cannot be registered under another company's path or job", async () => {
  expectError(await rpc("register_product_import_file", S.owner.token, {
    target_job_id: S.jobId, target_organization_id: S.orgId, file_name: "x.pdf",
    storage_path: `${S.otherOrgId}/${S.jobId}/x.pdf`, size_bytes: 100, sha256: sha("x"), page_count: 1,
  }), "22023");
  expectError(await rpc("create_product_import_job", S.outsider.token, { target_organization_id: S.orgId, job_title: "x", default_currency: "SAR" }), "42501");
});

test("registering a file and saving its extraction stores items with page numbers and sources", async () => {
  const fileSha = sha("catalog-1");
  S.fileId = (await rpc("register_product_import_file", S.owner.token, {
    target_job_id: S.jobId, target_organization_id: S.orgId, file_name: "catalog.pdf",
    storage_path: `${S.orgId}/${S.jobId}/catalog.pdf`, size_bytes: 5000, sha256: fileSha, page_count: 2,
  })).json;
  const items = [
    { page_number: 1, row_index: 0, name_ar: "ماوس لاسلكي", name_en: "Wireless Mouse", sku: "WM-200", model: "WM-200",
      sale_price: "120.00", purchase_price: "85.50", currency_code: "SAR", tax_rate: "15", quantity: "10",
      field_sources: { name_ar: { page: 1 }, sale_price: { page: 1 } }, confidence: 0.92, review_reasons: [] },
    { page_number: 1, row_index: 1, name_ar: "منتج قائم", sku: "EXIST-1", sale_price: "60", confidence: 0.8, review_reasons: [] },
    { page_number: 2, row_index: 0, name_ar: "كيبورد", sku: "", sale_price: null, confidence: 0.4, review_reasons: ["السعر غير واضح"] },
  ];
  const saved = await rpc("save_product_import_extraction", S.owner.token, {
    target_file_id: S.fileId, target_organization_id: S.orgId, extracted_items: items,
    extracted_images: [], scanned_page_count: 0, extraction_error: null,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json, 3);
  const stored = sql(`select count(*) from public.product_import_items where file_id='${S.fileId}' and sale_price is null`);
  assert.equal(stored, "1", "missing price stays empty, not guessed");
  const job = sql(`select status from public.product_import_jobs where id='${S.jobId}'`);
  assert.equal(job, "review");
});

test("the same file cannot be added twice to one job; a job in review accepts no new files", async () => {
  const draftJob = (await rpc("create_product_import_job", S.owner.token, { target_organization_id: S.orgId, job_title: "dup in job", default_currency: "SAR" })).json;
  const first = await rpc("register_product_import_file", S.owner.token, {
    target_job_id: draftJob, target_organization_id: S.orgId, file_name: "same.pdf",
    storage_path: `${S.orgId}/${draftJob}/same.pdf`, size_bytes: 5000, sha256: sha("same"), page_count: 1,
  });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  expectError(await rpc("register_product_import_file", S.owner.token, {
    target_job_id: draftJob, target_organization_id: S.orgId, file_name: "copy.pdf",
    storage_path: `${S.orgId}/${draftJob}/copy.pdf`, size_bytes: 5000, sha256: sha("same"), page_count: 1,
  }), "P0009");
  expectError(await rpc("register_product_import_file", S.owner.token, {
    target_job_id: S.jobId, target_organization_id: S.orgId, file_name: "late.pdf",
    storage_path: `${S.orgId}/${S.jobId}/late.pdf`, size_bytes: 5000, sha256: sha("late"), page_count: 1,
  }), "P0010");
});

test("items cannot be approved while any decision is pending", async () => {
  expectError(await rpc("approve_product_import_job", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId }), "P0011");
});

test("editing an item stores the change and the reviewer; a viewer cannot edit", async () => {
  const itemId = sql(`select id from public.product_import_items where file_id='${S.fileId}' and sku='WM-200'`);
  S.mouseId = itemId;
  expectError(await rpc("update_product_import_item", S.viewer.token, { target_item_id: itemId, target_organization_id: S.orgId, patch: { name_ar: "x" } }), "42501");
  const res = await rpc("update_product_import_item", S.staff.token, {
    target_item_id: itemId, target_organization_id: S.orgId, patch: { name_ar: "ماوس لاسلكي معدّل" },
  });
  assert.ok(res.status < 300, JSON.stringify(res.json));
  assert.equal(sql(`select name_ar from public.product_import_items where id='${itemId}'`), "ماوس لاسلكي معدّل");
  assert.equal(sql(`select reviewed_by is not null from public.product_import_items where id='${itemId}'`), "t");
});

test("the item with a duplicate SKU is linked to the existing product, never overwritten", async () => {
  const dupId = sql(`select id from public.product_import_items where file_id='${S.fileId}' and sku='EXIST-1'`);
  S.dupId = dupId;
  const link = await rpc("set_product_import_item_decision", S.owner.token, {
    target_item_id: dupId, target_organization_id: S.orgId, new_decision: "link", target_product_id: S.existingId,
  });
  assert.ok(link.status < 300, JSON.stringify(link.json));
  expectError(await rpc("set_product_import_item_decision", S.owner.token, {
    target_item_id: dupId, target_organization_id: S.orgId, new_decision: "link", target_product_id: sql(`select gen_random_uuid()`),
  }), "P0002");
});

test("set every item to create or skip; the item without a price cannot be created", async () => {
  const mouse = S.mouseId;
  await rpc("set_product_import_item_decision", S.owner.token, { target_item_id: mouse, target_organization_id: S.orgId, new_decision: "create" });
  const noPrice = sql(`select id from public.product_import_items where file_id='${S.fileId}' and sale_price is null`);
  await rpc("set_product_import_item_decision", S.owner.token, { target_item_id: noPrice, target_organization_id: S.orgId, new_decision: "create" });
  expectError(await rpc("approve_product_import_job", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId }), "22023");
  await rpc("set_product_import_item_decision", S.owner.token, { target_item_id: noPrice, target_organization_id: S.orgId, new_decision: "skip" });
});

test("approval is an explicit step; batch import creates products and skips conflicts without overwriting", async () => {
  // قبل الاعتماد: لا منتج جديد.
  const before = sql(`select count(*) from public.products where organization_id='${S.orgId}' and sku='WM-200'`);
  assert.equal(before, "0");
  const approved = await rpc("approve_product_import_job", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const batch = await rpc("import_product_import_batch", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId, batch_size: 50 });
  assert.equal(batch.status, 200, JSON.stringify(batch.json));
  assert.deepEqual(batch.json, { imported: 1, failed: 0, remaining: 0 });
  assert.equal(sql(`select count(*) from public.products where organization_id='${S.orgId}' and sku='WM-200'`), "1");
  assert.equal(sql(`select sale_price::text from public.products where id='${S.existingId}'`), "50.0000", "existing product untouched");
  assert.equal(sql(`select status from public.product_import_jobs where id='${S.jobId}'`), "completed");
});

test("a file from a completed import cannot be imported again into a new job", async () => {
  const newJob = (await rpc("create_product_import_job", S.owner.token, { target_organization_id: S.orgId, job_title: "again", default_currency: "SAR" })).json;
  expectError(await rpc("register_product_import_file", S.owner.token, {
    target_job_id: newJob, target_organization_id: S.orgId, file_name: "catalog-again.pdf",
    storage_path: `${S.orgId}/${newJob}/again.pdf`, size_bytes: 5000, sha256: sha("catalog-1"), page_count: 2,
  }), "P0008");
});

test("a completed job cannot be edited or cancelled", async () => {
  expectError(await rpc("cancel_product_import_job", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId }), "P0010");
  expectError(await rpc("update_product_import_item", S.staff.token, { target_item_id: S.mouseId, target_organization_id: S.orgId, patch: { name_ar: "z" } }), "P0010");
});

test("another company cannot read or approve this job", async () => {
  const read = await http("GET", `/rest/v1/product_import_items?select=id&job_id=eq.${S.jobId}`, { token: S.outsider.token });
  assert.equal(read.json.length, 0);
  expectError(await rpc("approve_product_import_job", S.outsider.token, { target_job_id: S.jobId, target_organization_id: S.orgId }), "42501");
});

test("the audit history records every step and is readable only by members", async () => {
  const actions = sql(`select string_agg(action, ',' order by created_at) from public.product_import_history where job_id='${S.jobId}'`);
  for (const action of ["job_created", "file_added", "file_extracted", "item_edited", "item_decision", "job_approved", "batch_imported"]) {
    assert.ok(actions.includes(action), `missing history action ${action}`);
  }
  const viewerHistory = await http("GET", `/rest/v1/product_import_history?select=action&job_id=eq.${S.jobId}`, { token: S.viewer.token });
  assert.ok(viewerHistory.json.length > 0);
  const outsiderHistory = await http("GET", `/rest/v1/product_import_history?select=action&job_id=eq.${S.jobId}`, { token: S.outsider.token });
  assert.equal(outsiderHistory.json.length, 0);
});

test("the internal history writer cannot be called directly by a user", async () => {
  const res = await rpc("product_import_log", S.owner.token, { target_job_id: S.jobId, target_organization_id: S.orgId, event_action: "forged", event_details: {} });
  expectError(res, "42501");
});

test("a job that is not approved cannot import anything", async () => {
  const jobId = (await rpc("create_product_import_job", S.owner.token, { target_organization_id: S.orgId, job_title: "draft only", default_currency: "SAR" })).json;
  expectError(await rpc("import_product_import_batch", S.owner.token, { target_job_id: jobId, target_organization_id: S.orgId, batch_size: 10 }), "P0010");
});

test("a product image can only be attached to a product of the same company, and never replaces one", async () => {
  const itemId = S.mouseId;
  const productId = sql(`select product_id from public.product_import_items where id='${itemId}'`);
  assert.ok(productId, "imported product exists");
  const path = `${S.orgId}/products/${productId}/image.png`;
  const attach = await rpc("attach_product_import_image", S.owner.token, { target_item_id: itemId, target_organization_id: S.orgId, product_image_path: path });
  assert.ok(attach.status < 300, JSON.stringify(attach.json));
  assert.equal(sql(`select image_path from public.products where id='${productId}'`), path);
  await rpc("attach_product_import_image", S.owner.token, { target_item_id: itemId, target_organization_id: S.orgId, product_image_path: `${S.orgId}/products/${productId}/other.png` });
  assert.equal(sql(`select image_path from public.products where id='${productId}'`), path, "existing image is not replaced");
  expectError(await rpc("attach_product_import_image", S.owner.token, { target_item_id: itemId, target_organization_id: S.orgId, product_image_path: `${S.otherOrgId}/products/x.png` }), "22023");
});
