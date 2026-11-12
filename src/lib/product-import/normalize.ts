// تطبيع النصوص والأرقام لاستيراد المنتجات. لا تُخمّن هذه الدوال قيمة غير موجودة في المصدر:
// إذا تعذر فهم الرقم أو العملة تُرجع null، ويُضاف السبب إلى قائمة المراجعة.

const arabicIndicDigits = "٠١٢٣٤٥٦٧٨٩";
const easternArabicDigits = "۰۱۲۳۴۵۶۷۸۹";

// يحوّل الأرقام العربية-الهندية إلى لاتينية، ويستبدل الفاصل العشري العربي.
export function toLatinDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(arabicIndicDigits.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(easternArabicDigits.indexOf(digit)))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
}

// يفهم: 1,250.50 و 1.250,50 و 1 250.5 و ١٢٠٫٥٠ و SAR 120. يرفض ما لا يُفهم بثقة.
export function parseMoney(raw: string | null | undefined): number | null {
  if (!raw) return null;
  // نحذف الحروف والرموز والعملات، ونُبقي الأرقام والفواصل والنقاط والسالب.
  const text = toLatinDigits(raw).replace(/[^\d.,\s-]/g, "");
  const match = text.match(/-?\d[\d.,\s]*\d|-?\d/);
  if (!match) return null;
  let number = match[0].replace(/\s/g, "");
  const lastComma = number.lastIndexOf(",");
  const lastDot = number.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    // أيهما يأتي أخيرًا هو الفاصل العشري.
    if (lastComma > lastDot) number = number.replace(/\./g, "").replace(",", ".");
    else number = number.replace(/,/g, "");
  } else if (lastComma !== -1) {
    // فاصلة واحدة مع ثلاث خانات بعدها = آلاف، وإلا عشرية.
    const parts = number.split(",");
    if (parts.length === 2 && parts[1].length === 3) number = number.replace(",", "");
    else number = number.replace(/,/g, ".");
  } else if (lastDot !== -1) {
    const parts = number.split(".");
    if (parts.length > 2) number = number.replace(/\./g, "");
  }
  const value = Number(number);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 10000) / 10000;
}

const currencyAliases: Array<[RegExp, string]> = [
  [/\bSAR\b|ر\.?\s?س|ريال سعودي|sar/i, "SAR"],
  [/\bAED\b|درهم|dhs?/i, "AED"],
  [/\bUSD\b|\$|دولار/i, "USD"],
  [/\bEUR\b|€|يورو/i, "EUR"],
  [/\bKWD\b|دينار كويتي/i, "KWD"],
  [/\bBHD\b|دينار بحريني/i, "BHD"],
  [/\bQAR\b|ريال قطري/i, "QAR"],
  [/\bOMR\b|ريال عماني/i, "OMR"],
];

// العملة تُستخرج فقط إذا ظهرت في النص نفسه. لا تُستنتج من البلد أو اللغة.
export function detectCurrency(raw: string | null | undefined): string | null {
  if (!raw) return null;
  for (const [pattern, code] of currencyAliases) {
    if (pattern.test(raw)) return code;
  }
  return null;
}

// نسبة الضريبة من خانة مثل "15%" أو "ضريبة 15 %" أو "VAT 5%". "معفى" تعني 0 مع تسمية.
export function parseTax(raw: string | null | undefined): { rate: number | null; label: string | null } {
  if (!raw) return { rate: null, label: null };
  const text = toLatinDigits(raw).trim();
  if (/معفى|exempt|zero|صفر/i.test(text)) return { rate: 0, label: text.slice(0, 80) };
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (!match) return { rate: null, label: null };
  const rate = Number(match[1].replace(",", "."));
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return { rate: null, label: null };
  return { rate, label: text.slice(0, 80) };
}

// تطبيع الاسم للمقارنة فقط (لا يُستخدم للحفظ). يزيل التشكيل والمسافات الزائدة ويوحّد أشكال الحروف.
export function normalizeForMatch(value: string | null | undefined): string {
  if (!value) return "";
  return toLatinDigits(value)
    .normalize("NFKC")
    .replace(/[ً-ٰٟ]/g, "") // التشكيل
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ـ/g, "") // التطويل
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// الرمز أو الموديل: حروف وأرقام ورموز شائعة، بدون مسافات.
export function cleanCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = toLatinDigits(raw).trim().replace(/\s+/g, "");
  if (!code || code.length > 80) return null;
  if (!/[\p{L}\p{N}]/u.test(code)) return null;
  return code;
}

export function normalizeCodeKey(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}

export function clampText(raw: string | null | undefined, max: number): string | null {
  if (!raw) return null;
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

export function hasArabic(text: string): boolean {
  return /[؀-ۿ]/.test(text);
}

export function hasLatin(text: string): boolean {
  return /[A-Za-z]/.test(text);
}
