// اختبار واجهة استيراد المنتجات من PDF في Chrome، على Supabase المحلي وتطبيق localhost:3124 فقط.
// يرفع PDF حقيقيًا، يراجع البنود، يعتمد، ثم يتحقق من قاعدة البيانات. التشغيل: npm run test:local-import-ui
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { buildPdf, productTableItems } from "../../src/lib/product-import/pdf-fixtures.mjs";

const PROTECTED_PROJECT_REF = "dqlkeufsqijwfnulfstq";
const API = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const APP = process.env.LOCAL_APP_URL ?? "http://localhost:3124";
const ANON = process.env.LOCAL_ANON_KEY;
const SERVICE = process.env.LOCAL_SERVICE_ROLE_KEY;
const DB_CONTAINER = process.env.LOCAL_DB_CONTAINER ?? "supabase_db_arqo-v-local";
const CHROME = process.env.LOCAL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN = randomBytes(3).toString("hex");
const PASSWORD = `Pdf-${RUN}-pass-1!`;

for (const base of [API, APP]) {
  const host = new URL(base).hostname;
  if (!["127.0.0.1", "localhost"].includes(host) || base.includes(PROTECTED_PROJECT_REF)) {
    throw new Error(`Refusing to run against non-local URL: ${base}`);
  }
}
if (!ANON || !SERVICE) throw new Error("Set LOCAL_ANON_KEY and LOCAL_SERVICE_ROLE_KEY.");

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

before(async () => {
  const ping = await fetch(`${APP}/login`).catch(() => null);
  assert.ok(ping && ping.status === 200, `The app must run at ${APP}`);

  S.email = `pdf-owner.${RUN}@example.test`;
  const created = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: S.email, password: PASSWORD, email_confirm: true }),
  });
  assert.ok((await created.json()).id);
  const token = await apiLogin(S.email);
  const org = await fetch(`${API}/rest/v1/rpc/create_organization_profile`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ organization_slug: `pdf-co-${RUN}`, company_data: { name: `PDF Co ${RUN}` } }),
  });
  S.orgId = await org.json();

  // منتج موجود بالرمز نفسه الذي في الملف: يجب أن يُكتشف كمكرر ولا يُكتب فوقه.
  const existing = await fetch(`${API}/rest/v1/products`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ organization_id: S.orgId, name_ar: "ماوس موجود", sku: "WM-200", sale_price: 99, currency_code: "SAR" }),
  });
  assert.equal(existing.status, 201);

  // ملف PDF حقيقي: صف يتطابق مع المنتج الموجود، وصف جديد بسعر وعملة، وصف بلا سعر.
  const pdf = await buildPdf([{
    items: productTableItems(
      ["Item", "Model", "Price", "Qty"],
      [
        ["Wireless Mouse", "WM-200", "SAR 85.50", "10"],
        ["منتج تجريبي", "KB-500", "150.00", "4"],
        ["Cable without price", "CB-9", "", "5"],
      ],
    ),
  }]);
  S.pdfDir = mkdtempSync(join(tmpdir(), "arqo-pdf-"));
  S.pdfPath = join(S.pdfDir, "catalog-test.pdf");
  writeFileSync(S.pdfPath, pdf);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
});

after(async () => {
  await browser?.close();
});

async function openPage() {
  const context = await browser.newContext({ locale: "ar-SA", baseURL: APP });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.pageErrors = errors;
  return { context, page };
}

test("owner signs in and creates an import job", async () => {
  const { context, page } = await openPage();
  S.context = context;
  S.page = page;
  await page.goto(`${APP}/login`);
  await page.locator('input[name="email"]').fill(S.email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator("form button").last().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30000 });

  await page.goto(`${APP}/products/import`);
  await page.locator('input[name="title"]').fill(`عرض المورد ${RUN}`);
  await page.locator("form.product-import-form button[type='submit']").click();
  await page.waitForURL(/\/products\/import\/[0-9a-f-]{36}$/, { timeout: 30000 });
  S.jobId = page.url().split("/").pop();
  assert.deepEqual(page.pageErrors, []);
});

test("the PDF is uploaded, extracted, and shown for review with source and duplicate hints", async () => {
  const page = S.page;
  await page.locator('input[type="file"]').setInputFiles(S.pdfPath);
  await page.getByText("catalog-test.pdf").waitFor({ timeout: 30000 });
  await page.locator("button", { hasText: "معالجة الملفات" }).click();
  await page.getByText(/تم استخراج 3 بند/).waitFor({ timeout: 60000 });

  const rows = page.locator(".product-import-review table.product-import-table tbody tr");
  await rows.first().waitFor({ timeout: 30000 });
  assert.equal(await rows.count(), 3);
  await page.getByText("Wireless Mouse").waitFor();
  await page.getByText(/يشبه: ماوس موجود/).waitFor();
  await page.getByText("العملة غير مذكورة").first().waitFor();
  await page.screenshot({ path: join(S.pdfDir, "review.png"), fullPage: true });

  const pdfRows = sql(`select count(*) from public.product_import_items where job_id='${S.jobId}'`);
  assert.equal(pdfRows, "3");
  const noPrice = sql(`select sale_price is null from public.product_import_items where job_id='${S.jobId}' and sku is null and model='CB-9'`);
  assert.equal(noPrice, "t", "missing price stays empty");
});

test("approval is blocked while any row lacks a decision", async () => {
  const page = S.page;
  const approve = page.locator("button", { hasText: "اعتماد واستيراد" });
  assert.equal(await approve.isDisabled(), true);
  await page.getByText(/بانتظار قرار/).first().waitFor();
});

test("decisions are set in the browser: the duplicate is skipped, the new product is created", async () => {
  const page = S.page;
  const selects = page.locator('select[aria-label="قرار البند"]');
  // الترتيب: Wireless Mouse (مكرر)، منتج تجريبي (جديد)، Cable (بلا سعر).
  await choose(page, 0, "skip");
  await choose(page, 1, "create");
  await choose(page, 2, "skip");
  await page.locator(".product-import-summary").getByText("للإنشاء").waitFor();
  const approve = page.locator("button", { hasText: "اعتماد واستيراد" });
  assert.equal(await approve.isDisabled(), false);
});

test("a row without an Arabic name cannot become a product: the choice is refused and the UI says why", async () => {
  const page = S.page;
  // بند Cable بالإنجليزية فقط وبلا سعر: إنشاء المنتج يُرفض، ويبقى قراره تخطّيًا.
  await page.locator('select[aria-label="قرار البند"]').nth(2).selectOption("create");
  await page.getByText(/يحتاج اسمًا عربيًا وسعر بيع/).waitFor({ timeout: 30000 });
  const decision = sql(`select decision from public.product_import_items where job_id='${S.jobId}' and name_en='Cable without price'`);
  assert.equal(decision, "skip", "a refused decision is not saved");
  const status = sql(`select status from public.product_import_jobs where id='${S.jobId}'`);
  assert.equal(status, "review", "the job stays in review");
});

test("approval imports only the chosen product; the existing product is not changed", async () => {
  const page = S.page;
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("button", { hasText: "اعتماد واستيراد" }).click();
  await page.getByText(/تم استيراد 1 منتج/).waitFor({ timeout: 60000 });

  const created = sql(`select count(*) from public.products where organization_id='${S.orgId}' and name_ar='منتج تجريبي'`);
  assert.equal(created, "1", "exactly the chosen product is created");
  const byName = sql(`select sale_price::text || '|' || currency_code from public.products where organization_id='${S.orgId}' and name_ar='منتج تجريبي'`);
  assert.equal(byName, "150.0000|SAR", "price and currency come from the PDF row");
  const existing = sql(`select sale_price::text from public.products where organization_id='${S.orgId}' and sku='WM-200'`);
  assert.equal(existing, "99.0000", "the existing product price is untouched");
  assert.equal(sql(`select status from public.product_import_jobs where id='${S.jobId}'`), "completed");
});

test("the same PDF cannot be imported a second time", async () => {
  const page = S.page;
  await page.goto(`${APP}/products/import`);
  await page.locator('input[name="title"]').fill(`إعادة ${RUN}`);
  await page.locator("form.product-import-form button[type='submit']").click();
  await page.waitForURL(/\/products\/import\/[0-9a-f-]{36}$/, { timeout: 30000 });
  await page.locator('input[type="file"]').setInputFiles(S.pdfPath);
  await page.getByText("catalog-test.pdf").waitFor({ timeout: 30000 });
  await page.locator("button", { hasText: "معالجة الملفات" }).click();
  await page.getByText(/استُورد من قبل/).waitFor({ timeout: 60000 });
});

// يختار قرارًا ثم ينتظر رد خادم الإجراء وتحديث الصفحة، حتى لا تُقرأ الحالة قبل حفظها.
async function choose(page, index, value) {
  await page.locator('select[aria-label="قرار البند"]').nth(index).selectOption(value);
  // القائمة مضبوطة من حالة الخادم، فلا تتغير قيمتها إلا بعد حفظ القرار وتحديث الصفحة.
  await page.waitForFunction(
    ([position, expected]) => document.querySelectorAll('select[aria-label="قرار البند"]')[position]?.value === expected,
    [index, value],
    { timeout: 30000 },
  );
  await page.waitForTimeout(300);
}
