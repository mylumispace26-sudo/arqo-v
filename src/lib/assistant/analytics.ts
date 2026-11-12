import Decimal from "decimal.js";

export type AssistantSource = {
  label: string;
  href: string;
};

export type AssistantAnswer = {
  content: string;
  sources: AssistantSource[];
};

export type AssistantQuote = {
  id: string;
  quote_number: string;
  status: string;
  issue_date: string;
  expiry_date: string | null;
  customer_id: string | null;
  customer_snapshot: { name?: string | null };
  currency_code: string;
  grand_total: string | number;
};

export type AssistantInvoice = {
  id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string | null;
  currency_code: string;
  customer_id?: string | null;
  customer_snapshot?: { name?: string | null };
  supplier_snapshot?: { name?: string | null };
  source_grand_total: string | number;
  source_paid_total: string | number;
  outstanding_total: string | number;
  derived_status: string;
};

export type AssistantProduct = {
  id: string;
  name_ar: string;
  name_en: string | null;
  sku: string | null;
  sale_price: string | number;
  currency_code: string;
  is_active: boolean;
};

export type AssistantCustomer = {
  id: string;
  name: string;
  is_active: boolean;
};

export type AssistantLine = {
  product_id: string | null;
  name_snapshot: string;
};

export type AssistantData = {
  quotes: AssistantQuote[];
  sales: AssistantInvoice[];
  purchases: AssistantInvoice[];
  products: AssistantProduct[];
  customers: AssistantCustomer[];
  quoteLines: AssistantLine[];
  salesLines: AssistantLine[];
  purchaseLines: AssistantLine[];
  unavailableSections: string[];
  truncatedSections: string[];
  defaultCurrency: string;
};

type DateRange = { start: string; end: string; label: string };

const arabicDigits: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
};

function normalize(value: string) {
  return value
    .replace(/[٠-٩]/g, (digit) => arabicDigits[digit] ?? digit)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function dateInRiyadh(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftMonth(date: string, delta: number) {
  const month = new Date(`${date.slice(0, 7)}-01T00:00:00.000Z`);
  month.setUTCMonth(month.getUTCMonth() + delta);
  const start = month.toISOString().slice(0, 10);
  const next = new Date(month);
  next.setUTCMonth(next.getUTCMonth() + 1);
  next.setUTCDate(0);
  return { start, end: next.toISOString().slice(0, 10) };
}

function getRange(question: string, now: Date): DateRange | null {
  const q = normalize(question);
  const dates = q.match(/\d{4}-\d{2}-\d{2}/g);
  if (dates && dates.length >= 2 && dates[1]! >= dates[0]!) {
    return { start: dates[0]!, end: dates[1]!, label: `${dates[0]} إلى ${dates[1]}` };
  }
  const today = dateInRiyadh(now);
  if (/الشهر الماضي|الشهر السابق|last month/.test(q)) {
    const range = shiftMonth(today, -1);
    return { ...range, label: "الشهر الماضي" };
  }
  if (/هذا الشهر|الشهر الحالي|this month/.test(q)) {
    const range = shiftMonth(today, 0);
    return { ...range, end: today, label: "هذا الشهر" };
  }
  if (/السنه الماضيه|السنة الماضية|العام الماضي|last year/.test(q)) {
    const year = Number(today.slice(0, 4)) - 1;
    return { start: `${year}-01-01`, end: `${year}-12-31`, label: String(year) };
  }
  if (/هذا العام|السنه الحاليه|السنة الحالية|this year|year to date/.test(q)) {
    return {
      start: `${today.slice(0, 4)}-01-01`,
      end: today,
      label: `من بداية ${today.slice(0, 4)} حتى اليوم`,
    };
  }
  if (/اخر 30 يوم|آخر 30 يوم|last 30 days/.test(question)) {
    const start = new Date(`${today}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - 29);
    return { start: start.toISOString().slice(0, 10), end: today, label: "آخر 30 يومًا" };
  }
  return null;
}

function isInRange(value: string, range: DateRange | null) {
  return !range || (value >= range.start && value <= range.end);
}

function rangeLabel(range: DateRange, english: boolean) {
  if (!english) return range.label;
  if (range.label === "هذا الشهر") return "this month";
  if (range.label === "الشهر الماضي") return "last month";
  if (range.label === "آخر 30 يومًا") return "the last 30 days";
  const yearToDate = range.label.match(/^من بداية (\d{4}) حتى اليوم$/);
  return yearToDate ? `${yearToDate[1]} year to date` : range.label;
}

function isEnglish(question: string) {
  return /[a-z]/i.test(question) && !/[\u0600-\u06ff]/.test(question);
}

function moneyGroups(
  rows: Array<{ currency_code: string; amount: string | number }>,
  english: boolean,
) {
  const totals = new Map<string, Decimal>();
  for (const row of rows) {
    totals.set(
      row.currency_code,
      (totals.get(row.currency_code) ?? new Decimal(0)).plus(String(row.amount)),
    );
  }
  const locale = english ? "en" : "ar-SA-u-nu-latn";
  return [...totals].map(([currency, total]) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(total.toFixed(2))),
  );
}

function sourceList(items: AssistantSource[]) {
  return items.filter((item, index) => items.findIndex((other) => other.href === item.href) === index).slice(0, 8);
}

function entityMatch<T>(
  question: string,
  entities: T[],
  names: (entity: T) => string[],
) {
  const normalizedQuestion = normalize(question);
  return entities.find((entity) =>
    names(entity).some((name) => {
      const candidate = normalize(name);
      return candidate.length >= 2 && normalizedQuestion.includes(candidate);
    }),
  );
}

function answerForQuotes(question: string, data: AssistantData, now: Date): AssistantAnswer {
  const english = isEnglish(question);
  const range = getRange(question, now);
  const normalizedQuestion = normalize(question);
  const customer = entityMatch(question, data.customers, (item) => [item.name]);
  const customerQuotes = customer
    ? data.quotes.filter((quote) => quote.customer_id === customer.id)
    : data.quotes;
  const quotes = customerQuotes.filter((quote) => isInRange(quote.issue_date, range));
  const expired = /منتهي|انتهى|انتهت|expired/.test(normalizedQuestion);
  const unaccepted = /غير مقبول|لم تحصل على موافقه|غير معتمده|not accepted|not approved/.test(normalizedQuestion);
  // انتهاء الصلاحية يُحسب من التاريخ، لأن الحالات لا تتضمن "منتهي".
  const selected = expired
    ? quotes.filter((quote) => Boolean(quote.expiry_date && quote.expiry_date < dateInRiyadh(now) && quote.status !== "approved"))
    : unaccepted
      ? quotes.filter((quote) => quote.status !== "approved")
      : quotes;
  const totals = moneyGroups(selected.map((quote) => ({ currency_code: quote.currency_code, amount: quote.grand_total })), english);
  const statusNames: Record<string, { ar: string; en: string }> = {
    draft: { ar: "قيد الإعداد", en: "in preparation" },
    sent: { ar: "تم الإرسال", en: "sent" },
    approved: { ar: "تم الاعتماد", en: "approved" },
  };
  const sourceItems = selected.slice(0, 8).map((quote) => ({
    label: `${quote.quote_number} · ${quote.customer_snapshot?.name ?? (english ? "Customer not recorded" : "عميل غير محدد")}`,
    href: `/quotes/${quote.id}`,
  }));
  const period = range ? (english ? ` for ${rangeLabel(range, true)}` : ` خلال ${range.label}`) : (english ? " across the available archive" : " ضمن كامل السجلات المحفوظة");
  let content = english
    ? `${selected.length} quotation(s)${period}.`
    : `عدد عروض الأسعار ${period}: ${selected.length}.`;
  if (totals.length) content += english
    ? ` Total value by currency: ${totals.join(" · ")}.`
    : ` إجمالي القيمة حسب العملة: ${totals.join(" · ")}.`;
  if (/حاله|status/.test(normalizedQuestion)) {
    const counts = new Map<string, number>();
    for (const quote of selected) counts.set(quote.status, (counts.get(quote.status) ?? 0) + 1);
    const breakdown = [...counts].map(([status, count]) => `${english ? statusNames[status]?.en ?? status : statusNames[status]?.ar ?? status}: ${count}`);
    if (breakdown.length) content += english ? ` Status breakdown: ${breakdown.join(", ")}.` : ` التوزيع حسب الحالة: ${breakdown.join("، ")}.`;
  }
  if (selected.length) {
    content += english
      ? `\n\n${selected.slice(0, 8).map((quote) => `${quote.quote_number} — ${statusNames[quote.status]?.en ?? quote.status} — ${quote.issue_date}`).join("\n")}`
      : `\n\n${selected.slice(0, 8).map((quote) => `${quote.quote_number} — ${statusNames[quote.status]?.ar ?? quote.status} — ${quote.issue_date}`).join("\n")}`;
  }
  if (customer) content += english ? `\nCustomer: ${customer.name}.` : `\nالعميل: ${customer.name}.`;
  if (data.truncatedSections.includes("quotes")) content += english
    ? "\nNote: the archive query reached the 1,000-row limit; totals may exclude older records."
    : "\nتنبيه: وصل استعلام الأرشيف إلى حد 1000 سجل؛ قد لا تشمل النتائج السجلات الأقدم.";
  if (!selected.length) content += english ? "\nNo matching saved quotations were found." : "\nلم أعثر على عروض محفوظة مطابقة.";
  return { content, sources: sourceList(sourceItems) };
}

function answerForInvoices(
  question: string,
  data: AssistantData,
  kind: "sales" | "purchases",
  now: Date,
): AssistantAnswer {
  const english = isEnglish(question);
  const range = getRange(question, now);
  const normalizedQuestion = normalize(question);
  const invoices = (kind === "sales" ? data.sales : data.purchases)
    .filter((invoice) => isInRange(invoice.issue_date, range));
  const customer = kind === "sales"
    ? entityMatch(question, data.customers, (item) => [item.name])
    : null;
  const vendorName = kind === "purchases"
    ? invoices
      .map((invoice) => invoice.supplier_snapshot?.name ?? "")
      .find((name) => name.length >= 2 && normalize(question).includes(normalize(name))) ?? null
    : null;
  const filtered = customer
    ? invoices.filter((invoice) => invoice.customer_id === customer.id)
    : vendorName
      ? invoices.filter((invoice) => normalize(invoice.supplier_snapshot?.name ?? "") === normalize(vendorName))
      : invoices;
  const compare = /قارن|مقارنه|compare|comparison/.test(normalizedQuestion);
  if (compare) {
    const compareRange = range ?? (() => {
      const current = shiftMonth(dateInRiyadh(now), 0);
      return { ...current, end: dateInRiyadh(now), label: english ? "this month" : "هذا الشهر" };
    })();
    const previousStart = new Date(`${compareRange.start}T00:00:00.000Z`);
    const duration = Math.max(1, Math.round((new Date(`${compareRange.end}T00:00:00.000Z`).getTime() - previousStart.getTime()) / 86400000) + 1);
    previousStart.setUTCDate(previousStart.getUTCDate() - duration);
    const previous = {
      start: previousStart.toISOString().slice(0, 10),
      end: new Date(new Date(`${compareRange.start}T00:00:00.000Z`).getTime() - 86400000).toISOString().slice(0, 10),
      label: english ? "previous period" : "الفترة السابقة",
    };
    const rows = kind === "sales" ? data.sales : data.purchases;
    const currentRows = rows.filter((item) => isInRange(item.issue_date, compareRange));
    const previousRows = rows.filter((item) => isInRange(item.issue_date, previous));
    const currentTotal = moneyGroups(currentRows.map((item) => ({ currency_code: item.currency_code, amount: item.source_grand_total })), english);
    const previousTotal = moneyGroups(previousRows.map((item) => ({ currency_code: item.currency_code, amount: item.source_grand_total })), english);
    return {
      content: english
        ? `${kind === "sales" ? "Sales" : "Purchases"} comparison: ${compareRange.label} (${currentRows.length} invoices, ${currentTotal.join(" · ") || "no recorded totals"}) versus ${previous.label} (${previousRows.length} invoices, ${previousTotal.join(" · ") || "no recorded totals"}).`
        : `مقارنة ${kind === "sales" ? "المبيعات" : "المشتريات"}: ${compareRange.label} (${currentRows.length} فاتورة، ${currentTotal.join(" · ") || "لا توجد إجماليات مسجلة"}) مقابل ${previous.label} (${previousRows.length} فاتورة، ${previousTotal.join(" · ") || "لا توجد إجماليات مسجلة"}).`,
      sources: sourceList([...currentRows, ...previousRows].slice(0, 8).map((invoice) => ({
        label: invoice.invoice_number,
        href: `/${kind}/${invoice.id}`,
      }))),
    };
  }
  const unpaid = /غير مدفوع|المتبقي|المستحق|unpaid|outstanding|remaining/.test(normalizedQuestion);
  const top = /اعلى|اعلي|اكبر|الأكبر|highest|largest|top/.test(normalizedQuestion);
  const selected = unpaid
    ? filtered.filter((invoice) => Number(invoice.outstanding_total) > 0)
    : filtered;
  const sorted = [...selected].sort((a, b) => Number(b.source_grand_total) - Number(a.source_grand_total));
  const money = moneyGroups(selected.map((invoice) => ({
    currency_code: invoice.currency_code,
    amount: unpaid ? invoice.outstanding_total : invoice.source_grand_total,
  })), english);
  const sectionName = kind === "sales" ? (english ? "sales" : "المبيعات") : (english ? "purchases" : "المشتريات");
  const period = range ? (english ? ` for ${rangeLabel(range, true)}` : ` خلال ${range.label}`) : (english ? " in the saved archive" : " ضمن الأرشيف المحفوظ");
  let content = unpaid
    ? (english ? `${selected.length} invoice(s) have outstanding balances${period}.` : `${selected.length} فاتورة لديها مبالغ متبقية${period}.`)
    : (english ? `${sectionName[0]!.toUpperCase()}${sectionName.slice(1)} invoices${period}: ${selected.length}.` : `عدد فواتير ${sectionName}${period}: ${selected.length}.`);
  if (money.length) content += unpaid
    ? (english ? ` Outstanding by currency: ${money.join(" · ")}.` : ` المبالغ المتبقية حسب العملة: ${money.join(" · ")}.`)
    : (english ? ` Total by currency: ${money.join(" · ")}.` : ` الإجمالي حسب العملة: ${money.join(" · ")}.`);
  const display = top ? sorted.slice(0, 5) : sorted.slice(0, 8);
  if (display.length) {
    content += `\n\n${display.map((invoice) => `${invoice.invoice_number} — ${invoice.issue_date} — ${new Intl.NumberFormat(english ? "en" : "ar-SA-u-nu-latn", { style: "currency", currency: invoice.currency_code, maximumFractionDigits: 2 }).format(Number(unpaid ? invoice.outstanding_total : invoice.source_grand_total))}`).join("\n")}`;
  }
  if (customer) content += english ? `\nCustomer: ${customer.name}.` : `\nالعميل: ${customer.name}.`;
  if (data.truncatedSections.includes(kind)) content += english
    ? "\nNote: the archive query reached the 1,000-row limit; totals may exclude older records."
    : "\nتنبيه: وصل استعلام الأرشيف إلى حد 1000 سجل؛ قد لا تشمل النتائج السجلات الأقدم.";
  if (!selected.length) content += english ? "\nNo matching imported invoices were found." : "\nلم أعثر على فواتير مستوردة مطابقة.";
  return {
    content,
    sources: sourceList(display.map((invoice) => ({ label: invoice.invoice_number, href: `/${kind}/${invoice.id}` }))),
  };
}

function answerForProducts(question: string, data: AssistantData): AssistantAnswer {
  const english = isEnglish(question);
  const normalizedQuestion = normalize(question);
  const product = entityMatch(question, data.products, (item) => [item.name_ar, item.name_en ?? "", item.sku ?? ""]);
  const popularity = new Map<string, number>();
  for (const line of [...data.quoteLines, ...data.salesLines, ...data.purchaseLines]) {
    const linked = line.product_id
      ? data.products.find((item) => item.id === line.product_id)
      : data.products.find((item) => normalize(item.name_ar) === normalize(line.name_snapshot) || (item.name_en && normalize(item.name_en) === normalize(line.name_snapshot)));
    if (linked) popularity.set(linked.id, (popularity.get(linked.id) ?? 0) + 1);
  }
  if (product) {
    const answer = english
      ? `${product.name_en ?? product.name_ar}${product.sku ? ` (SKU ${product.sku})` : ""}: sale price ${new Intl.NumberFormat("en", { style: "currency", currency: product.currency_code, maximumFractionDigits: 2 }).format(Number(product.sale_price))}. ${product.is_active ? "Active." : "Archived."}`
      : `${product.name_ar}${product.sku ? ` (SKU ${product.sku})` : ""}: سعر البيع ${new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: product.currency_code, maximumFractionDigits: 2 }).format(Number(product.sale_price))}. ${product.is_active ? "نشط." : "مؤرشف."}`;
    return { content: answer, sources: [{ label: english ? "Product record" : "سجل المنتج", href: `/products/${product.id}` }] };
  }
  const unusedQuotes = /لم تستخدم|غير مستخدمه|unused|not used/.test(normalizedQuestion);
  const items = data.products
    .filter((item) => item.is_active)
    .filter((item) => !unusedQuotes || !data.quoteLines.some((line) =>
      line.product_id === item.id || normalize(line.name_snapshot) === normalize(item.name_ar) || Boolean(item.name_en && normalize(line.name_snapshot) === normalize(item.name_en)),
    ))
    .sort((a, b) => (popularity.get(b.id) ?? 0) - (popularity.get(a.id) ?? 0));
  const listing = items.slice(0, 8);
  let content = items.length
    ? (english
      ? `${unusedQuotes ? "Active products not present in quotation lines" : "Most frequently appearing products across quotes and imported invoices"}: ${listing.map((item) => `${item.name_en ?? item.name_ar}${unusedQuotes ? "" : ` (${popularity.get(item.id) ?? 0})`}`).join(", ")}.`
      : `${unusedQuotes ? "المنتجات النشطة التي لم تظهر في بنود عروض الأسعار" : "أكثر المنتجات ظهورًا في العروض والفواتير المستوردة"}: ${listing.map((item) => `${item.name_ar}${unusedQuotes ? "" : ` (${popularity.get(item.id) ?? 0})`}`).join("، ")}.`)
    : (english ? "No matching product records were found." : "لم أعثر على منتجات مطابقة.");
  if (data.truncatedSections.includes("products") || data.truncatedSections.includes("product_lines")) {
    content += english
      ? "\nNote: the product or document-line query reached its row limit; usage counts may be incomplete."
      : "\nتنبيه: وصل استعلام المنتجات أو بنود المستندات إلى حد الصفوف؛ قد تكون أعداد الاستخدام غير مكتملة.";
  }
  return {
    content,
    sources: listing.slice(0, 8).map((item) => ({
      label: item.name_en ?? item.name_ar,
      href: `/products/${item.id}`,
    })),
  };
}

function answerForCustomers(question: string, data: AssistantData): AssistantAnswer {
  const english = isEnglish(question);
  const customer = entityMatch(question, data.customers, (item) => [item.name]);
  if (customer) {
    const quotes = data.quotes.filter((item) => item.customer_id === customer.id);
    const sales = data.sales.filter((item) => item.customer_id === customer.id);
    const totals = moneyGroups(sales.map((item) => ({ currency_code: item.currency_code, amount: item.source_grand_total })), english);
    const sources: AssistantSource[] = [
      { label: customer.name, href: `/customers/${customer.id}` },
      ...quotes.slice(0, 3).map((item) => ({ label: item.quote_number, href: `/quotes/${item.id}` })),
      ...sales.slice(0, 3).map((item) => ({ label: item.invoice_number, href: `/sales/${item.id}` })),
    ];
    return {
      content: (english
        ? `${customer.name}: ${quotes.length} quotation(s), ${sales.length} imported sales invoice(s)${totals.length ? `, invoice total by currency ${totals.join(" · ")}` : ""}.`
        : `${customer.name}: ${quotes.length} عرض سعر، ${sales.length} فاتورة مبيعات مستوردة${totals.length ? `، وإجمالي الفواتير حسب العملة ${totals.join(" · ")}` : ""}.`) +
        ((data.truncatedSections.includes("quotes") || data.truncatedSections.includes("sales"))
          ? (english ? "\nNote: the quotation or invoice query reached its row limit; totals may exclude older records." : "\nتنبيه: وصل استعلام العروض أو الفواتير إلى حد الصفوف؛ قد لا تشمل الإجماليات السجلات الأقدم.")
          : ""),
      sources: sourceList(sources),
    };
  }
  const active = data.customers.filter((item) => item.is_active);
  const counts = new Map<string, number>();
  for (const document of [...data.quotes, ...data.sales]) {
    if (!document.customer_id) continue;
    counts.set(document.customer_id, (counts.get(document.customer_id) ?? 0) + 1);
  }
  const top = /اكثر|الأكثر|اعلى|top|most/.test(normalize(question));
  const ranked = [...active].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  const listing = top ? ranked.slice(0, 8) : [];
  let content = top
      ? (english
        ? `Customers ranked by linked quotation and imported sales-invoice count: ${listing.map((item) => `${item.name} (${counts.get(item.id) ?? 0})`).join(", ") || "no linked activity"}.`
        : `العملاء حسب عدد عروض الأسعار وفواتير المبيعات المرتبطة: ${listing.map((item) => `${item.name} (${counts.get(item.id) ?? 0})`).join("، ") || "لا يوجد تعامل مرتبط"}.`)
      : (english ? `${active.length} active customer(s) are saved.` : `عدد العملاء النشطين المسجلين: ${active.length}.`);
  if (data.truncatedSections.includes("customers")) {
    content += english
      ? "\nNote: the customer query reached its row limit; this is a minimum count."
      : "\nتنبيه: وصل استعلام العملاء إلى حد الصفوف؛ العدد المعروض حد أدنى.";
  }
  return {
    content,
    sources: listing.map((item) => ({ label: item.name, href: `/customers/${item.id}` })),
  };
}

export function answerAssistantQuestion(
  question: string,
  data: AssistantData,
  now = new Date(),
): AssistantAnswer {
  const q = normalize(question);
  const contains = (pattern: RegExp) => pattern.test(q);
  const unavailable = new Set(data.unavailableSections);
  const english = isEnglish(question);
  const unavailableAnswer = (section: { ar: string; en: string }): AssistantAnswer => ({
    content: english
      ? `I can't answer from ${section.en} because its data source is not available in the connected database. Apply the ARQO V database migrations, then try again.`
      : `لا أستطيع الإجابة من بيانات ${section.ar} لأن مصدرها غير متاح في قاعدة البيانات الحالية. طبّق ترحيلات قاعدة بيانات ARQO V ثم أعد المحاولة.`,
    sources: [],
  });

  if (contains(/منتج|منتجات|product|sku|باركود/) && unavailable.has("products")) {
    return unavailableAnswer({ ar: "المنتجات", en: "products" });
  }
  if (contains(/عرض|عروض|quotation|quote/) && unavailable.has("quotes")) {
    return unavailableAnswer({ ar: "عروض الأسعار", en: "quotations" });
  }
  if (contains(/مشتريات|مورد|شراء|purchase|supplier|vendor/) && unavailable.has("purchases")) {
    return unavailableAnswer({ ar: "فواتير المشتريات", en: "purchase invoices" });
  }
  if (contains(/مبيعات|بيع|sales|invoice/) && unavailable.has("sales")) {
    return unavailableAnswer({ ar: "فواتير المبيعات", en: "sales invoices" });
  }
  if (contains(/عميل|عملاء|customer|client/) && unavailable.has("customers")) {
    return unavailableAnswer({ ar: "العملاء", en: "customers" });
  }
  if (
    contains(/منتج|منتجات|product/) &&
    contains(/اكثر|الأكثر|ظهور|استخدم|استخدام|most|appear|used/) &&
    unavailable.has("product_lines")
  ) {
    return unavailableAnswer({
      ar: "بنود المستندات اللازمة لتحليل استخدام المنتجات",
      en: "document line items required to analyze product usage",
    });
  }

  const answer = (() => {
    if (contains(/منتج|منتجات|product|sku|باركود/)) return answerForProducts(question, data);
    if (contains(/عرض|عروض|quotation|quote/)) return answerForQuotes(question, data, now);
    if (contains(/مشتريات|مورد|شراء|purchase|supplier|vendor/)) return answerForInvoices(question, data, "purchases", now);
    if (contains(/مبيعات|بيع|sales|invoice/)) return answerForInvoices(question, data, "sales", now);
    if (contains(/عميل|عملاء|customer|client/)) return answerForCustomers(question, data);
    if (entityMatch(question, data.products, (item) => [item.name_ar, item.name_en ?? "", item.sku ?? ""])) {
      return answerForProducts(question, data);
    }
    if (entityMatch(question, data.customers, (item) => [item.name])) {
      return answerForCustomers(question, data);
    }
    if (entityMatch(question, data.purchases, (item) => [item.supplier_snapshot?.name ?? ""])) {
      return answerForInvoices(question, data, "purchases", now);
    }
    return {
      content: english
        ? "I can analyze saved quotations, imported sales or purchase invoices, products, and customers. Please mention one of these areas and, if relevant, a period or customer name."
        : "أستطيع تحليل عروض الأسعار، وفواتير المبيعات أو المشتريات المستوردة، والمنتجات، والعملاء. حدّد القسم المطلوب، وأضف الفترة أو اسم العميل عند الحاجة.",
      sources: [],
    };
  })();

  const missingLabels: Record<string, { ar: string; en: string }> = {
    quotes: { ar: "عروض الأسعار", en: "quotations" },
    sales: { ar: "فواتير المبيعات", en: "sales invoices" },
    purchases: { ar: "فواتير المشتريات", en: "purchase invoices" },
    products: { ar: "المنتجات", en: "products" },
    customers: { ar: "العملاء", en: "customers" },
    product_lines: { ar: "بنود المستندات", en: "document line items" },
  };
  const relevantSections = contains(/منتج|منتجات|product|sku|باركود/)
    ? new Set(["products", ...(contains(/اكثر|الأكثر|ظهور|استخدم|استخدام|most|appear|used/) ? ["product_lines"] : [])])
    : contains(/عرض|عروض|quotation|quote/)
      ? new Set(["quotes"])
      : contains(/مشتريات|مورد|شراء|purchase|supplier|vendor/)
        ? new Set(["purchases"])
        : contains(/مبيعات|بيع|sales|invoice/)
          ? new Set(["sales"])
          : contains(/عميل|عملاء|customer|client/)
            ? new Set(["customers", "quotes", "sales"])
            : unavailable;
  const missing = data.unavailableSections
    .filter((section) => relevantSections.has(section))
    .map((section) => missingLabels[section]?.[english ? "en" : "ar"])
    .filter((label): label is string => Boolean(label));
  if (missing.length) {
    answer.content = english
      ? `Warning: results are partial; data for ${missing.join(", ")} is unavailable in the connected database.\n\n${answer.content}`
      : `تنبيه: النتائج جزئية؛ بيانات ${missing.join("، ")} غير متاحة في قاعدة البيانات المتصلة.\n\n${answer.content}`;
  }
  return answer;
}
