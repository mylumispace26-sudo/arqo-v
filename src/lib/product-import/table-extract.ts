// استخراج صفوف المنتجات من الجداول في صفحات PDF.
// الرأس يُكتشف بكلمات مفتاحية عربية وإنجليزية، ويُربط كل عمود بحقل. الصفحات التالية بلا رأس تستخدم أعمدة الصفحة السابقة.
// أي خانة غير واضحة تبقى فارغة وتُضاف إلى قائمة المراجعة، ولا تُملأ بتخمين.
import { type PdfPage, type TextCell, type TextLine } from "./pdf-text.ts";
import {
  cleanCode,
  clampText,
  detectCurrency,
  hasArabic,
  normalizeForMatch,
  parseMoney,
  parseTax,
} from "./normalize.ts";

export type ProductField =
  | "name_ar"
  | "name_en"
  | "sku"
  | "model"
  | "barcode"
  | "description"
  | "category_name"
  | "manufacturer"
  | "supplier_name"
  | "purchase_price"
  | "sale_price"
  | "currency_code"
  | "tax"
  | "unit"
  | "quantity"
  | "specs"
  | "dimensions"
  | "weight"
  | "warranty";

export type FieldSource = { page: number; row_index: number; text: string };

export type ExtractedItem = {
  page_number: number;
  row_index: number;
  name_ar: string | null;
  name_en: string | null;
  sku: string | null;
  model: string | null;
  barcode: string | null;
  description: string | null;
  category_name: string | null;
  manufacturer: string | null;
  supplier_name: string | null;
  purchase_price: number | null;
  sale_price: number | null;
  currency_code: string | null;
  tax_rate: number | null;
  tax_label: string | null;
  unit: string | null;
  quantity: number | null;
  specs: string | null;
  dimensions: string | null;
  weight: string | null;
  warranty: string | null;
  field_sources: Partial<Record<string, FieldSource>>;
  confidence: number;
  review_reasons: string[];
};

// ترتيب القواعد مهم: الأكثر تحديدًا أولًا (سعر الشراء قبل السعر).
const headerRules: Array<[RegExp, ProductField | "name"]> = [
  [/سعر الشراء|تكلفه|تكلفة|cost|purchase/, "purchase_price"],
  [/سعر البيع|السعر|price|sale/, "sale_price"],
  [/باركود|barcode|\bean\b|gtin/, "barcode"],
  [/موديل|model|طراز/, "model"],
  [/\bsku\b|رمز|كود|\bcode\b|part no|item no|رقم الصنف/, "sku"],
  [/عمله|currency/, "currency_code"],
  [/ضريب|\bvat\b|\btax\b/, "tax"],
  [/وحده|unit|\buom\b/, "unit"],
  [/كميه|qty|quantity/, "quantity"],
  [/مواصف|specs?|specification/, "specs"],
  [/ابعاد|dimension/, "dimensions"],
  [/وزن|weight/, "weight"],
  [/ضمان|warranty/, "warranty"],
  [/تصنيف|فئه|category|group/, "category_name"],
  [/مصنع|manufactur|brand|ماركه|علامه/, "manufacturer"],
  [/مورد|supplier|vendor/, "supplier_name"],
  [/وصف|description|details|تفاصيل/, "description"],
  [/اسم|منتج|صنف|product|item|name|title/, "name"],
];

export function classifyHeader(text: string): ProductField | null {
  const normalized = normalizeForMatch(text);
  if (!normalized || normalized.length > 60) return null;
  for (const [pattern, field] of headerRules) {
    if (pattern.test(normalized)) {
      if (field === "name") return hasArabic(text) ? "name_ar" : "name_en";
      return field;
    }
  }
  return null;
}

type ColumnMap = Array<{ field: ProductField; center: number; halfWidth: number }>;

function cellCenter(cell: TextCell): number {
  return (cell.x + cell.endX) / 2;
}

// هل هذا السطر رأس جدول؟ يشترط حقلين مختلفين على الأقل، أحدهما اسم أو سعر أو رمز.
function headerColumns(line: TextLine): ColumnMap | null {
  const columns: ColumnMap = [];
  const seen = new Set<ProductField>();
  for (const cell of line.cells) {
    const field = classifyHeader(cell.text);
    if (!field || seen.has(field)) continue;
    seen.add(field);
    columns.push({ field, center: cellCenter(cell), halfWidth: Math.max((cell.endX - cell.x) / 2, 20) });
  }
  const hasKey = seen.has("name_ar") || seen.has("name_en") || seen.has("sale_price") || seen.has("sku") || seen.has("model");
  return columns.length >= 2 && hasKey ? columns : null;
}

// يربط كل خلية بأقرب عمود. إن كانت بعيدة عن كل الأعمدة تُهمل ولا تُنسب إلى حقل.
function mapCells(line: TextLine, columns: ColumnMap): Map<ProductField, string[]> {
  const values = new Map<ProductField, string[]>();
  for (const cell of line.cells) {
    const center = cellCenter(cell);
    let best: ColumnMap[number] | null = null;
    let bestDistance = Infinity;
    for (const column of columns) {
      const distance = Math.abs(center - column.center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = column;
      }
    }
    if (!best || bestDistance > best.halfWidth + 40) continue;
    const list = values.get(best.field) ?? [];
    list.push(cell.text);
    values.set(best.field, list);
  }
  return values;
}

const nonItemLine = /^(الاجمالي|المجموع|الإجمالي|subtotal|total|grand total|page|صفحه|الصفحة)\b/i;

function pick(values: Map<ProductField, string[]>, field: ProductField): string | null {
  const list = values.get(field);
  return list && list.length ? list.join(" ") : null;
}

function scoreConfidence(item: Omit<ExtractedItem, "confidence" | "review_reasons" | "field_sources">): number {
  let score = 0.2;
  if (item.name_ar || item.name_en) score += 0.25;
  if (item.sale_price !== null) score += 0.2;
  if (item.sku || item.model) score += 0.15;
  if (item.purchase_price !== null) score += 0.1;
  if (item.tax_rate !== null) score += 0.1;
  return Math.min(0.95, Math.round(score * 1000) / 1000);
}

export function extractItemsFromPages(pages: PdfPage[]): ExtractedItem[] {
  const items: ExtractedItem[] = [];
  let columns: ColumnMap | null = null;
  let previous: ExtractedItem | null = null;

  for (const page of pages) {
    if (page.isScanned) {
      // لا نستخرج من صفحة بلا نص؛ تُعالَج بالـ OCR.
      continue;
    }
    page.lines.forEach((line, rowIndex) => {
      const header = headerColumns(line);
      if (header) {
        columns = header;
        previous = null;
        return;
      }
      if (!columns) return;
      if (nonItemLine.test(normalizeForMatch(line.text))) {
        previous = null;
        return;
      }

      const values = mapCells(line, columns);
      // اللغة تحدد الحقل: الاسم العربي يذهب إلى name_ar حتى لو كان تحت عمود إنجليزي والعكس.
      const rawNameAr = pick(values, "name_ar");
      const rawNameEn = pick(values, "name_en");
      const nameAr = [rawNameAr, rawNameEn].filter((text): text is string => Boolean(text) && hasArabic(text as string)).join(" ") || null;
      const nameEn = [rawNameAr, rawNameEn].filter((text): text is string => Boolean(text) && !hasArabic(text as string)).join(" ") || null;
      const sku = cleanCode(pick(values, "sku"));
      const model = cleanCode(pick(values, "model"));
      const salePriceText = pick(values, "sale_price");
      const hasKeyField = Boolean(nameAr || nameEn || sku || model || salePriceText);

      if (!hasKeyField) {
        // سطر إضافي لوصف المنتج السابق (متعدد الأسطر)، لا سطر منتج جديد.
        const extra = clampText([...values.values()].flat().join(" "), 2000);
        if (previous && extra) {
          const prev: ExtractedItem = previous;
          prev.description = clampText(`${prev.description ?? ""} ${extra}`, 2000);
          prev.field_sources.description = {
            page: page.pageNumber,
            row_index: rowIndex,
            text: extra,
          };
        }
        return;
      }

      const purchaseText = pick(values, "purchase_price");
      const currencyColumn = pick(values, "currency_code");
      const taxText = pick(values, "tax");
      const quantityText = pick(values, "quantity");
      const tax = parseTax(taxText);
      const salePrice = parseMoney(salePriceText);
      const purchasePrice = parseMoney(purchaseText);
      const currency = detectCurrency(currencyColumn) ?? detectCurrency(salePriceText);

      const base = {
        page_number: page.pageNumber,
        row_index: rowIndex,
        name_ar: clampText(nameAr, 180),
        name_en: clampText(nameEn, 180),
        sku,
        model,
        barcode: cleanCode(pick(values, "barcode")),
        description: clampText(pick(values, "description"), 2000),
        category_name: clampText(pick(values, "category_name"), 120),
        manufacturer: clampText(pick(values, "manufacturer"), 120),
        supplier_name: clampText(pick(values, "supplier_name"), 120),
        purchase_price: purchasePrice,
        sale_price: salePrice,
        currency_code: currency,
        tax_rate: tax.rate,
        tax_label: tax.label,
        unit: clampText(pick(values, "unit"), 40),
        quantity: parseMoney(quantityText),
        specs: clampText(pick(values, "specs"), 4000),
        dimensions: clampText(pick(values, "dimensions"), 200),
        weight: clampText(pick(values, "weight"), 200),
        warranty: clampText(pick(values, "warranty"), 200),
      };

      const reasons: string[] = [];
      if (!base.name_ar && !base.name_en) reasons.push("لا يوجد اسم منتج");
      if (salePrice === null) {
        reasons.push(salePriceText ? `تعذر قراءة سعر البيع: "${salePriceText}"` : "لا يوجد سعر بيع في المصدر");
      }
      if (purchaseText && purchasePrice === null) reasons.push(`تعذر قراءة سعر الشراء: "${purchaseText}"`);
      if (!base.sku && !base.model) reasons.push("لا يوجد رمز أو موديل");
      if (salePrice !== null && !currency) reasons.push("العملة غير مذكورة في المصدر");
      if (taxText && tax.rate === null) reasons.push(`تعذر قراءة الضريبة: "${taxText}"`);

      const fieldSources: ExtractedItem["field_sources"] = {};
      for (const [field, list] of values) {
        fieldSources[field] = { page: page.pageNumber, row_index: rowIndex, text: list.join(" ") };
      }

      const item: ExtractedItem = {
        ...base,
        field_sources: fieldSources,
        confidence: scoreConfidence(base),
        review_reasons: reasons,
      };
      items.push(item);
      previous = item;
    });
  }
  return items;
}
