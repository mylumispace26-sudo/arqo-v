// اختبار حقيقي لزر تنزيل وطباعة عرض السعر من واجهة ARQO V بجلسة مستخدم حقيقية.
// لا يستخدم بيانات وهمية: يفتح عرضًا موجودًا فعلًا بحساب تجريبي مستقل.
// الإعدادات من متغيرات البيئة فقط، ولا تُكتب بيانات الدخول في الكود أو Git:
//   QA_EMAIL, QA_PASSWORD   حساب تجريبي
//   QA_QUOTE_PATH           مسار عرض موجود يخص الحساب، مثل /quotes/<uuid>
//   QA_BASE_URL             اختياري، الافتراضي http://localhost:3000
//   QA_CHROME_PATH          اختياري، مسار Chrome
//   QA_SERVER_LOG           اختياري، ملف سجل `npm run dev` لربط سجلات السيرفر بالعملية
//   QA_OUT_DIR              اختياري، مجلد الملفات والتقارير (الافتراضي scratchpad/qa-out)
// التشغيل: npm run test:quote-pdf
// التقرير دائمًا يُكتب في QA_OUT_DIR/diagnosis.json، حتى عند الفشل قبل بدء الاختبار.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";

const BASE = process.env.QA_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.QA_EMAIL ?? "";
const PASSWORD = process.env.QA_PASSWORD ?? "";
const QUOTE_PATH = process.env.QA_QUOTE_PATH ?? "";
const CHROME = process.env.QA_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SERVER_LOG = process.env.QA_SERVER_LOG;
const OUT = process.env.QA_OUT_DIR ?? "scratchpad/qa-out";

// قبل بدء أي شيء: التحقق من البيانات، ورسالة صريحة إن كانت مفقودة أو وهمية.
const missing = [];
if (!EMAIL) missing.push("QA_EMAIL");
if (!PASSWORD) missing.push("QA_PASSWORD");
if (!QUOTE_PATH) missing.push("QA_QUOTE_PATH");
const placeholder = (EMAIL && !EMAIL.includes("@")) || /معرّف|معرف|بريد|كلمة/.test(`${QUOTE_PATH}${EMAIL}`);
const skipReason = missing.length
  ? `بيانات QA غير مكتملة: ${missing.join("، ")}`
  : placeholder
    ? "القيم الحالية تبدو نصوصًا توضيحية، لا بيانات حقيقية"
    : false;

const CLIENT_STAGES = ["click", "request:start", "request:response", "request:done"];
const SERVER_STAGES = ["server:received", "server:auth", "render:launched", "render:loaded", "render:document", "render:prepared", "server:done"];

// يربط مراحل المتصفح بمراحل السيرفر عبر exportId، ويحدد أول مرحلة مفقودة في كل جهة.
function diagnose(events, serverLines) {
  const byExport = new Map();
  for (const event of events.filter((e) => e.kind === "trace")) {
    const list = byExport.get(event.exportId) ?? [];
    list.push(event.stage);
    byExport.set(event.exportId, list);
  }
  return [...byExport].map(([exportId, clientStages]) => {
    const serverStages = serverLines
      .filter((line) => line.includes(exportId))
      .map((line) => line.split("] ")[1]?.split(" ")[0]);
    return {
      exportId,
      clientStages,
      serverStages,
      firstMissingClient: CLIENT_STAGES.find((s) => !clientStages.includes(s)) ?? null,
      firstMissingServer: serverLines.length ? (SERVER_STAGES.find((s) => !serverStages.includes(s)) ?? null) : "(لم يُحدد ملف سجل السيرفر)",
    };
  });
}

test("تنزيل وطباعة عرض السعر من داخل التطبيق", { skip: skipReason || false }, async () => {
  mkdirSync(OUT, { recursive: true });
  const events = [];
  let phase = "start";
  let report = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.on("console", async (msg) => {
      const args = await Promise.all(msg.args().map((a) => a.jsonValue().catch(() => null)));
      const head = String(args[0] ?? "");
      if (head.startsWith("[quote-pdf] ") && args[1] && typeof args[1] === "object") {
        events.push({ kind: "trace", phase, stage: head.slice("[quote-pdf] ".length), exportId: args[1].exportId, detail: args[1] });
      } else if (msg.type() === "error") {
        events.push({ kind: "console-error", phase, text: msg.text().slice(0, 300) });
      }
    });
    page.on("pageerror", (error) => events.push({ kind: "pageerror", phase, text: error.message.slice(0, 300) }));
    page.on("requestfailed", (req) => events.push({ kind: "request-failed", phase, url: new URL(req.url()).pathname, reason: req.failure()?.errorText }));
    page.on("response", (res) => {
      const path = new URL(res.url()).pathname;
      if (path.includes("/pdf") || path.startsWith("/quotes/") && res.status() >= 400) {
        events.push({ kind: "http", phase, path, status: res.status(), exportId: res.headers()["x-export-id"] ?? null });
      }
    });

    phase = "login";
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    await page.fill('form.auth-form input[name="email"]', EMAIL);
    await page.fill('form.auth-form input[name="password"]', PASSWORD);
    await page.click('form.auth-form button:has-text("دخول آمن")');
    const loggedIn = await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 }).then(() => true, () => false);
    if (!loggedIn) {
      const alerts = await page.locator('[role="alert"], .form-message, .auth-message').allInnerTexts().catch(() => []);
      throw new Error(`تسجيل الدخول فشل. تأكد من بيانات الحساب. رسالة الصفحة: ${alerts.join(" | ") || "لا توجد"}`);
    }

    phase = "open-quote";
    await page.goto(`${BASE}${QUOTE_PATH}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".qp-document", { timeout: 60_000 });
    await page.locator(".qp-document").screenshot({ path: join(OUT, "screen-preview.png") });

    phase = "download";
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 120_000 }),
      page.getByRole("button", { name: /تنزيل PDF/ }).click(),
    ]);
    const file = join(OUT, download.suggestedFilename());
    await download.saveAs(file);
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-", "الملف المنزّل ليس PDF");
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 1, "الملف بلا صفحات");
    const first = doc.getPage(0);
    assert.ok(Math.abs(first.getWidth() - 595.28) < 2 && Math.abs(first.getHeight() - 841.89) < 2, "مقاس الصفحة ليس A4");

    phase = "print";
    const printResponse = page.waitForResponse((res) => res.url().includes("/pdf"), { timeout: 120_000 });
    await page.getByRole("button", { name: /^طباعة$/ }).click();
    assert.equal((await printResponse).status(), 200, "طلب الطباعة فشل");
    await page.waitForTimeout(1500);

    phase = "report";
    const serverLines = SERVER_LOG && existsSync(SERVER_LOG)
      ? readFileSync(SERVER_LOG, "utf8").split(/\r?\n/).filter((l) => l.includes("[quote-pdf]"))
      : [];
    report = diagnose(events, serverLines);
    const downloadRun = report.find((r) => r.clientStages.includes("request:done"));
    assert.ok(downloadRun, "طلب التنزيل لم يصل إلى مرحلة الاستلام. راجع التقرير");
    if (serverLines.length) {
      assert.equal(downloadRun.firstMissingServer, null, `سجل السيرفر لا يحتوي المرحلة: ${downloadRun.firstMissingServer}`);
    }
    console.log(`PDF: ${file} (${bytes.length} bytes, ${doc.getPageCount()} page(s))`);
  } catch (error) {
    report = report.length ? report : [{ failedPhase: phase, error: String(error.message ?? error).slice(0, 500) }];
    throw error;
  } finally {
    writeFileSync(join(OUT, "diagnosis.json"), JSON.stringify({ status: "finished", baseUrl: BASE, phaseReached: phase, report, events }, null, 2));
    if (browser) await browser.close();
  }
});
