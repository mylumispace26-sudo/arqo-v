// تحويل المبلغ إلى كلمات للمستند. مدعوم حاليًا للريال السعودي والهللة فقط؛
// للعملات الأخرى يُرجع null فيعرض المستند الرقم دون كلمات بدلًا من صياغة غير دقيقة.

const arOnes = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const arTens = ["", "عشرة", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const arHundreds = ["", "مائة", "مئتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

const enOnes = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const enTeens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const enTens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function amountInWords(amount: string, locale: "ar" | "en", currencyCode: string) {
  if (currencyCode !== "SAR") return null;
  const [wholeText, fractionText = ""] = amount.split(".");
  const whole = Number(wholeText);
  const halalas = Number(fractionText.padEnd(2, "0").slice(0, 2));
  if (!Number.isSafeInteger(whole) || whole > 999_999_999_999) return null;

  return locale === "ar" ? arabicPhrase(whole, halalas) : englishPhrase(whole, halalas);
}

function arabicPhrase(whole: number, halalas: number) {
  const riyals = whole === 0 ? "صفر" : arabicNumber(whole);
  // الهللة مؤنثة، فأرقام الآحاد تُكتب بصيغة التأنيث (خمس هللة، لا خمسة هللة).
  const halalaPart = halalas ? ` و${arabicFeminineSmall(halalas) ?? arabicBelowThousand(halalas)} هللة` : "";
  return `${riyals} ريال سعودي${halalaPart} فقط لا غير`;
}

const arFeminineOnes = ["", "واحدة", "اثنتان", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثماني", "تسع", "عشر"];

// يعيد صيغة التأنيث للأعداد من 1 إلى 10، وغير ذلك null لتُستخدم الصيغة العامة.
function arabicFeminineSmall(value: number) {
  return value >= 1 && value <= 10 ? arFeminineOnes[value] : null;
}

function arabicNumber(value: number) {
  const scales = [
    { size: 1_000_000_000, one: "مليار", two: "ملياران", few: "مليارات", many: "مليار" },
    { size: 1_000_000, one: "مليون", two: "مليونان", few: "ملايين", many: "مليون" },
    { size: 1_000, one: "ألف", two: "ألفان", few: "آلاف", many: "ألف" },
  ];
  const parts: string[] = [];
  let rest = value;
  for (const scale of scales) {
    const count = Math.floor(rest / scale.size);
    rest %= scale.size;
    if (!count) continue;
    if (count === 1) parts.push(scale.one);
    else if (count === 2) parts.push(scale.two);
    else if (count <= 10) parts.push(`${arabicBelowThousand(count)} ${scale.few}`);
    else parts.push(`${arabicBelowThousand(count)} ${scale.many}`);
  }
  if (rest) parts.push(arabicBelowThousand(rest));
  return parts.reduce((text, part) => (text ? `${text} و${part}` : part), "");
}

function arabicBelowThousand(value: number) {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(arHundreds[hundreds]);
  if (rest) parts.push(arabicBelowHundred(rest));
  return parts.reduce((text, part) => (text ? `${text} و${part}` : part), "");
}

function arabicBelowHundred(value: number) {
  if (value < 10) return arOnes[value];
  if (value === 10) return "عشرة";
  if (value < 20) {
    if (value === 11) return "أحد عشر";
    if (value === 12) return "اثنا عشر";
    return `${arOnes[value - 10]} عشر`;
  }
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return ones ? `${arOnes[ones]} و${arTens[tens]}` : arTens[tens];
}

function englishPhrase(whole: number, halalas: number) {
  const riyals = whole === 0 ? "zero" : englishNumber(whole);
  const halalaPart = halalas ? ` and ${englishBelowThousand(halalas) || "zero"} halalas` : "";
  return `${capitalize(riyals)} Saudi riyals${halalaPart} only`;
}

function englishNumber(value: number) {
  const scales = [
    { size: 1_000_000_000, name: "billion" },
    { size: 1_000_000, name: "million" },
    { size: 1_000, name: "thousand" },
  ];
  const parts: string[] = [];
  let rest = value;
  for (const scale of scales) {
    const count = Math.floor(rest / scale.size);
    rest %= scale.size;
    if (count) parts.push(`${englishBelowThousand(count)} ${scale.name}`);
  }
  if (rest) parts.push(englishBelowThousand(rest));
  return parts.join(" ");
}

function englishBelowThousand(value: number) {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${enOnes[hundreds]} hundred`);
  if (rest) parts.push(englishBelowHundred(rest));
  return parts.join(" and ");
}

function englishBelowHundred(value: number) {
  if (value < 10) return enOnes[value];
  if (value < 20) return enTeens[value - 10];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return ones ? `${enTens[tens]}-${enOnes[ones]}` : enTens[tens];
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
