export type PurchaseInvoiceImportItem = {
  source_item_id: string;
  name: string;
  sku: string;
  description: string;
  unit: string;
  quantity: string;
  unit_price: string;
  discount_type: "fixed" | "percent";
  discount_value: string;
  tax_rate: string;
  source_raw: Record<string, string>;
};

export type PurchaseInvoiceImport = {
  source_invoice_id: string;
  invoice_number: string;
  source_status: string;
  issue_date: string;
  due_date: string;
  currency_code: string;
  supplier_name: string;
  supplier_email: string;
  supplier_phone: string;
  supplier_tax_number: string;
  supplier_address: string;
  source_subtotal: string;
  source_discount_total: string;
  source_taxable_total: string;
  source_tax_total: string;
  source_grand_total: string;
  source_paid_total: string;
  notes: string;
  source_raw: Record<string, string>;
  items: PurchaseInvoiceImportItem[];
};

export type PurchaseImportIssue = {
  row: number;
  message: string;
};

export type PurchaseImportParseResult = {
  invoices: PurchaseInvoiceImport[];
  issues: PurchaseImportIssue[];
};

// كل صف يمثل بندًا من الفاتورة؛ بيانات الفاتورة تتكرر في كل صف وتُقرأ من أول صف لكل رقم مرجع.
const headerAliases = {
  source_invoice_id: ["invoice id", "معرف الفاتورة", "رقم المرجع"],
  invoice_number: ["invoice number", "رقم الفاتورة"],
  source_status: ["status", "الحالة"],
  issue_date: ["issue date", "invoice date", "تاريخ الفاتورة", "تاريخ الإصدار"],
  due_date: ["due date", "تاريخ الاستحقاق"],
  currency_code: ["currency", "العملة"],
  supplier_name: ["supplier name", "supplier", "المورد", "اسم المورد"],
  supplier_email: ["supplier email", "بريد المورد"],
  supplier_phone: ["supplier phone", "هاتف المورد"],
  supplier_tax_number: ["supplier tax number", "الرقم الضريبي للمورد"],
  supplier_address: ["supplier address", "عنوان المورد"],
  source_subtotal: ["subtotal", "قبل الضريبة", "المجموع الفرعي"],
  source_discount_total: ["discount total", "إجمالي الخصم"],
  source_taxable_total: ["taxable total", "الخاضع للضريبة"],
  source_tax_total: ["tax total", "الضريبة", "إجمالي الضريبة"],
  source_grand_total: ["grand total", "total", "الإجمالي", "الإجمالي النهائي"],
  source_paid_total: ["paid amount", "paid total", "المدفوع"],
  notes: ["notes", "ملاحظات"],
  item_name: ["item", "item name", "البند", "اسم البند", "اسم المنتج"],
  item_source_id: ["item id", "معرف البند"],
  item_sku: ["sku", "رمز المنتج"],
  item_description: ["description", "الوصف"],
  item_unit: ["unit", "الوحدة"],
  item_quantity: ["quantity", "الكمية"],
  item_unit_price: ["unit price", "سعر الوحدة", "سعر الشراء"],
  item_discount_value: ["discount", "الخصم"],
  item_tax_rate: ["tax rate", "نسبة الضريبة"],
} as const;

const requiredFields = [
  "source_invoice_id",
  "invoice_number",
  "supplier_name",
  "issue_date",
  "source_grand_total",
] as const;

const fieldLabels: Record<(typeof requiredFields)[number], string> = {
  source_invoice_id: "معرف الفاتورة",
  invoice_number: "رقم الفاتورة",
  supplier_name: "اسم المورد",
  issue_date: "تاريخ الفاتورة",
  source_grand_total: "الإجمالي",
};

type Field = keyof typeof headerAliases;

export function parsePurchaseInvoiceRows(rows: string[][]): PurchaseImportParseResult {
  if (rows.length < 2) {
    return { invoices: [], issues: [{ row: 1, message: "الملف لا يحتوي على بيانات." }] };
  }

  const headers = rows[0].map(normalizeHeader);
  const columns = {} as Record<Field, number>;
  for (const field of Object.keys(headerAliases) as Field[]) {
    columns[field] = headers.findIndex((header) =>
      (headerAliases[field] as readonly string[]).includes(header),
    );
  }

  const missing = requiredFields.filter((field) => columns[field] === -1);
  if (missing.length) {
    return {
      invoices: [],
      issues: [
        {
          row: 1,
          message: `أعمدة مطلوبة غير موجودة: ${missing.map((field) => fieldLabels[field]).join("، ")}`,
        },
      ],
    };
  }

  const invoices = new Map<string, PurchaseInvoiceImport>();
  const rejected = new Set<string>();
  const issues: PurchaseImportIssue[] = [];

  rows.slice(1).forEach((row, index) => {
    const rowNumber = index + 2;
    const cell = (field: Field) => (columns[field] === -1 ? "" : (row[columns[field]] ?? "").trim());
    const sourceInvoiceId = cell("source_invoice_id");

    if (!sourceInvoiceId) {
      issues.push({ row: rowNumber, message: "معرف الفاتورة الأصلي مفقود." });
      return;
    }
    if (rejected.has(sourceInvoiceId)) return;

    let invoice = invoices.get(sourceInvoiceId);
    if (!invoice) {
      const problem = invoiceProblem(cell);
      if (problem) {
        rejected.add(sourceInvoiceId);
        issues.push({ row: rowNumber, message: problem });
        return;
      }
      invoice = {
        source_invoice_id: sourceInvoiceId,
        invoice_number: cell("invoice_number"),
        source_status: cell("source_status"),
        issue_date: dateText(cell("issue_date")),
        due_date: cell("due_date") ? dateText(cell("due_date")) : "",
        currency_code: (cell("currency_code") || "SAR").toUpperCase(),
        supplier_name: cell("supplier_name"),
        supplier_email: cell("supplier_email"),
        supplier_phone: cell("supplier_phone"),
        supplier_tax_number: cell("supplier_tax_number"),
        supplier_address: cell("supplier_address"),
        source_subtotal: amountText(cell("source_subtotal")) || "0",
        source_discount_total: amountText(cell("source_discount_total")) || "0",
        source_taxable_total: amountText(cell("source_taxable_total")) || "0",
        source_tax_total: amountText(cell("source_tax_total")) || "0",
        source_grand_total: amountText(cell("source_grand_total")),
        source_paid_total: amountText(cell("source_paid_total")) || "0",
        notes: cell("notes"),
        source_raw: sourceRaw(headers, row),
        items: [],
      };
      invoices.set(sourceInvoiceId, invoice);
    }

    const itemName = cell("item_name");
    if (!itemName) return;

    const quantity = amountText(cell("item_quantity")) || "1";
    const unitPrice = amountText(cell("item_unit_price"));
    if (!unitPrice) {
      issues.push({ row: rowNumber, message: "سعر الوحدة مفقود أو غير صالح في البند." });
      return;
    }
    if (!Number(quantity)) {
      issues.push({ row: rowNumber, message: "كمية البند غير صالحة." });
      return;
    }

    invoice.items.push({
      source_item_id: cell("item_source_id"),
      name: itemName,
      sku: cell("item_sku"),
      description: cell("item_description"),
      unit: cell("item_unit") || "قطعة",
      quantity,
      unit_price: unitPrice,
      discount_type: "fixed",
      discount_value: amountText(cell("item_discount_value")) || "0",
      tax_rate: amountText(cell("item_tax_rate")) || "0",
      source_raw: sourceRaw(headers, row),
    });
  });

  for (const sourceInvoiceId of rejected) invoices.delete(sourceInvoiceId);

  return { invoices: [...invoices.values()], issues };
}

function invoiceProblem(cell: (field: Field) => string): string | null {
  if (!cell("invoice_number")) return "رقم الفاتورة مفقود.";
  if (!cell("supplier_name")) return "اسم المورد مفقود.";
  if (!dateText(cell("issue_date"))) return "تاريخ الفاتورة غير صالح.";
  if (cell("due_date") && !dateText(cell("due_date"))) return "تاريخ الاستحقاق غير صالح.";
  if (!amountText(cell("source_grand_total"))) return "إجمالي الفاتورة غير صالح.";
  const currency = (cell("currency_code") || "SAR").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return "رمز العملة غير صالح.";
  return null;
}

function sourceRaw(headers: string[], row: string[]) {
  return Object.fromEntries(headers.map((header, index) => [header || `column_${index + 1}`, row[index] ?? ""]));
}

function normalizeHeader(value: string) {
  return value.replace(/^﻿/, "").trim().toLowerCase();
}

// يحوّل الأرقام الهندية وفواصل الآلاف إلى صيغة رقمية، ويعيد نصًا فارغًا إذا لم تكن القيمة رقمًا صالحًا.
export function amountText(value: string) {
  const normalized = value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٬|,|\s/g, "")
    .replace(/٫/g, ".");
  return /^\d+(\.\d+)?$/.test(normalized) ? normalized : "";
}

// يقبل YYYY-MM-DD ويقبل DD/MM/YYYY كما تُصدّر ملفات دفترة، ويعيد نصًا فارغًا إذا كان التاريخ غير صالح.
export function dateText(value: string) {
  const trimmed = value.trim();
  let iso = trimmed;
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    iso = `${slash[3]}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
}
