export type SalesImportCustomer = {
  id: string;
  name: string;
  email: string | null;
  phone?: string | null;
  tax_number?: string | null;
  source_system?: string;
  source_customer_id?: string | null;
};

export type SalesImportProduct = {
  id: string;
  sku: string | null;
  barcode: string | null;
  name_ar: string;
  unit: string;
};

export type SalesInvoiceImportItem = {
  source_item_id: string;
  product_id: string;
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

export type SalesInvoiceImportPayment = {
  source_payment_id: string;
  payment_date: string;
  amount: string;
  currency_code: string;
  payment_method: string;
  source_raw: Record<string, string>;
};

export type SalesInvoiceImport = {
  source_invoice_id: string;
  invoice_number: string;
  source_status: string;
  issue_date: string;
  due_date: string;
  currency_code: string;
  customer_id: string;
  source_customer_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  customer_address: string;
  customer_tax_number: string;
  source_subtotal: string;
  source_discount_total: string;
  source_taxable_total: string;
  source_tax_total: string;
  source_grand_total: string;
  source_paid_total: string;
  source_document_url: string;
  source_updated_at: string;
  notes: string;
  items: SalesInvoiceImportItem[];
  payments: SalesInvoiceImportPayment[];
  source_raw: Record<string, string>;
  source_rows: number[];
  errors: string[];
  header_conflicts: string[];
};

const aliases = {
  source_invoice_id: [
    "source_invoice_id", "invoice id", "invoice_id", "id",
    "معرف الفاتورة", "معرف فاتورة دفترة", "رقم داخلي", "رقم داخلي للفاتورة",
  ],
  invoice_number: ["invoice number", "invoice_number", "رقم الفاتورة", "رقم فاتورة"],
  issue_date: ["issue date", "invoice date", "issue_date", "تاريخ الإصدار", "تاريخ الفاتورة", "تاريخ الاصدار"],
  due_date: ["due date", "due_date", "تاريخ الاستحقاق", "تاريخ الاستحقاق للفاتورة"],
  source_status: ["status", "invoice status", "source_status", "حالة الفاتورة", "الحالة"],
  currency_code: ["currency", "currency_code", "العملة", "رمز العملة"],
  customer_name: ["customer", "customer name", "customer_name", "اسم العميل", "العميل"],
  source_customer_id: [
    "source customer id", "customer id", "customer_id", "daftra customer id",
    "معرف العميل", "معرف عميل دفترة", "رقم العميل",
  ],
  customer_email: ["customer email", "customer_email", "بريد العميل", "البريد الإلكتروني للعميل"],
  customer_phone: ["customer phone", "customer_phone", "هاتف العميل", "رقم هاتف العميل", "رقم التواصل"],
  customer_address: ["customer address", "customer_address", "عنوان العميل"],
  customer_tax_number: ["customer tax number", "customer_tax_number", "الرقم الضريبي للعميل", "الرقم الضريبي"],
  source_subtotal: ["subtotal", "sub_total", "المجموع قبل الضريبة", "الإجمالي قبل الضريبة", "المجموع"],
  source_discount_total: ["discount total", "total discount", "discount_total", "إجمالي الخصم", "مجموع الخصم"],
  source_taxable_total: ["taxable total", "taxable_total", "المبلغ الخاضع للضريبة"],
  source_tax_total: ["tax", "tax total", "tax_total", "قيمة الضريبة", "إجمالي الضريبة"],
  source_grand_total: ["grand total", "total amount", "total", "grand_total", "الإجمالي شامل الضريبة", "الإجمالي النهائي", "إجمالي الفاتورة"],
  source_paid_total: ["paid", "paid amount", "amount paid", "paid_total", "المبلغ المدفوع", "المدفوع", "المبلغ المحصل"],
  source_document_url: ["document url", "pdf url", "attachment url", "رابط المستند", "رابط الفاتورة", "رابط pdf"],
  source_updated_at: ["updated at", "source updated at", "تاريخ التحديث"],
  notes: ["notes", "memo", "ملاحظات", "ملاحظات الفاتورة"],
  source_item_id: ["item id", "line id", "معرف البند"],
  item_name: ["item", "item name", "product", "product name", "اسم المنتج", "اسم البند", "المنتج"],
  item_sku: ["sku", "product sku", "رمز المنتج", "كود المنتج", "الباركود"],
  item_description: ["item description", "description", "وصف المنتج", "الوصف"],
  item_unit: ["unit", "وحدة القياس", "الوحدة"],
  item_quantity: ["quantity", "qty", "الكمية"],
  item_unit_price: ["unit price", "price", "سعر الوحدة", "السعر"],
  item_discount_value: ["item discount", "discount amount", "discount", "الخصم", "مبلغ الخصم"],
  item_discount_percent: ["discount percent", "discount percentage", "نسبة الخصم"],
  item_tax_rate: ["tax rate", "tax percent", "نسبة الضريبة", "معدل الضريبة"],
  payment_id: ["payment id", "source payment id", "معرف الدفعة"],
  payment_amount: ["payment amount", "payment", "مبلغ الدفعة", "قيمة الدفعة"],
  payment_date: ["payment date", "تاريخ الدفعة"],
  payment_method: ["payment method", "طريقة الدفع"],
} as const;

type Field = keyof typeof aliases;

export function parseSalesInvoiceRows(
  rows: unknown[][],
  customers: SalesImportCustomer[],
  products: SalesImportProduct[],
  defaultCurrency = "SAR",
  source: "daftra" | "other" = "daftra",
): SalesInvoiceImport[] {
  if (!rows.length) {
    throw new Error("يجب أن يحتوي الملف على صف عناوين وصف بيانات واحد على الأقل.");
  }
  const headers = rows[0].map(normalizeHeader);
  const columns = new Map<Field, number>();
  for (const field of Object.keys(aliases) as Field[]) {
    const index = headers.findIndex((header) =>
      aliases[field].some((alias) => header === normalizeHeader(alias)),
    );
    if (index >= 0) columns.set(field, index);
  }
  for (const field of ["source_invoice_id", "invoice_number", "issue_date", "customer_name", "source_grand_total"] as const) {
    if (!columns.has(field)) {
      throw new Error(`عمود مطلوب غير موجود: ${aliases[field][0]}.`);
    }
  }
  if (rows.length < 2) {
    throw new Error("يجب أن يحتوي الملف على صف عناوين وصف بيانات واحد على الأقل.");
  }

  const invoices = new Map<string, SalesInvoiceImport>();
  const dataRows = rows.slice(1, 10001);
  for (const [index, row] of dataRows.entries()) {
    if (!row.some((cell) => cellText(cell))) continue;
    const rowNumber = index + 2;
    const value = (field: Field) => {
      const column = columns.get(field);
      return column == null ? "" : cellText(row[column]);
    };
    const sourceId = value("source_invoice_id").trim();
    const invoiceNumber = value("invoice_number").trim();
    const key = sourceId || `__row_${rowNumber}`;
    let invoice = invoices.get(key);
    if (!invoice) {
      invoice = {
        source_invoice_id: sourceId,
        invoice_number: invoiceNumber,
        source_status: value("source_status").slice(0, 100),
        issue_date: normalizeDate(value("issue_date")),
        due_date: normalizeDate(value("due_date")),
        currency_code: (value("currency_code").trim() || defaultCurrency).toUpperCase(),
        customer_id: "",
        source_customer_id: value("source_customer_id").trim(),
        customer_name: value("customer_name").trim(),
        customer_email: value("customer_email").trim().toLowerCase(),
        customer_phone: value("customer_phone").trim(),
        customer_address: value("customer_address").trim(),
        customer_tax_number: value("customer_tax_number").trim(),
        source_subtotal: normalizeAmount(value("source_subtotal")) || "0",
        source_discount_total: normalizeAmount(value("source_discount_total")) || "0",
        source_taxable_total: normalizeAmount(value("source_taxable_total")) || "0",
        source_tax_total: normalizeAmount(value("source_tax_total")) || "0",
        source_grand_total: normalizeAmount(value("source_grand_total")),
        source_paid_total: normalizeAmount(value("source_paid_total") || "0"),
        source_document_url: value("source_document_url").trim(),
        source_updated_at: normalizeDateTime(value("source_updated_at")),
        notes: value("notes").trim().slice(0, 10000),
        items: [],
        payments: [],
        source_raw: {
          ...rowToRaw(headers, row),
          _source_customer_id: value("source_customer_id").trim(),
        },
        source_rows: [],
        errors: [],
        header_conflicts: [],
      };
      invoices.set(key, invoice);
    } else {
      invoice.header_conflicts.push(...consistentHeaderErrors(invoice, {
        invoiceNumber,
        customerName: value("customer_name").trim(),
        sourceCustomerId: value("source_customer_id").trim(),
        issueDate: normalizeDate(value("issue_date")),
        grandTotal: normalizeAmount(value("source_grand_total")),
      }));
    }
    invoice.source_rows.push(rowNumber);
    if (!sourceId) invoice.errors.push(`الصف ${rowNumber}: معرف الفاتورة الأصلي في المصدر مطلوب لمنع التكرار.`);
    if (!invoice.invoice_number) invoice.errors.push(`الصف ${rowNumber}: رقم الفاتورة مطلوب.`);
    if (!invoice.customer_name) invoice.errors.push(`الصف ${rowNumber}: اسم العميل مطلوب.`);
    if (invoice.source_customer_id.length > 180) {
      invoice.errors.push(`الصف ${rowNumber}: معرف العميل المصدر أطول من الحد المسموح.`);
    }
    if (!invoice.issue_date) invoice.errors.push(`الصف ${rowNumber}: تاريخ الإصدار غير صالح.`);
    if (value("due_date") && !invoice.due_date) invoice.errors.push(`الصف ${rowNumber}: تاريخ الاستحقاق غير صالح.`);
    if (!/^[A-Z]{3}$/.test(invoice.currency_code)) invoice.errors.push(`الصف ${rowNumber}: رمز العملة غير صالح.`);
    for (const [field, label] of [
      ["source_subtotal", "المجموع قبل الضريبة"],
      ["source_discount_total", "إجمالي الخصم"],
      ["source_taxable_total", "المبلغ الخاضع للضريبة"],
      ["source_tax_total", "قيمة الضريبة"],
      ["source_grand_total", "الإجمالي"],
      ["source_paid_total", "المبلغ المدفوع"],
    ] as const) {
      if (!isAmount(invoice[field])) invoice.errors.push(`الصف ${rowNumber}: ${label} غير صالح.`);
    }
    if (invoice.source_document_url && !isHttpsUrl(invoice.source_document_url)) {
      invoice.errors.push(`الصف ${rowNumber}: رابط المستند يجب أن يبدأ بـ HTTPS.`);
    }
    if (value("source_updated_at") && !invoice.source_updated_at) {
      invoice.errors.push(`الصف ${rowNumber}: تاريخ تحديث المصدر غير صالح.`);
    }

    if (!invoice.customer_id) {
      const linked = matchCustomer(invoice, customers, source);
      invoice.customer_id = linked?.id ?? "";
    }

    const itemName = value("item_name").trim();
    const itemSku = value("item_sku").trim();
    const quantity = normalizeAmount(value("item_quantity"));
    const unitPrice = normalizeAmount(value("item_unit_price"));
    const hasItem = Boolean(itemName || itemSku || quantity || unitPrice);
    if (hasItem) {
      const product = matchProduct(itemSku, itemName, products);
      const name = itemName || product?.name_ar || "";
      if (!name) invoice.errors.push(`الصف ${rowNumber}: اسم بند الفاتورة مطلوب.`);
      if (!isAmount(quantity) || Number(quantity) <= 0) {
        invoice.errors.push(`الصف ${rowNumber}: كمية البند غير صالحة.`);
      }
      if (!isAmount(unitPrice)) invoice.errors.push(`الصف ${rowNumber}: سعر الوحدة غير صالح.`);
      const discountPercent = normalizeAmount(value("item_discount_percent"));
      const discountRaw = normalizeAmount(value("item_discount_value"));
      const discountValue = discountPercent || discountRaw || "0";
      const discountType = discountPercent ? "percent" : "fixed";
      const taxRate = normalizeAmount(value("item_tax_rate") || "0");
      if (!isAmount(discountValue)) invoice.errors.push(`الصف ${rowNumber}: خصم البند غير صالح.`);
      if (!isAmount(taxRate) || Number(taxRate) > 100) {
        invoice.errors.push(`الصف ${rowNumber}: نسبة ضريبة البند غير صالحة.`);
      }
      invoice.items.push({
        source_item_id: value("source_item_id").trim(),
        product_id: product?.id ?? "",
        name,
        sku: itemSku || product?.sku || "",
        description: value("item_description").trim().slice(0, 2000),
        unit: value("item_unit").trim() || product?.unit || "قطعة",
        quantity,
        unit_price: unitPrice,
        discount_type: discountType,
        discount_value: discountValue,
        tax_rate: taxRate,
        source_raw: rowToRaw(headers, row),
      });
    }

    const paymentAmount = normalizeAmount(value("payment_amount"));
    if (paymentAmount && paymentAmount !== "0") {
      if (!isAmount(paymentAmount) || Number(paymentAmount) <= 0) {
        invoice.errors.push(`الصف ${rowNumber}: مبلغ الدفعة غير صالح.`);
      } else {
        invoice.payments.push({
          source_payment_id: value("payment_id").trim(),
          payment_date: normalizeDate(value("payment_date")),
          amount: paymentAmount,
          currency_code: invoice.currency_code,
          payment_method: value("payment_method").trim(),
          source_raw: rowToRaw(headers, row),
        });
        if (value("payment_date") && !invoice.payments.at(-1)?.payment_date) {
          invoice.errors.push(`الصف ${rowNumber}: تاريخ الدفعة غير صالح.`);
        }
      }
    }
  }

  const parsed = [...invoices.values()];
  if (!columns.has("source_paid_total")) {
    for (const invoice of parsed) {
      if (invoice.payments.length) {
        invoice.source_paid_total = invoice.payments
          .reduce((total, payment) => total + Number(payment.amount), 0)
          .toFixed(2);
      }
    }
  }
  if (!parsed.length) throw new Error("لم نعثر على صفوف فواتير قابلة للاستيراد.");
  if (parsed.length > 500) {
    throw new Error("الملف يتضمن أكثر من 500 فاتورة؛ قسّمه إلى ملفات أصغر.");
  }
  return parsed;
}

export function parseCsv(text: string): string[][] {
  const content = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && content[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("ملف CSV غير صالح: توجد علامة اقتباس غير مكتملة.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length && rows[0][0]?.startsWith("\uFEFF")) {
    rows[0][0] = rows[0][0].slice(1);
  }
  return rows;
}

function consistentHeaderErrors(
  invoice: SalesInvoiceImport,
  next: {
    invoiceNumber: string;
    customerName: string;
    sourceCustomerId: string;
    issueDate: string;
    grandTotal: string;
  },
) {
  const errors: string[] = [];
  if (next.invoiceNumber && next.invoiceNumber !== invoice.invoice_number) {
    errors.push(`رقم الفاتورة غير متطابق في الصفوف ${invoice.source_rows.join("، ")}.`);
  }
  if (next.customerName && next.customerName !== invoice.customer_name) {
    errors.push(`اسم العميل غير متطابق في الصفوف ${invoice.source_rows.join("، ")}.`);
  }
  if (next.sourceCustomerId !== invoice.source_customer_id) {
    errors.push(`معرف العميل المصدر غير متطابق في الصفوف ${invoice.source_rows.join("، ")}.`);
  }
  if (next.issueDate && next.issueDate !== invoice.issue_date) {
    errors.push(`تاريخ الإصدار غير متطابق في الصفوف ${invoice.source_rows.join("، ")}.`);
  }
  if (next.grandTotal && next.grandTotal !== invoice.source_grand_total) {
    errors.push(`إجمالي الفاتورة غير متطابق في الصفوف ${invoice.source_rows.join("، ")}.`);
  }
  return errors;
}

function matchCustomer(
  invoice: SalesInvoiceImport,
  customers: SalesImportCustomer[],
  source: "daftra" | "other",
) {
  if (invoice.source_customer_id) {
    const externalMatches = customers.filter((customer) =>
      customer.source_system === source &&
      customer.source_customer_id === invoice.source_customer_id,
    );
    if (externalMatches.length === 1) return externalMatches[0];
    if (externalMatches.length > 1) return undefined;
  }
  const matches = customers.filter((customer) =>
    Boolean(
      (invoice.customer_tax_number && customer.tax_number === invoice.customer_tax_number) ||
      (invoice.customer_email && customer.email?.trim().toLowerCase() === invoice.customer_email) ||
      (invoice.customer_phone && customer.phone?.trim() === invoice.customer_phone),
    ),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function matchProduct(
  sku: string,
  name: string,
  products: SalesImportProduct[],
) {
  if (sku) {
    const matches = products.filter(
      (product) =>
        product.sku?.toLowerCase() === sku.toLowerCase() ||
        product.barcode?.toLowerCase() === sku.toLowerCase(),
    );
    if (matches.length === 1) return matches[0];
  }
  const matches = products.filter(
    (product) => normalizeHeader(product.name_ar) === normalizeHeader(name),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function rowToRaw(headers: string[], row: unknown[]) {
  return Object.fromEntries(
    headers.slice(0, 100).map((header, index) => [
      header.slice(0, 100),
      cellText(row[index]).slice(0, 2000),
    ]),
  );
}

function normalizeHeader(value: unknown) {
  return cellText(value)
    .toLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[\s_-]+/g, "")
    .trim();
}

function cellText(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").trim();
}

function normalizeAmount(value: string) {
  const normalized = value
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".")
    .replace(/[^\d.-]/g, "");
  return normalized;
}

function normalizeDate(value: string) {
  const raw = value.trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return isValidDate(raw) ? raw : "";
  const slashDate = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slashDate) {
    const [, first, second, year] = slashDate;
    const day = first;
    const month = second;
    const result = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    return isValidDate(result) ? result : "";
  }
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? "" : new Date(timestamp).toISOString().slice(0, 10);
}

function normalizeDateTime(value: string) {
  if (!value) return "";
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
}

function isValidDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isAmount(value: string) {
  return /^\d{1,14}(?:\.\d{1,4})?$/.test(value);
}

function isHttpsUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
