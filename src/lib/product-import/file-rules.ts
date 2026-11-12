// قواعد رفع ملفات PDF للاستيراد: الامتداد والحجم وتوقيع الملف. الملف لا يُنفَّذ ولا يُفتح خارج قراءة النص والصور.
import { clampText } from "./normalize.ts";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_JOB = 20;
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function sanitizeFileName(name: string): string {
  // نحتفظ بالاسم للعرض فقط، ونزيل المسارات وأحرف التحكم.
  const base = name.split(/[\\/]/).pop() ?? name;
  return clampText(base.replace(/[\u0000-\u001f\u007f]/g, ""), 255) ?? "ملف.pdf";
}

export function validatePdfUpload(input: { name: string; size: number; bytes: Uint8Array }): string | null {
  if (!/\.pdf$/i.test(input.name.trim())) {
    return "الملف يجب أن يكون بصيغة PDF.";
  }
  if (input.size <= 0 || input.bytes.byteLength === 0) {
    return "الملف فارغ.";
  }
  if (input.size > MAX_PDF_BYTES || input.bytes.byteLength > MAX_PDF_BYTES) {
    return "حجم الملف يتجاوز 25 ميغابايت.";
  }
  const signatureOk = PDF_SIGNATURE.every((byte, index) => input.bytes[index] === byte);
  if (!signatureOk) {
    return "الملف لا يبدو PDF صالحًا (توقيع الملف غير صحيح).";
  }
  return null;
}
