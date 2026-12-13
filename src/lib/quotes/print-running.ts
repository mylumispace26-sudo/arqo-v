// ترويسة وتذييل تتكرر في أعلى وأسفل كل صفحة عند طباعة عرض السعر (أو حفظه كـ PDF).
// تُكتب داخل هوامش الصفحة نفسها (@page margin boxes)، فلا تتداخل مع المحتوى.
// المتصفح يقرأ هذه المربعات من متغيرات CSS على الجذر، لذلك تُكتب القيم كنصوص CSS مُهرّبة.

export type QuotePrintRunningInput = {
  english: boolean;
  quoteNumber: string;
  companyName: string;
  phone?: string | null;
  address?: string | null;
};

// يهرّب النص ليصبح سلسلة CSS آمنة: لا يمكن لقيمة من بيانات الشركة أن تكسر الـ <style> أو تضيف قواعد.
export function cssString(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '"' || char === "\\" || char === "<" || char === ">" || char === "&" || code < 0x20) {
      out += `\\${code.toString(16)} `;
    } else {
      out += char;
    }
  }
  return `"${out}"`;
}

export function quotePrintRunningCss(input: QuotePrintRunningInput): string {
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const company = clean(input.companyName);
  const phone = clean(input.phone);
  const address = clean(input.address);
  const quote = clean(input.quoteNumber);

  const quoteLabel = input.english ? `Quotation No. ${quote}` : `عرض سعر رقم ${quote}`;
  const pageLabel = input.english ? 'counter(page) " of " counter(pages)' : '"صفحة " counter(page) " من " counter(pages)';
  const contactLabel = [phone && (input.english ? `Tel: ${phone}` : `هاتف: ${phone}`), address].filter(Boolean).join(" | ");

  return `@page quote-document {
  size: A4;
  margin: 24mm 12mm 22mm;
  @top-right { content: ${cssString(company)}; font-size: 9pt; font-weight: 700; color: #17251f; vertical-align: bottom; padding-bottom: 2mm; }
  @top-left { content: ${cssString(quoteLabel)}; font-size: 8pt; color: #69777e; vertical-align: bottom; padding-bottom: 2mm; }
  @bottom-center { content: ${pageLabel}; font-size: 8pt; color: #69777e; vertical-align: top; padding-top: 2mm; }
  @bottom-right { content: ${cssString(contactLabel)}; font-size: 7.5pt; color: #69777e; vertical-align: top; padding-top: 2mm; }
}`;
}
