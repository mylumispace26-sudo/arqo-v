// اختبار واجهة الدعوات والتسجيل في المتصفح الحقيقي، على Supabase المحلي وتطبيق localhost:3124 فقط.
// التشغيل: npm run test:local-ui (يتطلب `npm run dev` على 3124 وتشغيل Supabase المحلي).
// المفاتيح تُمرَّر بمتغيرات البيئة: LOCAL_ANON_KEY و LOCAL_SERVICE_ROLE_KEY.

import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const PROTECTED_PROJECT_REF = "dqlkeufsqijwfnulfstq";
const API = process.env.LOCAL_SUPABASE_URL ?? "http://127.0.0.1:54321";
const MAIL = process.env.LOCAL_MAILPIT_URL ?? "http://127.0.0.1:54324";
const APP = process.env.LOCAL_APP_URL ?? "http://localhost:3124";
const ANON = process.env.LOCAL_ANON_KEY;
const SERVICE = process.env.LOCAL_SERVICE_ROLE_KEY;
const DB_CONTAINER = process.env.LOCAL_DB_CONTAINER ?? "supabase_db_arqo-v-local";
const CHROME = process.env.LOCAL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_ID = randomBytes(3).toString("hex");
const SHOTS = process.env.LOCAL_SCREENSHOT_DIR ?? join(tmpdir(), "arqo-ui-shots");

for (const base of [API, APP]) {
  const host = new URL(base).hostname;
  if (!["127.0.0.1", "localhost"].includes(host) || base.includes(PROTECTED_PROJECT_REF)) {
    throw new Error(`Refusing to run against non-local URL: ${base}`);
  }
}
if (!ANON || !SERVICE) throw new Error("Set LOCAL_ANON_KEY and LOCAL_SERVICE_ROLE_KEY.");

const PASSWORD = `Ui-${RUN_ID}-pass-1!`;
const sql = (query) =>
  execFileSync("docker", ["exec", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-tAc", query], {
    encoding: "utf8",
  }).trim();

const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };

async function createConfirmedUser(email) {
  const res = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  const user = await res.json();
  assert.ok(user.id, `create ${email}: ${JSON.stringify(user)}`);
  return user;
}

async function apiLogin(email) {
  const res = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return (await res.json()).access_token;
}

async function apiRpc(name, token, args) {
  const res = await fetch(`${API}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const state = {};
let browser;

before(async () => {
  const ping = await fetch(`${APP}/login`).catch(() => null);
  assert.ok(ping && ping.status === 200, `The app must be running at ${APP} (npm run dev -- -p 3124)`);
  mkdirSync(SHOTS, { recursive: true });

  state.ownerEmail = `ui-owner.${RUN_ID}@example.test`;
  await createConfirmedUser(state.ownerEmail);
  const ownerToken = await apiLogin(state.ownerEmail);
  const org = await apiRpc("create_organization_profile", ownerToken, {
    organization_slug: `ui-co-${RUN_ID}`,
    company_data: { name: `UI Co ${RUN_ID}` },
  });
  assert.equal(org.status, 200, JSON.stringify(org.json));
  state.orgId = org.json;

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
});

after(async () => {
  await browser?.close();
});

async function newPage(name) {
  const context = await browser.newContext({
    locale: "ar-SA",
    permissions: ["clipboard-read", "clipboard-write"],
    baseURL: APP,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.shot = (label) => page.screenshot({ path: `${SHOTS}/${RUN_ID}-${name}-${label}.png`, fullPage: true });
  page.pageErrors = errors;
  return { context, page };
}

async function login(page, email) {
  await page.goto(`${APP}/login`);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator("form button").last().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30000 });
}

// يرسل نموذج الدعوة كما يفعل المالك. يعيد الرابط عند النجاح، أو null عند ظهور رسالة خطأ.
async function submitInvite(page, { name, email, template }) {
  await page.goto(`${APP}/company`);
  const form = page.locator("form.team-form");
  await form.locator('input[name="full_name"]').fill(name);
  await form.locator('input[name="email"]').fill(email);
  await form.locator('select[name="template"]').selectOption(template);
  await form.locator('button[type="submit"]').click();
  const linkInput = page.locator('input[readonly][dir="ltr"]');
  await Promise.race([
    linkInput.waitFor({ timeout: 30000 }),
    page.locator(".assistant-error").first().waitFor({ timeout: 30000 }),
  ]);
  return (await linkInput.count()) ? linkInput.inputValue() : null;
}

async function invite(page, details) {
  const link = await submitInvite(page, details);
  assert.ok(link, "invitation should have produced a link");
  return link;
}

test("owner signs in and sees the company team page", async () => {
  const { context, page } = await newPage("owner");
  state.ownerContext = context;
  state.ownerPage = page;
  await login(page, state.ownerEmail);
  await page.goto(`${APP}/company`);
  await page.getByText("دعوة موظف جديد").waitFor({ timeout: 30000 });
  await page.shot("company");
  assert.deepEqual(page.pageErrors, []);
});

test("owner creates an invitation; link is shown and copy button puts it on the clipboard", async () => {
  const page = state.ownerPage;
  state.memberEmail = `ui-member.${RUN_ID}@example.test`;
  await createConfirmedUser(state.memberEmail);
  state.memberLink = await invite(page, { name: "موظف واجهة", email: state.memberEmail, template: "member" });
  assert.match(state.memberLink, /\/team\/accept\?token=[A-Za-z0-9_-]{43}$/);

  await page.locator("button", { hasText: "نسخ الرابط" }).click();
  await page.getByText("تم النسخ").waitFor({ timeout: 5000 });
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(clipboard, state.memberLink);
  await page.shot("invite-created");
});

test("invitee opens the copied link in a separate browser and accepts it", async () => {
  const { context, page } = await newPage("member");
  state.memberContext = context;
  await login(page, state.memberEmail);
  await page.goto(state.memberLink);
  await page.locator("button", { hasText: "قبول الدعوة والانضمام" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/team/accept"), { timeout: 30000 });
  await page.shot("accepted");

  const membership = sql(
    `select organization_id || '|' || role || '|' || status from public.org_memberships where user_id = (select id from auth.users where email = '${state.memberEmail}')`,
  );
  assert.equal(membership, `${state.orgId}|member|active`);
  state.memberPage = page;
});

test("the same link cannot be used twice", async () => {
  const page = state.memberPage;
  await page.goto(state.memberLink);
  await page.locator("button", { hasText: "قبول الدعوة والانضمام" }).click();
  await page.getByText("الدعوة غير صالحة أو منتهية أو ملغاة").waitFor({ timeout: 30000 });
  await page.shot("reuse-rejected");
});

test("a cancelled invitation is rejected when opened", async () => {
  const owner = state.ownerPage;
  state.cancelEmail = `ui-cancel.${RUN_ID}@example.test`;
  await createConfirmedUser(state.cancelEmail);
  state.cancelLink = await invite(owner, { name: "ملغاة", email: state.cancelEmail, template: "viewer" });

  await owner.goto(`${APP}/company`);
  const row = owner.locator("article", { hasText: state.cancelEmail });
  await row.getByRole("button", { name: "إلغاء الدعوة" }).click();
  await owner.getByText("تم إلغاء الدعوة").waitFor({ timeout: 30000 });

  const { context, page } = await newPage("cancelled");
  state.cancelContext = context;
  await login(page, state.cancelEmail);
  await page.goto(state.cancelLink);
  await page.locator("button", { hasText: "قبول الدعوة والانضمام" }).click();
  await page.getByText("الدعوة غير صالحة أو منتهية أو ملغاة").waitFor({ timeout: 30000 });
  await page.shot("cancelled-rejected");
});

test("an expired invitation is rejected", async () => {
  const owner = state.ownerPage;
  state.expiredEmail = `ui-expired.${RUN_ID}@example.test`;
  await createConfirmedUser(state.expiredEmail);
  const link = await invite(owner, { name: "منتهية", email: state.expiredEmail, template: "viewer" });
  sql(`update public.organization_invitations set expires_at = now() - interval '1 minute' where email = '${state.expiredEmail}'`);

  const { context, page } = await newPage("expired");
  state.expiredContext = context;
  await login(page, state.expiredEmail);
  await page.goto(link);
  await page.locator("button", { hasText: "قبول الدعوة والانضمام" }).click();
  await page.getByText("الدعوة غير صالحة أو منتهية أو ملغاة").waitFor({ timeout: 30000 });
  await page.shot("expired-rejected");
});

test("a second pending invitation for the same email shows a clear message", async () => {
  const owner = state.ownerPage;
  const email = `ui-dup.${RUN_ID}@example.test`;
  await createConfirmedUser(email);
  await invite(owner, { name: "مكرر", email, template: "viewer" });
  const second = await submitInvite(owner, { name: "مكرر", email, template: "viewer" });
  assert.equal(second, null, "a second pending invitation must not produce a link");
  await owner.getByText("توجد دعوة قائمة لهذا البريد").waitFor({ timeout: 30000 });
});

test("a visitor who is not signed in is asked to sign in first", async () => {
  const { context, page } = await newPage("anon");
  await page.goto(state.memberLink);
  await page.getByText("سجّل الدخول بالبريد الإلكتروني").waitFor({ timeout: 30000 });
  await context.close();
});

test("sign-up with email confirmation works end to end through the local inbox", async () => {
  const email = `ui-signup.${RUN_ID}@example.test`;
  const { context, page } = await newPage("signup");
  await page.goto(`${APP}/signup`);
  await page.locator('input[name="full_name"]').fill("مستخدم تسجيل");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="confirmation"]').fill(PASSWORD);
  await page.locator('input[name="accept_terms"]').check();
  await page.locator("form button").last().click();
  await page.getByText("تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيده قبل الدخول.").waitFor({ timeout: 30000 });
  await page.shot("signup-sent");

  // البريد يصل إلى صندوق Mailpit المحلي فقط؛ نستخرج رابط التأكيد منه.
  let html = "";
  for (let attempt = 0; attempt < 20 && !html; attempt += 1) {
    const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
    const message = list.messages?.find((m) => m.To?.some((t) => t.Address === email));
    if (message) {
      html = (await (await fetch(`${MAIL}/api/v1/message/${message.ID}`)).json()).HTML ?? "";
    } else {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  assert.ok(html, "confirmation email did not arrive in the local inbox");
  const link = html.match(/href="([^"]*verify[^"]*|[^"]*auth\/callback[^"]*)"/)?.[1]?.replaceAll("&amp;", "&");
  assert.ok(link, "confirmation link not found in the email");

  await page.goto(link);
  await page.waitForLoadState("networkidle");
  await login(page, email);
  await page.shot("signed-in-after-confirm");
  await context.close();
});
