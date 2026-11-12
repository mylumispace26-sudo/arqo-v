// مولّد ملفات PDF حقيقية للاختبارات فقط (ليس جزءًا من التطبيق).
// يضمّن خط Arial الذي يحوي الحروف العربية، فيُختبر الاستخراج على نص PDF فعلي.
import { readFileSync } from "node:fs";
import { PDFDocument, rgb } from "pdf-lib";
import * as fontkitModule from "@pdf-lib/fontkit";

const fontkit = fontkitModule.default ?? fontkitModule;

// pages: مصفوفة صفحات. كل صفحة قائمة عناصر {text, x, y, size?}. y من أسفل الصفحة كما في PDF.
// الصفحة التي تحوي `image: true` ترسم مستطيلًا بلا نص لمحاكاة صفحة ممسوحة.
export async function buildPdf(pages) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync("C:/Windows/Fonts/arial.ttf"), { subset: true });
  for (const spec of pages) {
    const page = doc.addPage([595, 842]);
    if (spec.scanned) {
      page.drawRectangle({ x: 40, y: 100, width: 500, height: 600, color: rgb(0.85, 0.85, 0.85) });
      continue;
    }
    for (const item of spec.items ?? []) {
      page.drawText(item.text, { x: item.x, y: item.y, size: item.size ?? 11, font, color: rgb(0, 0, 0) });
    }
  }
  return new Uint8Array(await doc.save());
}

// جدول منتجات: أول صف رأس، ثم صفوف بيانات. يبدأ من الأعلى ويُقسَّم على الصفحات عند الامتلاء.
export function productTableItems(headers, rows, { startY = 780, columnX = [40, 180, 300, 400, 480], rowHeight = 22 } = {}) {
  const items = [];
  headers.forEach((text, index) => items.push({ text, x: columnX[index], y: startY }));
  rows.forEach((row, rowIndex) => {
    row.forEach((text, index) => {
      if (text === null || text === undefined || text === "") return;
      items.push({ text: String(text), x: columnX[index], y: startY - (rowIndex + 1) * rowHeight });
    });
  });
  return items;
}
