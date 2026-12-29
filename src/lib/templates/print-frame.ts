// طباعة النماذج (السند، المحضر، خطاب الضمان) داخل إطار مخفي مستقل.
// الإطار يحمل المستند وتنسيقه فقط، بدون تخطيط التطبيق، فتطبعه المتصفحات بالشكل نفسه
// (Edge وChrome وغيرهما)، ولا تُقص الصفحة ولا تظهر ترويسة التطبيق.

import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

// قواعد التنسيق الخاصة بالنماذج فقط (تُنسخ من الصفحة الحالية)
const TEMPLATE_PREFIXES = [".receipt-", ".delivery-", ".warranty-", ".maintenance-", ".quote-", ".qp-"];

function matchesTemplate(selector: string) {
  return TEMPLATE_PREFIXES.some((prefix) => selector.includes(prefix));
}

// includePrintRules: قواعد @media print (تُطبع بها الصفحة). نسخة الأرشيف تُلتقط بقواعد الشاشة فقط،
// لأن قواعد الطباعة (إخفاء الصفحة وتثبيت المحتوى) تُفرغ الصورة الملتقطة.
function collectTemplateCss(includePrintRules: boolean): string {
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // ورقة من مصدر خارجي لا يمكن قراءتها
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && matchesTemplate(rule.selectorText)) {
        parts.push(rule.cssText);
      } else if (includePrintRules && rule instanceof CSSMediaRule && rule.conditionText.includes("print")) {
        for (const inner of Array.from(rule.cssRules)) {
          if (inner instanceof CSSStyleRule && matchesTemplate(inner.selectorText)) {
            parts.push(inner.cssText);
          }
        }
      }
    }
  }
  return parts.join("\n");
}

// إعداد الصفحة لكل نموذج: حجم الورقة (بالملّيمتر) والهامش نفسه من كل الجهات.
export type TemplatePage = {
  cssSize: string;
  widthMm: number;
  heightMm: number;
  margin: number;
};

// ورقة A4 عمودية: للمحاضر وخطابات الضمان.
export const A4_TEMPLATE_PAGE: TemplatePage = { cssSize: "A4 portrait", widthMm: 210, heightMm: 297, margin: 12 };
// ورقة A5 أفقية: سند القبض مصمم بارتفاع 148mm بالضبط.
export const A5_LANDSCAPE_TEMPLATE_PAGE: TemplatePage = { cssSize: "A5 landscape", widthMm: 210, heightMm: 148, margin: 0 };

// المستند الكامل كما يُطبع: نفس HTML لكل من الطباعة وإنشاء PDF للأرشيف.
function buildTemplateHtml(sheetSelector: string, page: TemplatePage, includePrintRules = true): string | null {
  const sheet = document.querySelector<HTMLElement>(sheetSelector);
  if (!sheet) return null;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>&#8203;</title>
<base href="${window.location.origin}/">
<style>
/* هامش الصفحة صفر (فيخلو الناتج من ترويسة المتصفح وتذييله)، والمسافة الداخلية تُكتب كحشوة للمستند نفسه */
@page { size: ${page.cssSize}; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; color: #111827; font-family: Tahoma, Arial, sans-serif; }
body { width: ${page.widthMm}mm; padding: ${page.margin}mm; }
/* إعادة الضبط نفسها التي يطبقها التطبيق (Tailwind)، وإلا تتجاوز الحشوات والحدود عرض الصفحة في الصورة */
*, *::before, *::after { box-sizing: border-box; }
table { border-collapse: collapse; border-spacing: 0; }
img { max-width: 100%; }
${collectTemplateCss(includePrintRules)}
</style>
</head>
<body>${sheet.outerHTML}</body>
</html>`;
}

function mountFrame(html: string, onLoad: (frame: HTMLIFrameElement) => void | Promise<void>, hidden: boolean) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  if (hidden) {
    // إطار خارج الشاشة بعرض A4 تقريبي حتى يُرسم المستند بالكامل قبل التقاطه
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;";
  } else {
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  }
  frame.onload = () => void onLoad(frame);
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

// تنزيل المستند كملف PDF مباشرة بنفس طريقة نسخة الأرشيف (المعاينة نفسها).
// يعيد رسالة الخطأ إن فشل الالتقاط، أو null عند النجاح.
export async function downloadTemplatePdf(
  sheetSelector: string,
  fileName: string,
  page: TemplatePage = A4_TEMPLATE_PAGE,
): Promise<string | null> {
  const blob = await captureTemplatePdf(sheetSelector, page, false);
  if (!blob) return "تعذر إنشاء ملف PDF للنموذج، حاول مرة أخرى.";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return null;
}

export function printTemplateFrame(sheetSelector: string, page: TemplatePage = A4_TEMPLATE_PAGE) {
  const html = buildTemplateHtml(sheetSelector, page);
  if (!html) return;

  mountFrame(
    html,
    (frame) => {
      const target = frame.contentWindow;
      if (!target) return;
      target.focus();
      target.print();
      window.setTimeout(() => frame.remove(), 60_000);
    },
    false,
  );
}

// دقة الالتقاط (بكسل لكل بكسل CSS)، تُستخدم لحساب حدود الصفحات وقص الصورة.
const CAPTURE_SCALE = 2;

// يجمع حدود العناصر (أطفال المستند وصفوف الجداول) بالبكسل داخل الصورة الملتقطة.
// القطع يحدث عند هذه الحدود فقط، فلا تُقطع صفحة الصف أو الكتلة في منتصفها.
function collectBreakPoints(root: HTMLElement, body: HTMLElement, pxPerCss: number) {
  const origin = body.getBoundingClientRect().top;
  const blocks = [root, ...Array.from(root.children) as HTMLElement[]];
  const rows = Array.from(root.querySelectorAll<HTMLElement>("tr"));
  const toPoint = (node: HTMLElement) => Math.round((node.getBoundingClientRect().bottom - origin) * pxPerCss);
  const visible = (node: HTMLElement) => node.getBoundingClientRect().height > 0;
  const points = new Set<number>();
  let contentBottom = 0;
  for (const node of blocks.filter(visible)) {
    const end = toPoint(node);
    points.add(end);
    contentBottom = Math.max(contentBottom, end);
  }
  const rowPoints = rows.filter(visible).map(toPoint).sort((a, b) => a - b);
  for (const end of rowPoints) points.add(end);
  return { points: [...points].sort((a, b) => a - b), rowPoints, contentBottom };
}

// إن انتهت الصفحة الأخيرة بالإجماليات وحدها (بلا أي صف من الجدول)، يُنقل آخر صف إليها
// حتى لا تبقى الإجماليات منفصلة عن البنود في صفحة مستقلة.
export function keepLastRowWithTotals(ends: number[], rowPoints: number[]): number[] {
  const result = [...ends];
  if (result.length < 2) return result;
  const last = result.length - 1;
  const lastStart = result[last - 1];
  if (rowPoints.some((point) => point > lastStart && point <= result[last])) return result;
  const segmentStart = last >= 2 ? result[last - 2] : 0;
  const candidates = rowPoints.filter((point) => point > segmentStart && point < lastStart);
  // القطع عند الصف قبل الأخير، فيبقى الأخير مع الإجماليات في الصفحة التالية.
  if (candidates.length < 2) return result;
  result[last - 1] = candidates[candidates.length - 2];
  return result;
}

// يحدد نهايات الصفحات: أكبر حد للكتل يقع داخل ارتفاع الصفحة، وإن لم يوجد (كتلة أطول من صفحة) يُقطع عند الارتفاع.
export function pageEnds(points: number[], contentBottom: number, pageHeightPx: number) {
  const ends: number[] = [];
  let top = 0;
  while (contentBottom - top > pageHeightPx) {
    const limit = top + pageHeightPx;
    let cut = 0;
    for (const point of points) {
      if (point > limit) break;
      if (point > top) cut = point;
    }
    if (cut <= top) cut = limit;
    ends.push(cut);
    top = cut;
  }
  ends.push(contentBottom);
  return ends;
}

// يبني ملف PDF متعدد الصفحات من الصورة الملتقطة بهامش ثابت في كل صفحة.
function buildPdfPages(
  canvas: HTMLCanvasElement,
  doc: Document,
  sheetSelector: string,
  page: TemplatePage,
  fitToPage: boolean,
) {
  const pdf = new jsPDF({
    orientation: page.widthMm > page.heightMm ? "landscape" : "portrait",
    unit: "mm",
    format: [page.widthMm, page.heightMm],
  });
  const contentWidth = page.widthMm - page.margin * 2;
  const context = canvas.getContext("2d");
  if (!context) return pdf;

  // الالتقاط يتم بنسبة CAPTURE_SCALE بكسل لكل بكسل CSS. نقص الصورة على عرض الجسم فقط (بدون الفراغ الجانبي للنافذة).
  const bodyRect = doc.body.getBoundingClientRect();
  const cropX = Math.max(0, Math.round(bodyRect.left * CAPTURE_SCALE));
  const cropWidth = Math.min(canvas.width - cropX, Math.round(bodyRect.width * CAPTURE_SCALE));
  if (fitToPage) {
    const cropHeight = Math.min(canvas.height, Math.round((rootBottom(doc, sheetSelector) + 1) * CAPTURE_SCALE));
    const availableWidth = page.widthMm - page.margin * 2;
    const availableHeight = page.heightMm - page.margin * 2;
    const scale = Math.min(availableWidth / cropWidth, availableHeight / cropHeight);
    const width = cropWidth * scale;
    const height = cropHeight * scale;
    const image = document.createElement("canvas");
    image.width = cropWidth;
    image.height = cropHeight;
    image.getContext("2d")?.drawImage(canvas, cropX, 0, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
    pdf.addImage(
      image.toDataURL("image/jpeg", 0.94),
      "JPEG",
      page.margin + (availableWidth - width) / 2,
      page.margin,
      width,
      height,
    );
    return pdf;
  }

  const root = doc.querySelector<HTMLElement>(sheetSelector) ?? doc.body;
  const { points, rowPoints, contentBottom } = collectBreakPoints(root, doc.body, CAPTURE_SCALE);
  const pageHeightPx = Math.floor((cropWidth * (page.heightMm - page.margin * 2)) / contentWidth);
  const ends = keepLastRowWithTotals(
    pageEnds(points, Math.min(contentBottom || canvas.height, canvas.height), pageHeightPx),
    rowPoints,
  );

  let start = 0;
  ends.forEach((end, index) => {
    const rows = end - start;
    const slice = document.createElement("canvas");
    slice.width = cropWidth;
    slice.height = rows;
    slice.getContext("2d")?.drawImage(canvas, cropX, start, cropWidth, rows, 0, 0, cropWidth, rows);
    if (index > 0) pdf.addPage();
    const height = (rows * contentWidth) / cropWidth;
    pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", page.margin, page.margin, contentWidth, height);
    start = end;
  });
  return pdf;
}

function rootBottom(doc: Document, sheetSelector: string) {
  const node = doc.querySelector<HTMLElement>(sheetSelector) ?? doc.body;
  return node.getBoundingClientRect().bottom - doc.body.getBoundingClientRect().top;
}

// ينشئ ملف PDF من المستند نفسه (بدون ترويسة المتصفح)، لحفظه في أرشيف النماذج.
// الصورة تُقسَّم على عدة صفحات A4 عند الحاجة.
// الألوان الحديثة مثل color-mix تُعاد من المتصفح بصيغة color(srgb ...)، وhtml2canvas لا يفهمها فيفشل الالتقاط.
// نحوّلها إلى rgb/rgba قبل الالتقاط، ولا تتأثر الطباعة لأنها تحدث داخل الإطار المعزول فقط.
const COLOR_PROPERTIES = [
  "color",
  "background-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "text-decoration-color",
  "column-rule-color",
  "fill",
  "stroke",
  "box-shadow",
  "text-shadow",
];
const CAPTURE_PROPERTIES = [
  "background-color",
  "background-image",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
];
const SRGB_COLOR = /color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+%?))?\)/gi;

export function srgbColorsToRgb(value: string): string {
  return value.replace(SRGB_COLOR, (_match, r: string, g: string, b: string, a?: string) => {
    const channel = (n: string) => Math.round(Math.min(1, Math.max(0, Number(n))) * 255);
    const rgb = `${channel(r)}, ${channel(g)}, ${channel(b)}`;
    if (a === undefined) return `rgb(${rgb})`;
    const alpha = a.endsWith("%") ? Number(a.slice(0, -1)) / 100 : Number(a);
    return `rgba(${rgb}, ${Math.min(1, Math.max(0, alpha))})`;
  });
}

function freezeStylesForCapture(doc: Document) {
  const view = doc.defaultView;
  if (!view) return;
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>("*"))) {
    const computed = view.getComputedStyle(element);
    for (const property of CAPTURE_PROPERTIES) {
      const value = computed.getPropertyValue(property);
      if (value) element.style.setProperty(property, value, "important");
    }
    for (const property of COLOR_PROPERTIES) {
      const value = computed.getPropertyValue(property);
      if (value.includes("color(")) element.style.setProperty(property, srgbColorsToRgb(value), "important");
    }
  }
}

async function waitForImages(doc: Document) {
  const images = Array.from(doc.images);
  await Promise.all(
    images.map((image) => image.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        })),
  );
}

export function captureTemplatePdf(
  sheetSelector: string,
  page: TemplatePage = A4_TEMPLATE_PAGE,
  includePrintRules = true,
  fitToPage = false,
): Promise<Blob | null> {
  const html = buildTemplateHtml(sheetSelector, page, includePrintRules);
  if (!html) return Promise.resolve(null);

  return new Promise((resolve) => {
    mountFrame(
      html,
      async (frame) => {
        try {
          const doc = frame.contentDocument;
          if (!doc?.body) return resolve(null);
          await doc.fonts?.ready;
          await waitForImages(doc);
          freezeStylesForCapture(doc);
          const canvas = await html2canvas(doc.body, {
            scale: CAPTURE_SCALE,
            backgroundColor: "#ffffff",
            useCORS: true,
            windowWidth: 794,
          });
          const pdf = buildPdfPages(canvas, doc, sheetSelector, page, fitToPage);
          resolve(pdf.output("blob"));
        } catch {
          resolve(null);
        } finally {
          frame.remove();
        }
      },
      true,
    );
  });
}
