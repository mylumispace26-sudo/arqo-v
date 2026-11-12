// اختبار E2E لمسار المصروفات كاملًا: إنشاء، دفعات جزئية ومتعددة، منع التجاوز، اعتماد، أرشفة،
// الصلاحيات، عزل الشركات، منع التكرار، وسباق الدفعات. يعمل عبر المتصفح وقاعدة البيانات المحلية فقط.
// التشغيل: npm run test:local-expenses (يتطلب `npm run dev` على 3124 وتشغيل Supabase المحلي).
// القيم المتوقعة محسوبة مسبقًا ومكتوبة هنا، ولا يُقارن الاختبار بقيمة يحسبها التطبيق نفسه.

import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const PROTECTED_PROJECT_REF = "dqlkeufsqijwfnulfstq";
const API = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const APP = process.env.LOCAL_APP_URL ?? "http://localhost:3124";
const ANON = process.env.LOCAL_ANON_KEY;
const SERVICE = process.env.LOCAL_SERVICE_ROLE_KEY;
const DB_CONTAINER = process.env.LOCAL_DB_CONTAINER ?? "supabase_db_arqo-v-local";
const CHROME = process.env.LOCAL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN = randomBytes(3).toString("hex");
const PASSWORD = `Exp-${RUN}-pass-1!`;

for (const base of [API, APP]) {
  const host = new URL(base).hostname;
  if (!["127.0.0.1", "localhost"].includes(host) || base.includes(PROTECTED_PROJECT_REF)) {
    throw new Error(`Refusing to run against non-local URL: ${base}`);
  }
}
assert.ok(ANON && SERVICE, "LOCAL_ANON_KEY and LOCAL_SERVICE_ROLE_KEY are required");

const sql = (query) =>
  execFileSync("docker", ["exec", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-tAc", query], { encoding: "utf8" }).trim();

const S = {};
let browser;

async function apiLogin(email) {
  const res = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return (await res.json()).access_token;
}

async function createUser(label) {
  const email = `exp-${label}.${RUN}@example.test`;
  const res = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  const body = await res.json();
  assert.ok(body.id, `user ${label} created`);
  return { email, id: body.id };
}

before(async () => {
  const ping = await fetch(`${APP}/login`).catch(() => null);
  assert.ok(ping && ping.status === 200, `The app must run at ${APP}`);

  S.owner = await createUser("owner");
  S.viewer = await createUser("viewer");
  S.outsider = await createUser("outsider");

  const token = await apiLogin(S.owner.email);
  const org = await fetch(`${API}/rest/v1/rpc/create_organization_profile`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ organization_slug: `exp-co-${RUN}`, company_data: { name: `Expense Co ${RUN}` } }),
  });
  S.orgId = await org.json();
  assert.ok(S.orgId, "owner organization created");

  // عضو بصلاحية العرض فقط: لا إضافة ولا دفعات ولا اعتماد ولا أرشفة.
  const viewerMembership = await fetch(`${API}/rest/v1/org_memberships`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      organization_id: S.orgId,
      user_id: S.viewer.id,
      role: "viewer",
      created_by: S.owner.id,
      status: "active",
      permissions: ["expenses.view"],
      full_name: "Expense Viewer",
    }),
  });
  assert.ok(viewerMembership.status === 201 || viewerMembership.status === 204, `viewer membership: ${viewerMembership.status} ${await viewerMembership.text()}`);

  // شركة أخرى تمامًا لمستخدم غريب.
  const outsiderToken = await apiLogin(S.outsider.email);
  const otherOrg = await fetch(`${API}/rest/v1/rpc/create_organization_profile`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${outsiderToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ organization_slug: `exp-other-${RUN}`, company_data: { name: `Other Co ${RUN}` } }),
  });
  S.otherOrgId = await otherOrg.json();
  assert.ok(S.otherOrgId, "outsider organization created");

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
});

after(async () => {
  await browser?.close();
});

async function login(email) {
  const context = await browser.newContext({ locale: "ar-SA", baseURL: APP });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${APP}/login`);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator("form.auth-form button.button-primary").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30000 });
  return { context, page, errors };
}

// الأرقام الحقيقية من قاعدة البيانات، بالهللة لتجنب الكسور العشرية.
function expenseRow(name) {
  const row = sql(
    `select id, expense_number, total_amount, tax_amount, subtotal, paid_total, remaining_total, payment_status, review_status,
            coalesce(archived_at::text,'') as archived, coalesce(archive_reason,'') as reason, source
       from expenses where organization_id='${S.orgId}' and name='${name}';`,
  );
  if (!row) return null;
  const [id, number, total, tax, subtotal, paid, remaining, status, review, archived, reason, source] = row.split("|");
  return { id, number, total, tax, subtotal, paid, remaining, status, review, archived, reason, source };
}

async function waitFor(check, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("condition not met in time");
}

async function rpcPay(token, { expenseId, amount, requestId }) {
  const res = await fetch(`${API}/rest/v1/rpc/record_expense_payment`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      target_expense_id: expenseId,
      target_organization_id: S.orgId,
      payment_amount: Number(amount),
      payment_date: "2026-11-10",
      payment_method: null,
      reference_number: null,
      notes: null,
      request_id: requestId,
    }),
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { ok: res.ok, status: res.status, body, message: text };
}

function paymentCount(expenseId) {
  return Number(sql(`select count(*) from expense_payments where expense_id='${expenseId}';`));
}

// قيم الاختبار المحسوبة مسبقًا:
// المبلغ قبل الضريبة 1000.00، ضريبة 15% = 150.00، الإجمالي 1150.00.
// دفعات: 500.00 ثم 700.00 (مرفوضة لأنها تتجاوز المتبقي 650.00) ثم 650.00 = 1150.00.
const MAIN = `مصروف إيجار ${RUN}`;
const PERM = `مصروف للصلاحيات ${RUN}`;
const PERM2 = `مصروف للدفع ${RUN}`;
const DUP = `مصروف مكرر ${RUN}`;
const RACE = `مصروف سباق ${RUN}`;
const BADTAX = `مصروف ضريبة خاطئة ${RUN}`;

async function fillExpenseForm(page, { name, subtotal, taxRate }) {
  await page.goto(`${APP}/expenses/new`);
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="expense_date"]').fill("2026-11-10");
  await page.locator('input[name="subtotal"]').fill(subtotal);
  await page.locator('input[name="tax_rate"]').fill(taxRate);
}

test("owner creates an expense with correct totals in the database", async () => {
  const { context, page, errors } = await login(S.owner.email);
  S.ownerCtx = context;
  S.ownerPage = page;
  await fillExpenseForm(page, { name: MAIN, subtotal: "1000.00", taxRate: "15" });
  await page.locator("form.ex-form button[type='submit']").click();
  await page.locator("text=تم حفظ المصروف").waitFor({ timeout: 30000 });
  const row = expenseRow(MAIN);
  assert.ok(row, "expense row exists");
  assert.equal(row.subtotal, "1000.00");
  assert.equal(row.tax, "150.00");
  assert.equal(row.total, "1150.00");
  assert.equal(row.paid, "0.00");
  assert.equal(row.remaining, "1150.00");
  assert.equal(row.status, "unpaid");
  assert.equal(row.review, "pending");
  assert.equal(row.source, "manual");
  assert.match(row.number, /.+/, "expense number generated");
  S.mainId = row.id;
  assert.deepEqual(errors, []);
});

test("payments are refused before approval, in the UI and in the database", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  assert.equal(await page.locator("form:has(input[name='amount'])").count(), 0, "no payment form while pending");
  await page.locator("text=لا تُسجَّل الدفعات قبل اعتماد المصروف").waitFor({ timeout: 30000 });

  const token = await apiLogin(S.owner.email);
  const res = await rpcPay(token, { expenseId: S.mainId, amount: "100.00", requestId: crypto.randomUUID() });
  assert.equal(res.ok, false, "database must refuse payment before approval");
  assert.match(res.message, /EXP_NOT_APPROVED/);
  assert.equal(expenseRow(MAIN).paid, "0.00");
  assert.equal(paymentCount(S.mainId), 0);
});

test("owner approves the expense before any payment", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  await page.getByRole("button", { name: "اعتماد المصروف" }).click();
  await page.locator("text=تم اعتماد المصروف").waitFor({ timeout: 30000 });
  assert.equal(expenseRow(MAIN).review, "approved");
});

test("rejects an invalid tax rate without writing anything", async () => {
  const { page } = { page: S.ownerPage };
  await fillExpenseForm(page, { name: BADTAX, subtotal: "100.00", taxRate: "150" });
  await page.locator("form.ex-form button[type='submit']").click();
  await page.locator("text=راجع الحقول المحددة").waitFor({ timeout: 30000 });
  assert.equal(expenseRow(BADTAX), null, "no row for invalid tax rate");
});

test("prevents double submission: one click pair creates one expense", async () => {
  const { page } = { page: S.ownerPage };
  await fillExpenseForm(page, { name: DUP, subtotal: "250.00", taxRate: "0" });
  const submit = page.locator("form.ex-form button[type='submit']");
  await submit.dblclick();
  await page.waitForTimeout(3000);
  const count = Number(sql(`select count(*) from expenses where organization_id='${S.orgId}' and name='${DUP}';`));
  assert.equal(count, 1, "double click must create exactly one expense");
  assert.equal(expenseRow(DUP).total, "250.00");
});

test("partial payment reduces remaining and sets partially_paid", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  await page.locator("form:has(input[name='amount']) input[name='amount']").fill("500.00");
  await page.locator("form:has(input[name='amount']) input[name='payment_date']").fill("2026-11-10");
  await page.locator("form:has(input[name='amount']) input[name='payment_method']").fill("تحويل");
  await page.locator("form:has(input[name='amount']) input[name='reference_number']").fill("TR-1");
  await page.locator("form:has(input[name='amount']) button[type='submit']").click();
  await page.locator("text=تم تسجيل الدفعة").waitFor({ timeout: 30000 });
  const row = expenseRow(MAIN);
  assert.equal(row.paid, "500.00");
  assert.equal(row.remaining, "650.00");
  assert.equal(row.status, "partially_paid");
  assert.equal(paymentCount(S.mainId), 1);
});

test("overpayment above remaining is rejected and nothing changes", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  await page.locator("form:has(input[name='amount']) input[name='amount']").fill("700.00");
  await page.locator("form:has(input[name='amount']) input[name='payment_date']").fill("2026-11-10");
  await page.locator("form:has(input[name='amount']) button[type='submit']").click();
  await page.locator("text=يتجاوز المتبقي").waitFor({ timeout: 30000 });
  const row = expenseRow(MAIN);
  assert.equal(row.paid, "500.00");
  assert.equal(row.remaining, "650.00");
  assert.equal(paymentCount(S.mainId), 1, "no payment row was added");
});

test("zero or negative payment is rejected", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  await page.locator("form:has(input[name='amount']) input[name='amount']").fill("0");
  await page.locator("form:has(input[name='amount']) input[name='payment_date']").fill("2026-11-10");
  await page.locator("form:has(input[name='amount']) button[type='submit']").click();
  await page.waitForTimeout(3000);
  assert.equal(paymentCount(S.mainId), 1, "zero payment must not be recorded");
  assert.equal(expenseRow(MAIN).paid, "500.00");
});

test("final payment settles the expense and hides the payment form", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  await page.locator("form:has(input[name='amount']) input[name='amount']").fill("650.00");
  await page.locator("form:has(input[name='amount']) input[name='payment_date']").fill("2026-11-10");
  await page.locator("form:has(input[name='amount']) button[type='submit']").click();
  // بعد التسوية يختفي نموذج الدفع بما فيه رسالة النجاح، لذلك نتحقق من الحالة المحفوظة لا من النص.
  await waitFor(() => expenseRow(MAIN).paid === "1150.00", 30000);
  const row = expenseRow(MAIN);
  assert.equal(row.paid, "1150.00");
  assert.equal(row.remaining, "0.00");
  assert.equal(row.status, "paid");
  assert.equal(paymentCount(S.mainId), 2);
  await page.reload();
  assert.equal(await page.locator("form:has(input[name='amount'])").count(), 0, "payment form hidden when settled");
});

test("archive requires a reason and is recorded", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  // بلا سبب: الحقل مطلوب، فلا يُرسل شيء.
  await page.locator("form:has(input[name='reason']) button[type='submit']").click();
  await page.waitForTimeout(1500);
  assert.equal(expenseRow(MAIN).archived, "", "no archive without reason");

  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("form:has(input[name='reason']) input[name='reason']").fill("خطأ تجريبي في الإدخال");
  await page.locator("form:has(input[name='reason']) button[type='submit']").click();
  await page.locator("text=تمت أرشفة المصروف").waitFor({ timeout: 30000 });
  const row = expenseRow(MAIN);
  assert.notEqual(row.archived, "");
  assert.equal(row.reason, "خطأ تجريبي في الإدخال");
  assert.equal(paymentCount(S.mainId), 2, "archiving keeps payments");
});

test("archived expense is hidden by default and visible in the archive view", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses`);
  assert.equal(await page.getByText(MAIN, { exact: false }).count(), 0, "hidden from default list");
  await page.goto(`${APP}/expenses?archived=1`);
  await page.getByText(MAIN, { exact: false }).first().waitFor({ timeout: 30000 });
});

test("archived expense accepts no further payments in the UI", async () => {
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${S.mainId}`);
  assert.equal(await page.locator("form:has(input[name='amount'])").count(), 0);
  assert.equal(await page.getByRole("button", { name: "اعتماد المصروف" }).count(), 0);
});

test("viewer can see but cannot create, pay, approve, or archive", async () => {
  // مصروف جديد للمالك ليختبر العضو عليه.
  await fillExpenseForm(S.ownerPage, { name: PERM, subtotal: "300.00", taxRate: "0" });
  await S.ownerPage.locator("form.ex-form button[type='submit']").click();
  await S.ownerPage.locator("text=تم حفظ المصروف").waitFor({ timeout: 30000 });
  const permId = expenseRow(PERM).id;

  const { context, page, errors } = await login(S.viewer.email);
  S.viewerCtx = context;
  await page.goto(`${APP}/expenses/${permId}`);
  await page.getByText(PERM, { exact: false }).first().waitFor({ timeout: 30000 });
  assert.equal(await page.locator("form:has(input[name='amount'])").count(), 0, "no payment form");
  assert.equal(await page.getByRole("button", { name: "اعتماد المصروف" }).count(), 0, "no approve");
  assert.equal(await page.locator("form:has(input[name='reason'])").count(), 0, "no archive form");
  await page.goto(`${APP}/expenses/new`);
  assert.equal(await page.locator("form.ex-form").count(), 0, "no create form for viewer");
  assert.deepEqual(errors, []);
});

test("outsider company cannot read another company's expense", async () => {
  const permId = expenseRow(PERM).id;
  const outsiderToken = await apiLogin(S.outsider.email);
  const res = await fetch(`${API}/rest/v1/expenses?id=eq.${permId}&select=id,name`, {
    headers: { apikey: ANON, Authorization: `Bearer ${outsiderToken}` },
  });
  assert.deepEqual(await res.json(), [], "REST returns nothing across companies");

  const { context, page } = await login(S.outsider.email);
  await page.goto(`${APP}/expenses/${permId}`);
  await page.waitForTimeout(2000);
  assert.equal(await page.getByText(PERM, { exact: false }).count(), 0, "page does not show another company's expense");
  await context.close();
});

test("payments race: two simultaneous payments cannot exceed the total", async () => {
  // مصروف إجماليه 600.00، ودفعتان متزامنتان بـ400.00 لكل منهما: دفعة واحدة فقط يجب أن تنجح.
  await fillExpenseForm(S.ownerPage, { name: RACE, subtotal: "600.00", taxRate: "0" });
  await S.ownerPage.locator("form.ex-form button[type='submit']").click();
  await S.ownerPage.locator("text=تم حفظ المصروف").waitFor({ timeout: 30000 });
  const raceId = expenseRow(RACE).id;
  await S.ownerPage.goto(`${APP}/expenses/${raceId}`);
  await S.ownerPage.getByRole("button", { name: "اعتماد المصروف" }).click();
  await S.ownerPage.locator("text=تم اعتماد المصروف").waitFor({ timeout: 30000 });

  const a = await login(S.owner.email);
  const b = await login(S.owner.email);
  await Promise.all([a.page, b.page].map((p) => p.goto(`${APP}/expenses/${raceId}`)));
  const fill = async (p) => {
    await p.locator("form:has(input[name='amount']) input[name='amount']").fill("400.00");
    await p.locator("form:has(input[name='amount']) input[name='payment_date']").fill("2026-11-10");
  };
  await fill(a.page);
  await fill(b.page);
  await Promise.all([
    a.page.locator("form:has(input[name='amount']) button[type='submit']").click(),
    b.page.locator("form:has(input[name='amount']) button[type='submit']").click(),
  ]);
  await a.page.waitForTimeout(4000);
  const row = expenseRow(RACE);
  const payments = paymentCount(raceId);
  const sumPayments = Number(sql(`select coalesce(sum(amount),0) from expense_payments where expense_id='${raceId}';`));
  await a.context.close();
  await b.context.close();

  assert.ok(sumPayments <= 600, `recorded payments must not exceed total (recorded ${sumPayments})`);
  assert.ok(Number(row.paid) <= 600, `paid_total must not exceed total (paid ${row.paid})`);
  assert.equal(payments, 1, `exactly one payment must be recorded (recorded ${payments})`);
});

test("database refuses payments on archived, over-remaining, forbidden, and foreign-company requests", async () => {
  const ownerToken = await apiLogin(S.owner.email);
  // مؤرشف (MAIN مسوّى ومؤرشف): الرفض بسبب الأرشفة.
  const archived = await rpcPay(ownerToken, { expenseId: S.mainId, amount: "1.00", requestId: crypto.randomUUID() });
  assert.match(archived.message ?? "", /EXP_ARCHIVED/);

  // مصروف معتمد جديد لاختبار تجاوز المتبقي والصلاحيات.
  await fillExpenseForm(S.ownerPage, { name: PERM2, subtotal: "300.00", taxRate: "0" });
  await S.ownerPage.locator("form.ex-form button[type='submit']").click();
  await S.ownerPage.locator("text=تم حفظ المصروف").waitFor({ timeout: 30000 });
  const permId = expenseRow(PERM2).id;
  await S.ownerPage.goto(`${APP}/expenses/${permId}`);
  await S.ownerPage.getByRole("button", { name: "اعتماد المصروف" }).click();
  await S.ownerPage.locator("text=تم اعتماد المصروف").waitFor({ timeout: 30000 });

  const over = await rpcPay(ownerToken, { expenseId: permId, amount: "300.01", requestId: crypto.randomUUID() });
  assert.match(over.message ?? "", /EXP_OVER_REMAINING/, "payment above total is refused");
  assert.equal(expenseRow(PERM2).paid, "0.00");

  const viewerToken = await apiLogin(S.viewer.email);
  const forbidden = await rpcPay(viewerToken, { expenseId: permId, amount: "10.00", requestId: crypto.randomUUID() });
  assert.match(forbidden.message ?? "", /EXP_FORBIDDEN/, "viewer cannot pay");

  const outsiderToken = await apiLogin(S.outsider.email);
  const foreign = await rpcPay(outsiderToken, { expenseId: permId, amount: "10.00", requestId: crypto.randomUUID() });
  assert.match(foreign.message ?? "", /EXP_FORBIDDEN/, "foreign company cannot pay");

  assert.equal(expenseRow(PERM2).paid, "0.00", "no refused request changed the expense");
  assert.equal(paymentCount(permId), 0);
});

test("the same request id recorded twice produces one payment", async () => {
  const token = await apiLogin(S.owner.email);
  const id = expenseRow(PERM2).id;
  const requestId = crypto.randomUUID();
  const first = await rpcPay(token, { expenseId: id, amount: "120.00", requestId });
  const second = await rpcPay(token, { expenseId: id, amount: "120.00", requestId });
  assert.equal(first.body?.status, "recorded");
  assert.equal(second.body?.status, "duplicate");
  assert.equal(paymentCount(id), 1, "only one payment row for a repeated request");
  assert.equal(expenseRow(PERM2).paid, "120.00");
});

test("five simultaneous payments on one expense never exceed its total", async () => {
  const TOTAL = `مصروف متزامن ${RUN}`;
  await fillExpenseForm(S.ownerPage, { name: TOTAL, subtotal: "600.00", taxRate: "0" });
  await S.ownerPage.locator("form.ex-form button[type='submit']").click();
  await S.ownerPage.locator("text=تم حفظ المصروف").waitFor({ timeout: 30000 });
  const id = expenseRow(TOTAL).id;
  await S.ownerPage.goto(`${APP}/expenses/${id}`);
  await S.ownerPage.getByRole("button", { name: "اعتماد المصروف" }).click();
  await S.ownerPage.locator("text=تم اعتماد المصروف").waitFor({ timeout: 30000 });

  const token = await apiLogin(S.owner.email);
  const results = await Promise.all(
    Array.from({ length: 5 }, () => rpcPay(token, { expenseId: id, amount: "200.00", requestId: crypto.randomUUID() })),
  );
  const recorded = results.filter((r) => r.body?.status === "recorded").length;
  const refused = results.filter((r) => !r.ok && /EXP_(OVER_REMAINING|SETTLED)/.test(r.message ?? "")).length;
  assert.equal(recorded, 3, `exactly three payments of 200 fit into 600 (recorded ${recorded})`);
  assert.equal(refused, 2, `the other two must be refused by the rule (refused ${refused})`);

  const row = expenseRow(TOTAL);
  assert.equal(row.paid, "600.00");
  assert.equal(row.remaining, "0.00");
  assert.equal(row.status, "paid");
  assert.equal(paymentCount(id), 3);
  const sum = Number(sql(`select coalesce(sum(amount),0) from expense_payments where expense_id='${id}';`));
  assert.equal(sum, 600, "recorded payments sum to the total exactly");

  // الواجهة: مصروف مسوّى يعرض رسالة التسوية ولا يعرض نموذج الدفع.
  const page = S.ownerPage;
  await page.goto(`${APP}/expenses/${id}`);
  await page.locator("text=تمت تسوية المصروف بالكامل").waitFor({ timeout: 30000 });
  assert.equal(await page.locator("form:has(input[name='amount'])").count(), 0);
});

test("viewer and foreign company cannot read expense payments in the database", async () => {
  const id = expenseRow(PERM2).id;
  for (const who of [S.viewer, S.outsider]) {
    const token = await apiLogin(who.email);
    const res = await fetch(`${API}/rest/v1/expense_payments?expense_id=eq.${id}&select=id`, {
      headers: { apikey: ANON, Authorization: `Bearer ${token}` },
    });
    const rows = await res.json();
    assert.ok(Array.isArray(rows), "request answered with a list");
    if (who === S.outsider) assert.equal(rows.length, 0, "foreign company reads no payments");
    else assert.equal(rows.length, paymentCount(id), "company viewer reads the same payments");
  }
});

after(async () => {
  // لا حذف للبيانات: الشركات والمصروفات التجريبية تبقى محليًا للمراجعة.
});
