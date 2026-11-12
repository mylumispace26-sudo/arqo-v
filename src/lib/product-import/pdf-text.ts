// قراءة طبقة النص من ملفات PDF مع الإحداثيات، وتجميعها في سطور وخلايا.
// الصفحات التي لا تحوي نصًا كافيًا تُعلَّم "ممسوحة" لتذهب إلى OCR، ولا تُخمَّن محتوياتها.
import { getDocumentProxy } from "unpdf";

export type TextCell = { x: number; endX: number; text: string };
export type TextLine = { y: number; cells: TextCell[]; text: string };
export type PdfPage = {
  pageNumber: number;
  width: number;
  height: number;
  lines: TextLine[];
  letterCount: number;
  isScanned: boolean;
};

export const MAX_PDF_PAGES = 300;
const LINE_Y_TOLERANCE = 2.5;
const CELL_GAP = 14;
const SPACE_GAP = 1.5;
const SCANNED_LETTER_THRESHOLD = 12;

type RawItem = { str: string; x: number; y: number; width: number };

// يجمّع الكلمات المتجاورة أفقيًا في خلية، ثم يفصل الخلايا عند فجوة عمودية واضحة.
export function groupItemsIntoLines(items: RawItem[]): TextLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ y: number; items: RawItem[] }> = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - item.y) <= LINE_Y_TOLERANCE) {
      row.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  return rows.map((row) => {
    const ordered = [...row.items].sort((a, b) => a.x - b.x);
    const cells: TextCell[] = [];
    for (const item of ordered) {
      const text = item.str;
      const endX = item.x + item.width;
      const current = cells[cells.length - 1];
      if (current) {
        const gap = item.x - current.endX;
        if (gap <= CELL_GAP) {
          current.text = `${current.text}${gap > SPACE_GAP ? " " : ""}${text}`;
          current.endX = Math.max(current.endX, endX);
          continue;
        }
      }
      cells.push({ x: item.x, endX, text });
    }
    const cleaned = cells
      .map((cell) => ({ ...cell, text: cell.text.replace(/\s+/g, " ").trim() }))
      .filter((cell) => cell.text.length > 0);
    return {
      y: row.y,
      cells: cleaned,
      text: cleaned.map((cell) => cell.text).join(" | "),
    };
  }).filter((line) => line.cells.length > 0);
}

export function countLetters(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

// يقرأ كل صفحات الملف. يرمي خطأ واضحًا إذا كان الملف غير قابل للقراءة أو تجاوز الحد.
export async function extractPdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  // pdf.js ينقل الذاكرة إلى العامل ويفصل المصفوفة الأصلية؛ نعمل على نسخة كي تبقى بايتات الملف صالحة للتخزين.
  const pdf = await getDocumentProxy(bytes.slice());
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`الملف يحوي ${pdf.numPages} صفحة. الحد الأقصى ${MAX_PDF_PAGES}.`);
    }
    const pages: PdfPage[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: RawItem[] = [];
      for (const raw of content.items) {
        if (!("str" in raw) || typeof raw.str !== "string") continue;
        if (!raw.str.trim()) continue;
        items.push({ str: raw.str, x: raw.transform[4], y: raw.transform[5], width: raw.width ?? 0 });
      }
      const lines = groupItemsIntoLines(items);
      const letterCount = countLetters(lines.map((line) => line.text).join(" "));
      pages.push({
        pageNumber,
        width: viewport.width,
        height: viewport.height,
        lines,
        letterCount,
        isScanned: letterCount < SCANNED_LETTER_THRESHOLD,
      });
    }
    return pages;
  } finally {
    await releaseDocument(pdf);
  }
}

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  // pdf.js ينقل الذاكرة إلى العامل ويفصل المصفوفة الأصلية؛ نعمل على نسخة كي تبقى بايتات الملف صالحة للتخزين.
  const pdf = await getDocumentProxy(bytes.slice());
  try {
    return pdf.numPages;
  } finally {
    await releaseDocument(pdf);
  }
}

// بعض إصدارات الغلاف لا تعرض destroy؛ نحرره إن وُجد ولا نفترض وجوده.
async function releaseDocument(pdf: object) {
  const releasable = pdf as { destroy?: () => Promise<void> | void };
  if (typeof releasable.destroy === "function") await releasable.destroy();
}
