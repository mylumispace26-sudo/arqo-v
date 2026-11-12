export type CustomerFormInput = {
  name: string;
  customer_type: "individual" | "business";
  is_active: boolean;
  trade_name: string;
  email: string;
  phone: string;
  contact_person: string;
  website: string;
  country: string;
  city: string;
  address: string;
  tax_number: string;
  commercial_registration: string;
  national_address: string;
  notes: string;
  tags: string;
};

export type CustomerValidationResult =
  | { ok: true; value: Omit<CustomerFormInput, "tags"> & { tags: string[] } }
  | { ok: false; errors: Partial<Record<keyof CustomerFormInput, string>> };

// الاسم هو الحقل الوحيد المطلوب؛ الهاتف والمسؤول والعنوان اختيارية.
export function validateCustomerInput(
  input: CustomerFormInput,
): CustomerValidationResult {
  const errors: Partial<Record<keyof CustomerFormInput, string>> = {};
  const value = {
    name: input.name.trim(),
    customer_type: input.customer_type,
    is_active: input.is_active,
    trade_name: input.trade_name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    contact_person: (input.contact_person ?? "").trim(),
    website: input.website.trim(),
    country: input.country.trim(),
    city: input.city.trim(),
    address: input.address.trim(),
    tax_number: input.tax_number.trim(),
    commercial_registration: input.commercial_registration.trim(),
    national_address: input.national_address.trim(),
    notes: input.notes.trim(),
    tags: input.tags
      .split(/[;,|،]/)
      .map((tag) => tag.trim())
      .filter(Boolean),
  };

  if (value.name.length < 2 || value.name.length > 180) {
    errors.name = "اسم العميل مطلوب (من حرفين إلى 180 حرفًا).";
  }
  if (!["individual", "business"].includes(value.customer_type)) {
    errors.customer_type = "نوع العميل غير صالح.";
  }
  if (value.email && (value.email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))) {
    errors.email = "أدخل بريدًا إلكترونيًا صالحًا.";
  }
  if (value.phone.length > 40) errors.phone = "رقم الهاتف أطول من الحد المسموح.";
  if (value.contact_person.length > 120) {
    errors.contact_person = "اسم المسؤول أطول من الحد المسموح.";
  }
  if (value.website && (value.website.length > 2048 || !isWebUrl(value.website))) {
    errors.website = "أدخل رابط موقع صالحًا يبدأ بـ HTTPS أو HTTP.";
  }
  if (value.trade_name.length > 180) errors.trade_name = "الاسم التجاري أطول من الحد المسموح.";
  if (value.country.length > 100) errors.country = "اسم الدولة أطول من الحد المسموح.";
  if (value.city.length > 100) errors.city = "اسم المدينة أطول من الحد المسموح.";
  if (value.address.length > 1000) errors.address = "العنوان أطول من الحد المسموح.";
  if (value.tax_number.length > 80) errors.tax_number = "الرقم الضريبي أطول من الحد المسموح.";
  if (value.commercial_registration.length > 80) errors.commercial_registration = "رقم السجل التجاري أطول من الحد المسموح.";
  if (value.national_address.length > 300) errors.national_address = "العنوان الوطني أطول من الحد المسموح.";
  if (value.notes.length > 10000) errors.notes = "الملاحظات أطول من الحد المسموح.";
  if (value.tags.length > 20 || value.tags.some((tag) => tag.length > 40)) {
    errors.tags = "أدخل حتى 20 وسمًا، على ألا يتجاوز كل وسم 40 حرفًا.";
  }

  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, value };
}

function isWebUrl(value: string) {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}
