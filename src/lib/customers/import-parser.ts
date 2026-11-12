export type CustomerImportRow = {
  name: string;
  customer_type: "individual" | "business";
  is_active: boolean;
  trade_name: string;
  email: string;
  phone: string;
  website: string;
  country: string;
  city: string;
  address: string;
  tax_number: string;
  commercial_registration: string;
  national_address: string;
  notes: string;
  tags: string[];
  source_customer_id: string;
  source_system: "daftra" | "other";
};

const aliases = {
  name: ["name", "customer", "customer name", "اسم العميل", "العميل"],
  customer_type: ["customer type", "type", "نوع العميل", "النوع"],
  is_active: ["status", "state", "الحالة", "حالة العميل"],
  trade_name: ["trade name", "company name", "الاسم التجاري"],
  email: ["email", "customer email", "البريد الإلكتروني", "البريد"],
  phone: ["phone", "mobile", "customer phone", "الهاتف", "رقم الهاتف", "الجوال"],
  website: ["website", "site", "الموقع الإلكتروني", "الموقع"],
  country: ["country", "الدولة"],
  city: ["city", "المدينة"],
  address: ["address", "العنوان", "العنوان التفصيلي"],
  tax_number: ["tax number", "vat number", "الرقم الضريبي"],
  commercial_registration: ["commercial registration", "cr number", "السجل التجاري", "رقم السجل التجاري"],
  national_address: ["national address", "العنوان الوطني"],
  notes: ["notes", "internal notes", "ملاحظات", "ملاحظات داخلية"],
  tags: ["tags", "labels", "وسوم", "الوسوم"],
  source_customer_id: ["customer id", "source customer id", "daftra customer id", "معرف العميل", "معرف عميل دفترة"],
} as const;

type Field = keyof typeof aliases;

export function parseCustomerRows(
  rows: unknown[][],
  sourceSystem: "daftra" | "other" = "daftra",
): CustomerImportRow[] {
  if (rows.length < 2) throw new Error("يجب أن يحتوي الملف على عناوين وصف بيانات واحد على الأقل.");
  const headers = rows[0].map(normalizeHeader);
  const columns = new Map<Field, number>();
  for (const field of Object.keys(aliases) as Field[]) {
    const column = headers.findIndex((header) =>
      aliases[field].some((alias) => header === normalizeHeader(alias)),
    );
    if (column >= 0) columns.set(field, column);
  }
  if (!columns.has("name")) throw new Error("عمود اسم العميل مطلوب.");

  const parsed: CustomerImportRow[] = [];
  for (const row of rows.slice(1)) {
    if (!row.some((cell) => text(cell))) continue;
    const value = (field: Field) => {
      const column = columns.get(field);
      return column == null ? "" : text(row[column]);
    };
    const rawType = normalizeHeader(value("customer_type"));
    const rawStatus = normalizeHeader(value("is_active"));
    const customer: CustomerImportRow = {
      name: value("name").trim(),
      customer_type: ["individual", "person", "فرد", "شخص"].includes(rawType)
        ? "individual"
        : "business",
      is_active: !["archived", "inactive", "مؤرشف", "غير نشط"].includes(rawStatus),
      trade_name: value("trade_name").trim(),
      email: value("email").trim().toLowerCase(),
      phone: value("phone").trim(),
      website: value("website").trim(),
      country: value("country").trim(),
      city: value("city").trim(),
      address: value("address").trim(),
      tax_number: value("tax_number").trim(),
      commercial_registration: value("commercial_registration").trim(),
      national_address: value("national_address").trim(),
      notes: value("notes").trim(),
      tags: value("tags").split(/[;,|،]/).map((tag) => tag.trim()).filter(Boolean),
      source_customer_id: value("source_customer_id").trim(),
      source_system: sourceSystem,
    };
    if (customer.name.length < 2 || customer.name.length > 180) {
      throw new Error("اسم العميل في أحد الصفوف مطلوب ويجب ألا يتجاوز 180 حرفًا.");
    }
    if (customer.email && (customer.email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))) {
      throw new Error(`البريد الإلكتروني للعميل «${customer.name}» غير صالح.`);
    }
    parsed.push(customer);
  }
  if (!parsed.length) throw new Error("لم نعثر على سجلات عملاء قابلة للاستيراد.");
  if (parsed.length > 500) throw new Error("الملف يتضمن أكثر من 500 عميل؛ قسّمه إلى ملفات أصغر.");
  return parsed;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeHeader(value: unknown) {
  return text(value)
    .toLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[\s_-]+/g, "")
    .trim();
}
