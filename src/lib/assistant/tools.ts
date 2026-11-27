// أدوات القراءة التي يستخدمها Claude. كل أداة استعلام SELECT فقط، ومقيدة بمعرّف الشركة الحالية.
//
// قاعدة الخصوصية: ما يُعاد في "content" هو الذي يُرسل إلى Anthropic، ولذلك يقتصر على إجماليات وعدّادات
// ونسب مجمعة فقط. لا تحوي أي سجل فردي، ولا أسماء عملاء أو موردين أو منتجات، ولا أرقام سجلات،
// ولا معرّفات، ولا روابط، ولا بيانات اتصال. روابط المصادر ترجع في "sources" داخل البرنامج فقط.

import type { ClaudeTool } from "@/lib/assistant/claude-client";
import { validateProductInput, type ProductFormInput } from "@/lib/products/validation";
import { validateCustomerInput, type CustomerFormInput } from "@/lib/customers/validation";

export type AssistantSourceLink = { label: string; href: string };

export type ToolContext = {
  // عميل Supabase للمستخدم الحالي (يطبّق RLS تلقائيًا).
  supabase: {
    from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
    rpc: (functionName: string, args?: Record<string, unknown>) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  organizationId: string;
  role?: string | null;
  permissions?: readonly string[];
};

// content: يُرسل إلى Anthropic. sources: يبقى داخل البرنامج ويُعرض للمستخدم.
export type PendingAssistantAction = { kind: "delete_product" | "archive_customer"; id: string; label: string };
export type ToolOutput = { content: string; sources: AssistantSourceLink[]; isError: boolean; pendingAction?: PendingAssistantAction };

export const assistantTools: ClaudeTool[] = [
  {
    name: "quotes_overview",
    description: "إجماليات عروض الأسعار: العدد، توزيعه حسب الحالة، والإجمالي حسب العملة. يمكن تحديد الفترة.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "تاريخ البداية YYYY-MM-DD (اختياري)" },
        to: { type: "string", description: "تاريخ النهاية YYYY-MM-DD (اختياري)" },
      },
    },
  },
  {
    name: "sales_overview",
    description: "إجماليات فواتير المبيعات المستوردة: العدد، المبلغ والمدفوع والمستحق حسب العملة، وتوزيعها حسب الحالة.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (اختياري)" },
        to: { type: "string", description: "YYYY-MM-DD (اختياري)" },
      },
    },
  },
  {
    name: "purchases_overview",
    description: "إجماليات فواتير المشتريات المستوردة: العدد، المبلغ والمدفوع والمستحق حسب العملة، وتوزيعها حسب الحالة.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (اختياري)" },
        to: { type: "string", description: "YYYY-MM-DD (اختياري)" },
      },
    },
  },
  {
    name: "customers_overview",
    description: "عدد العملاء النشطين والمؤرشفين، وعدد من أُضيفوا خلال الفترة.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (اختياري)" },
        to: { type: "string", description: "YYYY-MM-DD (اختياري)" },
      },
    },
  },
  {
    name: "products_overview",
    description: "عدد المنتجات النشطة والمؤرشفة، وعدد بنود عروض الأسعار المرتبطة بالمنتجات.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "expenses_overview",
    description: "إجماليات المصروفات غير المؤرشفة حسب العملة وحالة الدفع، وعدد المتأخرة منها.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (اختياري)" },
        to: { type: "string", description: "YYYY-MM-DD (اختياري)" },
      },
    },
  },
  {
    name: "create_quote_draft",
    description: "Create a draft sales quotation only when the user explicitly asks to create/make a quote. Resolve the requested customer and each requested product from this organization's catalog. Use catalog sale prices unless the user specifies a price. Never send, approve, or finalize the quote.",
    input_schema: {
      type: "object",
      properties: {
        customer_query: { type: "string", description: "Customer name as stated by the user" },
        items: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              product_query: { type: "string", description: "Product name or SKU from the catalog" },
              quantity: { type: "number", description: "Requested quantity; default to 1 only when not specified" },
              unit_price: { type: "number", description: "Optional user-requested unit price; otherwise catalog price" },
            },
            required: ["product_query"],
          },
        },
        title: { type: "string", description: "Optional quote title" },
      },
      required: ["customer_query", "items"],
    },
  },
  {
    name: "create_product",
    description: "Create a product or service in this company's catalog when the user explicitly requests it. A name and sale price are required; do not invent a price.",
    input_schema: { type: "object", properties: { name: { type: "string" }, sale_price: { type: "number" }, sku: { type: "string" }, description: { type: "string" }, product_type: { type: "string", enum: ["product", "service"] }, currency_code: { type: "string" } }, required: ["name", "sale_price"] },
  },
  {
    name: "create_customer",
    description: "Create a customer in this company when explicitly requested. Name is required; only use contact details supplied by the user.",
    input_schema: { type: "object", properties: { name: { type: "string" }, customer_type: { type: "string", enum: ["individual", "business"] }, email: { type: "string" }, phone: { type: "string" }, tax_number: { type: "string" }, city: { type: "string" }, notes: { type: "string" } }, required: ["name"] },
  },
  {
    name: "request_delete_product",
    description: "Prepare a deletion request for a specific catalog product. This only stages the request; the user must confirm it in the interface before deletion.",
    input_schema: { type: "object", properties: { product_query: { type: "string" } }, required: ["product_query"] },
  },
  {
    name: "request_delete_customer",
    description: "Prepare an archive request for one exact active customer. This stages the action only; the user must confirm it in the interface.",
    input_schema: { type: "object", properties: { customer_query: { type: "string" } }, required: ["customer_query"] },
  },
];

type Row = Record<string, unknown>;

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateFilters(input: Record<string, unknown>) {
  const from = typeof input.from === "string" && isDate(input.from) ? input.from : undefined;
  const to = typeof input.to === "string" && isDate(input.to) ? input.to : undefined;
  return { from, to };
}

// يجمع المبالغ حسب العملة بالهللات لتجنب أخطاء الكسور.
export function sumByCurrency(rows: Row[], amountField: string, currencyField: string) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const currency = String(row[currencyField] ?? "SAR");
    const cents = Math.round(Number(row[amountField] ?? 0) * 100);
    totals.set(currency, (totals.get(currency) ?? 0) + cents);
  }
  return Object.fromEntries([...totals].map(([currency, cents]) => [currency, cents / 100]));
}

export function countBy(rows: Row[], field: string) {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = String(row[field] ?? "unknown");
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function errorOutput(message: string): ToolOutput {
  return { content: JSON.stringify({ available: false, reason: message }), sources: [], isError: true };
}

function ok(value: unknown, sources: AssistantSourceLink[] = []): ToolOutput {
  return { content: JSON.stringify(value), sources, isError: false };
}

// روابط المصادر لآخر خمسة سجلات: تبقى داخل البرنامج ولا تدخل في "content".
function recentSources(rows: Row[], label: (row: Row) => string, href: (row: Row) => string): AssistantSourceLink[] {
  return rows.slice(0, 5).map((row) => ({ label: label(row), href: href(row) }));
}

// يُنفِّذ الأداة المطلوبة. أي خطأ يُرجع نتيجة خطأ مفهومة لا تحوي تفاصيل داخلية.
export async function runAssistantTool(name: string, input: Record<string, unknown>, context: ToolContext): Promise<ToolOutput> {
  const { from, to } = dateFilters(input);
  const org = context.organizationId;

  if (name === "create_product") {
    if (context.role !== "owner" && !(context.permissions ?? []).includes("products.create")) return errorOutput("لا تملك صلاحية إنشاء المنتجات.");
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const price = typeof input.sale_price === "number" && Number.isFinite(input.sale_price) ? String(input.sale_price) : "";
    const form: ProductFormInput = { name_ar: name, sku: typeof input.sku === "string" ? input.sku : "", barcode: "", description: typeof input.description === "string" ? input.description : "", unit: "قطعة", category_id: "", product_type: input.product_type === "service" ? "service" : "product", sale_price: price, cost_price: "", currency_code: typeof input.currency_code === "string" ? input.currency_code : "SAR", default_discount_type: "fixed", default_discount_value: "0", tax_mode: "default", tax_rate: "", supplier_id: "", internal_notes: "", is_active: true };
    const validation = validateProductInput(form);
    if (!validation.ok) return errorOutput("اسم المنتج وسعر البيع غير صالحين؛ اطلب من المستخدم تحديد سعر صالح.");
    const { data, error } = await context.supabase.from("products").insert({ ...validation.value, organization_id: org }).select("id").single();
    if (error || !data) return errorOutput("تعذر إنشاء المنتج ضمن كتالوج الشركة.");
    return ok({ created: true, name, salePrice: price, currency: form.currency_code }, [{ label: `فتح المنتج: ${name}`, href: `/products/${data.id}` }]);
  }

  if (name === "create_customer") {
    if (context.role !== "owner" && !(context.permissions ?? []).includes("customers.create")) return errorOutput("لا تملك صلاحية إنشاء العملاء.");
    const form: CustomerFormInput = { name: typeof input.name === "string" ? input.name : "", customer_type: input.customer_type === "individual" ? "individual" : "business", is_active: true, trade_name: "", email: typeof input.email === "string" ? input.email : "", phone: typeof input.phone === "string" ? input.phone : "", contact_person: "", website: "", country: "", city: typeof input.city === "string" ? input.city : "", address: "", tax_number: typeof input.tax_number === "string" ? input.tax_number : "", commercial_registration: "", national_address: "", notes: typeof input.notes === "string" ? input.notes : "", tags: "" };
    const validation = validateCustomerInput(form);
    if (!validation.ok) return errorOutput("بيانات العميل غير مكتملة أو غير صالحة.");
    const value = validation.value;
    const { contact_person: contactPerson, ...fields } = value;
    const { data, error } = await context.supabase.from("customers").insert({ ...fields, contact_person: contactPerson || null, email: value.email || null, phone: value.phone || null, organization_id: org, source_system: "manual", updated_at: new Date().toISOString() }).select("id").single();
    if (error || !data) return errorOutput("تعذر إنشاء العميل في الشركة.");
    return ok({ created: true, customer: value.name }, [{ label: `فتح العميل: ${value.name}`, href: `/customers/${data.id}` }]);
  }

  if (name === "request_delete_product") {
    if (context.role !== "owner" && !(context.permissions ?? []).includes("products.delete")) return errorOutput("لا تملك صلاحية حذف المنتجات.");
    const query = typeof input.product_query === "string" ? input.product_query.trim() : "";
    if (query.length < 2 || query.length > 180) return errorOutput("حدد اسم المنتج المراد حذفه.");
    const { data, error } = await context.supabase.from("products").select("id, name_ar, sku").eq("organization_id", org).eq("is_active", true).eq("name_ar", query).limit(2);
    if (error || !data?.length) return errorOutput("لم أجد منتجًا نشطًا مطابقًا للاسم.");
    if (data.length !== 1) return errorOutput("الاسم يطابق أكثر من منتج. اطلب الاسم الدقيق قبل المتابعة.");
    return { content: JSON.stringify({ confirmation_required: true, product: data[0].name_ar }), sources: [], isError: false, pendingAction: { kind: "delete_product", id: data[0].id, label: data[0].name_ar } };
  }

  if (name === "request_delete_customer") {
    if (context.role !== "owner" && !(context.permissions ?? []).includes("customers.delete")) return errorOutput("لا تملك صلاحية حذف أو أرشفة العملاء.");
    const query = typeof input.customer_query === "string" ? input.customer_query.trim() : "";
    if (query.length < 2 || query.length > 180) return errorOutput("حدد اسم العميل المطلوب.");
    const { data, error } = await context.supabase.from("customers").select("id, name").eq("organization_id", org).eq("is_active", true).eq("name", query).limit(2);
    if (error || !data?.length) return errorOutput("لم أجد عميلًا نشطًا مطابقًا للاسم.");
    if (data.length !== 1) return errorOutput("الاسم يطابق أكثر من عميل. اطلب الاسم الكامل قبل المتابعة.");
    return { content: JSON.stringify({ confirmation_required: true, customer: data[0].name, action: "archive" }), sources: [], isError: false, pendingAction: { kind: "archive_customer", id: data[0].id, label: data[0].name } };
  }

  if (name === "create_quote_draft") {
    if (context.role !== "owner" && !(context.permissions ?? []).includes("quotes.create")) {
      return errorOutput("ليس لديك صلاحية إنشاء عروض الأسعار.");
    }
    const customerQuery = typeof input.customer_query === "string" ? input.customer_query.trim() : "";
    const requestedItems = Array.isArray(input.items) ? input.items : [];
    if (!customerQuery || customerQuery.length > 180 || requestedItems.length < 1 || requestedItems.length > 100) {
      return errorOutput("حدد اسم العميل وبندًا واحدًا على الأقل لإنشاء المسودة.");
    }
    const [customersResult, productsResult, settingsResult] = await Promise.all([
      context.supabase.from("customers").select("id, name, is_active").eq("organization_id", org).eq("is_active", true).limit(2000),
      context.supabase.from("products").select("id, name_ar, name_en, sku, description, unit, sale_price, tax_rate, image_path, is_active").eq("organization_id", org).eq("is_active", true).limit(5000),
      context.supabase.from("quote_settings").select("default_terms, default_tax_rate").eq("organization_id", org).maybeSingle(),
    ]);
    if (customersResult.error || productsResult.error || settingsResult.error) {
      return errorOutput("تعذر الوصول إلى بيانات العملاء أو المنتجات أو إعدادات عروض الأسعار.");
    }
    const normalize = (value: string) => value.toLocaleLowerCase("ar").replace(/[ً-ٟـ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const customerNeedle = normalize(customerQuery);
    const customers = (customersResult.data ?? []) as Row[];
    const customerMatches = customers.filter((row) => normalize(String(row.name ?? "")) === customerNeedle);
    if (customerMatches.length !== 1) {
      const candidates = customers.filter((row) => normalize(String(row.name ?? "")).includes(customerNeedle) || customerNeedle.includes(normalize(String(row.name ?? "")))).slice(0, 8).map((row) => String(row.name));
      return errorOutput(customerMatches.length > 1 || candidates.length ? `اسم العميل غير محدد بما يكفي. اطلب من المستخدم اختيار اسم واحد من: ${candidates.join("، ")}` : "لم أعثر على عميل بهذا الاسم ضمن العملاء النشطين؛ اطلب الاسم المسجل كما يظهر في المنصة.");
    }
    const products = (productsResult.data ?? []) as Row[];
    const resolvedItems: Row[] = [];
    for (const raw of requestedItems) {
      if (!raw || typeof raw !== "object") return errorOutput("تعذر فهم أحد بنود العرض.");
      const line = raw as Record<string, unknown>;
      const needle = typeof line.product_query === "string" ? normalize(line.product_query) : "";
      if (!needle) return errorOutput("اسم أحد المنتجات غير محدد.");
      const matches = products.filter((row) => [row.name_ar, row.name_en, row.sku].some((value) => typeof value === "string" && normalize(value) === needle));
      if (matches.length !== 1) {
        const candidates = products.filter((row) => [row.name_ar, row.name_en, row.sku].some((value) => typeof value === "string" && (normalize(value).includes(needle) || needle.includes(normalize(value))))).slice(0, 8).map((row) => String(row.name_ar));
        return errorOutput(candidates.length ? `المنتج «${String(line.product_query)}» يحتاج تحديدًا. الخيارات الأقرب: ${[...new Set(candidates)].join("، ")}` : `لم أعثر على المنتج «${String(line.product_query)}» في كتالوج الشركة.`);
      }
      const product = matches[0]!;
      const quantity = typeof line.quantity === "number" && Number.isFinite(line.quantity) ? String(line.quantity) : "1";
      const price = typeof line.unit_price === "number" && Number.isFinite(line.unit_price) ? String(line.unit_price) : String(product.sale_price ?? "0");
      resolvedItems.push({
        product_id: product.id,
        name: product.name_ar,
        description: product.description ?? "",
        sku: product.sku ?? "",
        unit: product.unit ?? "قطعة",
        quantity,
        unit_price: price,
        discount_type: "fixed",
        discount_value: "0",
        tax_rate: product.tax_rate ?? settingsResult.data?.default_tax_rate ?? 0,
        image_path: null,
      });
    }
    const { data: quoteId, error } = await context.supabase.rpc("save_quote_draft_with_images", {
      target_quote_id: null,
      target_organization_id: org,
      target_document_language: "ar",
      quote_data: {
        issue_date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date()),
        expiry_date: null,
        delivery_days: null,
        customer_id: customerMatches[0]!.id,
        title: typeof input.title === "string" ? input.title.slice(0, 180) : "عرض سعر",
        notes: "",
        terms: settingsResult.data?.default_terms ?? "",
      },
      item_data: resolvedItems,
    });
    if (error || !quoteId) return errorOutput("تعذر إنشاء مسودة عرض السعر. تحقق من صلاحيات إنشاء العروض وإعدادات قاعدة البيانات.");
    const quoteResult = await context.supabase.from("quotes").select("quote_number, grand_total, currency_code").eq("organization_id", org).eq("id", quoteId).single();
    if (quoteResult.error || !quoteResult.data) return ok({ created: true, note: "تم إنشاء مسودة عرض السعر." }, [{ label: "فتح مسودة العرض", href: `/quotes/${String(quoteId)}` }]);
    const quote = quoteResult.data as Row;
    return ok({ created: true, quoteNumber: quote.quote_number, total: quote.grand_total, currency: quote.currency_code, customer: customerMatches[0]!.name, items: resolvedItems.map((item) => ({ name: item.name, quantity: item.quantity, unitPrice: item.unit_price })), status: "draft" }, [{ label: `عرض ${String(quote.quote_number)}`, href: `/quotes/${String(quoteId)}` }]);
  }

  if (name === "quotes_overview") {
    let query = context.supabase.from("quotes").select("id, quote_number, status, issue_date, grand_total, currency_code").eq("organization_id", org);
    if (from) query = query.gte("issue_date", from);
    if (to) query = query.lte("issue_date", to);
    const { data, error } = await query.order("issue_date", { ascending: false }).limit(1000);
    if (error) return errorOutput("قسم عروض الأسعار غير متاح حاليًا.");
    const rows = (data ?? []) as Row[];
    return ok(
      {
        count: rows.length,
        byStatus: countBy(rows, "status"),
        totalByCurrency: sumByCurrency(rows, "grand_total", "currency_code"),
        note: "إجمالي العروض وليس إيرادات محققة.",
      },
      recentSources(rows, (row) => `عرض ${String(row.quote_number)}`, (row) => `/quotes/${String(row.id)}`),
    );
  }

  if (name === "sales_overview" || name === "purchases_overview") {
    const view = name === "sales_overview" ? "sales_invoice_archive" : "purchase_invoice_archive";
    const hrefBase = name === "sales_overview" ? "/sales" : "/purchases";
    let query = context.supabase
      .from(view)
      .select("id, invoice_number, issue_date, currency_code, source_grand_total, source_paid_total, outstanding_total, derived_status")
      .eq("organization_id", org);
    if (from) query = query.gte("issue_date", from);
    if (to) query = query.lte("issue_date", to);
    const { data, error } = await query.order("issue_date", { ascending: false }).limit(1000);
    if (error) return errorOutput("قسم الفواتير غير متاح حاليًا.");
    const rows = (data ?? []) as Row[];
    return ok(
      {
        count: rows.length,
        byStatus: countBy(rows, "derived_status"),
        totalByCurrency: sumByCurrency(rows, "source_grand_total", "currency_code"),
        paidByCurrency: sumByCurrency(rows, "source_paid_total", "currency_code"),
        outstandingByCurrency: sumByCurrency(rows, "outstanding_total", "currency_code"),
      },
      recentSources(rows, (row) => `فاتورة ${String(row.invoice_number)}`, (row) => `${hrefBase}/${String(row.id)}`),
    );
  }

  if (name === "customers_overview") {
    const { data, error } = await context.supabase.from("customers").select("is_active, created_at").eq("organization_id", org).limit(10000);
    if (error) return errorOutput("قسم العملاء غير متاح حاليًا.");
    const rows = (data ?? []) as Row[];
    const inPeriod = rows.filter((row) => {
      const day = String(row.created_at ?? "").slice(0, 10);
      return (!from || day >= from) && (!to || day <= to);
    });
    return ok({
      active: rows.filter((row) => row.is_active !== false).length,
      archived: rows.filter((row) => row.is_active === false).length,
      addedInPeriod: inPeriod.length,
    });
  }

  if (name === "products_overview") {
    const { data: products, error } = await context.supabase.from("products").select("is_active").eq("organization_id", org).limit(5000);
    if (error) return errorOutput("قسم المنتجات غير متاح حاليًا.");
    const { data: lines } = await context.supabase.from("quote_items").select("product_id").eq("organization_id", org).limit(20000);
    const list = (products ?? []) as Row[];
    return ok({
      active: list.filter((row) => row.is_active !== false).length,
      archived: list.filter((row) => row.is_active === false).length,
      quoteLinesLinkedToProducts: ((lines ?? []) as Row[]).filter((row) => row.product_id).length,
    });
  }

  if (name === "expenses_overview") {
    let query = context.supabase.from("expenses").select("expense_date, total_amount, remaining_total, payment_status, due_date, currency_code").eq("organization_id", org).is("archived_at", null);
    if (from) query = query.gte("expense_date", from);
    if (to) query = query.lte("expense_date", to);
    const { data, error } = await query.limit(5000);
    if (error) return errorOutput("قسم المصروفات غير مهيأ في قاعدة البيانات بعد.");
    const rows = (data ?? []) as Row[];
    const today = new Date().toISOString().slice(0, 10);
    const overdue = rows.filter((row) => row.due_date && String(row.due_date) < today && row.payment_status !== "paid");
    return ok({
      count: rows.length,
      byPaymentStatus: countBy(rows, "payment_status"),
      totalByCurrency: sumByCurrency(rows, "total_amount", "currency_code"),
      remainingByCurrency: sumByCurrency(rows, "remaining_total", "currency_code"),
      overdueCount: overdue.length,
    });
  }

  return errorOutput("أداة غير معروفة.");
}
