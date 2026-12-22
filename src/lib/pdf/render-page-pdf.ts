// ينشئ ملف PDF من صفحة التطبيق نفسها عبر متصفح Chrome على السيرفر.
// الصفحة تُفتح بجلسة المستخدم (نفس الكوكيز)، فتطبّق صلاحيات العرض نفسها، ويكون الناتج مطابقًا للمعاينة حرفيًا.
import chromium from "@sparticuz/chromium";
import puppeteer, { type Browser } from "puppeteer-core";

const WINDOWS_CHROME_PATHS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

async function findExecutable(): Promise<string> {
  if (process.env.CHROME_EXECUTABLE_PATH) return process.env.CHROME_EXECUTABLE_PATH;
  if (process.platform === "win32") {
    const fs = await import("node:fs");
    const found = WINDOWS_CHROME_PATHS.find((path) => fs.existsSync(path));
    if (found) return found;
    throw new Error("لم يُعثر على Chrome أو Edge. عيّن CHROME_EXECUTABLE_PATH.");
  }
  return chromium.executablePath();
}

async function launchBrowser(): Promise<Browser> {
  const executablePath = await findExecutable();
  const serverless = !process.env.CHROME_EXECUTABLE_PATH && process.platform !== "win32";
  // على السيرفر تُستخدم الإعدادات التي توصي بها مكتبة @sparticuz/chromium (وضع headless ومقاس الشاشة الخاصين بها)
  if (serverless) {
    return puppeteer.launch({
      executablePath,
      args: chromium.args,
      headless: "shell",
    });
  }
  return puppeteer.launch({
    executablePath,
    args: ["--no-sandbox"],
    headless: true,
    defaultViewport: { width: 794, height: 1123 },
  });
}

// يُخفي كل ما حول المستند (القائمة الجانبية والترويسة والأزرار)، ويترك المستند بعرض الورقة الكامل.
// نفس الفكرة التي تعمل بها الطباعة في التطبيق، لكن هنا تُطبَّق على الصفحة الحقيقية.
function isolateDocument(selector: string) {
  const article = document.querySelector<HTMLElement>(selector);
  if (!article) return false;
  for (let el: HTMLElement | null = article; el && el !== document.body; el = el.parentElement) {
    for (const sibling of Array.from(el.parentElement?.children ?? [])) {
      if (sibling !== el) (sibling as HTMLElement).style.setProperty("display", "none", "important");
    }
  }
  const keep = (el: HTMLElement) => {
    el.style.setProperty("display", "block", "important");
    el.style.setProperty("width", "100%", "important");
    el.style.setProperty("max-width", "none", "important");
    el.style.setProperty("min-height", "0", "important");
    el.style.setProperty("margin", "0", "important");
    el.style.setProperty("padding", "0", "important");
    el.style.setProperty("background", "#fff", "important");
    el.style.setProperty("box-shadow", "none", "important");
  };
  for (let el: HTMLElement | null = article; el && el !== document.body; el = el.parentElement) keep(el);
  keep(document.body);
  article.style.setProperty("zoom", "1", "important");
  article.style.setProperty("border", "0", "important");
  article.style.setProperty("border-radius", "0", "important");
  return true;
}

export type PagePdfOptions = {
  url: string;
  cookie?: string;
  selector: string;
  marginMm: number;
  filename?: string;
  // تشخيص: يستدعى عند كل مرحلة، بدون بيانات حساسة
  onStage?: (name: string, details?: Record<string, unknown>) => void;
};

// أقصى انتظار لكل صورة قبل المتابعة، حتى لا تعلّق صورة متعثرة التوليد كله.
const IMAGE_WAIT_MS = 8_000;

// يعيد بيانات PDF، أو null إذا لم يظهر المستند (غير موجود أو بلا صلاحية).
export async function renderPagePdf({ url, cookie, selector, marginMm, onStage }: PagePdfOptions): Promise<Buffer | null> {
  const stage = (name: string, details?: Record<string, unknown>) => onStage?.(name, details);
  stage("render:launch");
  const browser = await launchBrowser();
  stage("render:launched");
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 794, height: 1123 });
    if (cookie) await page.setExtraHTTPHeaders({ cookie });
    // لا ننتظر networkidle لأن صفحات التطبيق قد تُبقي اتصالات مفتوحة، بل ننتظر المستند ثم ظهور العرض نفسه
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    stage("render:loaded", { status: response?.status() ?? null, finalPath: new URL(page.url()).pathname });
    const found = await page.waitForSelector(selector, { timeout: 20_000 }).then(() => true, () => false);
    stage("render:document", { found, finalPath: new URL(page.url()).pathname });
    if (!found) return null;

    // الصور تُحمَّل بالكامل (حتى المؤجلة منها) مع مهلة لكل صورة، فلا يتعلق التوليد بصورة لا ترد
    // الخطوط: document.fonts.ready قد يعود قبل أن يطلب المتصفح الخط أصلًا (تبقى الأوجه unloaded)،
    // فتُطبع الحروف العربية بخط احتياطي بلا عربي على السيرفر. لذلك نحمّل كل وجه صراحة قبل الطباعة.
    const fonts = await page.evaluate(async (imageWaitMs) => {
      // وجه "Fallback" يعتمد على خط محلي (local()) مثل Arial، وغير متوفر على سيرفر Linux، وليس جزءًا من نص IBM Plex،
      // لذلك لا يُشترط تحميله. الشرط على أوجه الخط الفعلية فقط.
      const faces = Array.from(document.fonts).filter((face) => !face.family.endsWith("Fallback"));
      const loading = await Promise.allSettled(faces.map((face) => face.load()));
      await document.fonts.ready;
      const summary = {
        faces: faces.length,
        loaded: faces.filter((face) => face.status === "loaded").length,
        failed: loading.filter((result) => result.status === "rejected").length,
      };
      const settle = (img: HTMLImageElement) => {
        img.loading = "eager";
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          setTimeout(done, imageWaitMs);
        });
      };
      await Promise.all(Array.from(document.images, settle));
      return summary;
    }, IMAGE_WAIT_MS);
    stage("render:fonts", fonts);
    // بدون الخط العربي تُطبع الحروف بخط احتياطي لا يملك العربية على السيرفر، فلا نصدر ملفًا ناقصًا
    if (fonts.failed > 0 || fonts.loaded < fonts.faces) {
      throw new Error(`تعذر تحميل خطوط الصفحة قبل التوليد (${fonts.loaded}/${fonts.faces})`);
    }
    await page.evaluate(isolateDocument, selector);
    await page.addStyleTag({
      content: `
        @page { size: A4; }
        /* متغير --font-arabic في globals.css لا يُحل على الجذر، فيسقط النص إلى خط النظام.
           هنا نطبّق IBM Plex Sans Arabic المحمّل على المستند نفسه في الـPDF فقط. */
        .qp-document, .qp-document * { font-family: "IBM Plex Sans Arabic", sans-serif !important; }
        body::before, body::after { display: none !important; }
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          color-adjust: exact !important;
        }
        thead { display: table-header-group !important; }
        .qp-items tr,
        .qp-totals,
        .qp-summary,
        .qp-words,
        .qp-footer-grid,
        .qp-bank,
        .qp-terms,
        .qp-signature,
        .qp-custom-footer {
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
      `,
    });
    await page.emulateMediaType("screen");
    await page.evaluate(() => document.fonts.ready);
    stage("render:prepared");

    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: `${marginMm}mm`, right: `${marginMm}mm`, bottom: `${marginMm}mm`, left: `${marginMm}mm` },
    });
    stage("render:pdf", { bytes: pdf.length });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
