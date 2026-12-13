// طباعة النماذج (السند، المحضر، خطاب الضمان) داخل إطار مخفي مستقل.
// الإطار يحمل المستند وتنسيقه فقط، بدون تخطيط التطبيق، فتطبعه المتصفحات بالشكل نفسه
// (Edge وChrome وغيرهما)، ولا تُقص الصفحة ولا تظهر ترويسة التطبيق.

import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

// قواعد التنسيق الخاصة بالنماذج فقط (تُنسخ من الصفحة الحالية)
const TEMPLATE_PREFIXES = [".receipt-", ".delivery-", ".warranty-", ".quote-", ".qp-"];

function matchesTemplate(selector: string) {
  return TEMPLATE_PREFIXES.some((prefix) => selector.includes(prefix));
}

function collectTemplateCss(): string {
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
      } else if (rule instanceof CSSMediaRule && rule.conditionText.includes("print")) {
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

// المستند الكامل كما يُطبع: نفس HTML لكل من الطباعة وإنشاء PDF للأرشيف.
function buildTemplateHtml(sheetSelector: string): string | null {
  const sheet = document.querySelector<HTMLElement>(sheetSelector);
  if (!sheet) return null;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>&#8203;</title>
<base href="${window.location.origin}/">
<style>
@page { size: A4; margin: 12mm; }
html, body { margin: 0; padding: 0; background: #fff; color: #111827; font-family: Tahoma, Arial, sans-serif; }
body { width: 186mm; }
${collectTemplateCss()}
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

export function printTemplateFrame(sheetSelector: string) {
  const html = buildTemplateHtml(sheetSelector);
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

// ينشئ ملف PDF من المستند نفسه (بدون ترويسة المتصفح)، لحفظه في أرشيف النماذج.
// الصورة تُقسَّم على عدة صفحات A4 عند الحاجة.
export function captureTemplatePdf(sheetSelector: string): Promise<Blob | null> {
  const html = buildTemplateHtml(sheetSelector);
  if (!html) return Promise.resolve(null);

  return new Promise((resolve) => {
    mountFrame(
      html,
      async (frame) => {
        try {
          const doc = frame.contentDocument;
          if (!doc?.body) return resolve(null);
          await doc.fonts?.ready;
          const canvas = await html2canvas(doc.body, {
            scale: 2,
            backgroundColor: "#ffffff",
            useCORS: true,
            windowWidth: 794,
          });
          // تُقسَّم الصورة على عدة صفحات A4 حسب الارتفاع، فلا تُصغَّر المستندات الطويلة.
          const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
          const margin = 12;
          const contentWidth = 210 - margin * 2;
          const contentHeight = 297 - margin * 2;
          const sliceHeight = Math.floor((canvas.width * contentHeight) / contentWidth);
          const context = canvas.getContext("2d");
          if (!context) return resolve(null);
          for (let top = 0; top < canvas.height; top += sliceHeight) {
            const rows = Math.min(sliceHeight, canvas.height - top);
            const slice = document.createElement("canvas");
            slice.width = canvas.width;
            slice.height = rows;
            slice.getContext("2d")?.drawImage(canvas, 0, top, canvas.width, rows, 0, 0, canvas.width, rows);
            if (top > 0) pdf.addPage();
            const height = (rows * contentWidth) / canvas.width;
            pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", margin, margin, contentWidth, height);
          }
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
