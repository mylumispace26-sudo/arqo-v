// أدوات القراءة التي يستخدمها Claude. كل أداة استعلام SELECT فقط، ومقيدة بمعرّف الشركة الحالية.
//
// قاعدة الخصوصية: ما يُعاد في "content" هو الذي يُرسل إلى Anthropic، ولذلك يقتصر على إجماليات وعدّادات
// ونسب مجمعة فقط. لا تحوي أي سجل فردي، ولا أسماء عملاء أو موردين أو منتجات، ولا أرقام سجلات،
// ولا معرّفات، ولا روابط، ولا بيانات اتصال. روابط المصادر ترجع في "sources" داخل البرنامج فقط.

import type { ClaudeTool } from "@/lib/assistant/claude-client";

export type AssistantSourceLink = { label: string; href: string };

export type ToolContext = {
  // عميل Supabase للمستخدم الحالي (يطبّق RLS تلقائيًا).
  supabase: {
    from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  organizationId: string;
};

// content: يُرسل إلى Anthropic. sources: يبقى داخل البرنامج ويُعرض للمستخدم.
export type ToolOutput = { content: string; sources: AssistantSourceLink[]; isError: boolean };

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
