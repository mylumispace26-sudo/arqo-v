// طباعة النماذج (السند، المحضر، خطاب الضمان) داخل إطار مخفي مستقل.
// الإطار يحمل المستند وتنسيقه فقط، بدون تخطيط التطبيق، فتطبعه المتصفحات بالشكل نفسه
// (Edge وChrome وغيرهما)، ولا تُقص الصفحة ولا تظهر ترويسة التطبيق.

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

export function printTemplateFrame(sheetSelector: string) {
  const sheet = document.querySelector<HTMLElement>(sheetSelector);
  if (!sheet) return;

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title></title>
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

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.onload = () => {
    const target = frame.contentWindow;
    if (!target) return;
    target.focus();
    target.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
