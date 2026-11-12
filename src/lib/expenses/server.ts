import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { fromCents, paymentStatusFor, toCents, type PaymentStatus } from "@/lib/expenses/rules";

export type ExpenseRow = {
  id: string;
  expense_number: string;
  name: string;
  category_id: string | null;
  expense_date: string;
  due_date: string | null;
  currency_code: string;
  subtotal: string | number;
  tax_rate: string | number;
  tax_amount: string | number;
  total_amount: string | number;
  paid_total: string | number;
  remaining_total: string | number;
  payment_status: PaymentStatus;
  supplier_id: string | null;
  beneficiary_name: string | null;
  source: string;
  source_invoice_id: string | null;
  review_status: string;
  archived_at: string | null;
  expense_categories?: { name: string } | null;
  suppliers?: { name: string } | null;
};

export type ExpenseFilters = {
  query: string;
  categoryId?: string;
  paymentStatus?: PaymentStatus;
  supplierId?: string;
  from?: string;
  to?: string;
  archived: boolean;
  sort: "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
};

const expenseColumns =
  "id, expense_number, name, category_id, expense_date, due_date, currency_code, subtotal, tax_rate, tax_amount, total_amount, paid_total, remaining_total, payment_status, supplier_id, beneficiary_name, source, source_invoice_id, review_status, archived_at, expense_categories(name), suppliers(name)";

export async function listExpenses(filters: ExpenseFilters) {
  const context = await getQuoteWorkspace();
  const order =
    filters.sort === "date_asc"
      ? { column: "expense_date", ascending: true }
      : filters.sort === "amount_desc"
        ? { column: "total_amount", ascending: false }
        : filters.sort === "amount_asc"
          ? { column: "total_amount", ascending: true }
          : { column: "expense_date", ascending: false };

  let request = context.supabase
    .from("expenses")
    .select(expenseColumns)
    .eq("organization_id", context.organizationId)
    .order(order.column, { ascending: order.ascending })
    .order("created_at", { ascending: false })
    .limit(1000);

  // نزيل الرموز التي لها معنى في فلاتر PostgREST.
  const safe = filters.query.replace(/[,()%*\\]/g, " ").trim().slice(0, 100);
  if (safe) request = request.or(`name.ilike.%${safe}%,expense_number.ilike.%${safe}%,beneficiary_name.ilike.%${safe}%`);
  if (filters.categoryId) request = request.eq("category_id", filters.categoryId);
  if (filters.paymentStatus) request = request.eq("payment_status", filters.paymentStatus);
  if (filters.supplierId) request = request.eq("supplier_id", filters.supplierId);
  if (filters.from) request = request.gte("expense_date", filters.from);
  if (filters.to) request = request.lte("expense_date", filters.to);
  request = filters.archived ? request.not("archived_at", "is", null) : request.is("archived_at", null);

  const { data, error } = await request;
  if (error && isQuotesSchemaMissing(error)) return { ...context, schemaMissing: true as const, expenses: [] as ExpenseRow[] };
  if (error) throw new Error(`تعذر تحميل المصروفات: ${error.message}`);
  return { ...context, schemaMissing: false as const, expenses: (data ?? []) as unknown as ExpenseRow[] };
}

// مؤشرات الفترة: تُحسب من السجلات الفعلية فقط (غير المؤرشفة).
export async function expenseDashboard(range: { start: string; end: string; yearStart: string }) {
  const context = await getQuoteWorkspace();
  const { data, error } = await context.supabase
    .from("expenses")
    .select("expense_date, total_amount, paid_total, remaining_total, payment_status, due_date")
    .eq("organization_id", context.organizationId)
    .is("archived_at", null)
    .gte("expense_date", range.yearStart)
    .lte("expense_date", range.end)
    .limit(5000);
  if (error && isQuotesSchemaMissing(error)) return { ...context, schemaMissing: true as const, stats: null };
  if (error) throw new Error(`تعذر حساب المؤشرات: ${error.message}`);

  const today = range.end;
  const rows = data ?? [];
  const inPeriod = rows.filter((row) => row.expense_date >= range.start && row.expense_date <= range.end);
  const sum = (items: typeof rows, field: "total_amount" | "paid_total" | "remaining_total") =>
    fromCents(items.reduce((total, row) => total + (toCents(String(row[field])) ?? 0), 0));
  const overdue = rows.filter((row) => row.due_date && row.due_date < today && row.payment_status !== "paid");
  return {
    ...context,
    schemaMissing: false as const,
    stats: {
      periodTotal: sum(inPeriod, "total_amount"),
      yearTotal: sum(rows, "total_amount"),
      paid: sum(rows.filter((row) => row.payment_status === "paid"), "total_amount"),
      unpaid: sum(rows.filter((row) => row.payment_status !== "paid"), "remaining_total"),
      overdueCount: overdue.length,
      count: inPeriod.length,
    },
  };
}

export async function listCategories(includeInactive = false) {
  const context = await getQuoteWorkspace();
  let request = context.supabase
    .from("expense_categories")
    .select("id, name, is_default, is_active")
    .eq("organization_id", context.organizationId)
    .order("name")
    .limit(200);
  if (!includeInactive) request = request.eq("is_active", true);
  const { data, error } = await request;
  if (error && isQuotesSchemaMissing(error)) return { ...context, schemaMissing: true as const, categories: [] as { id: string; name: string; is_default: boolean; is_active: boolean }[] };
  if (error) throw new Error(`تعذر تحميل التصنيفات: ${error.message}`);
  return { ...context, schemaMissing: false as const, categories: data ?? [] };
}

export async function getExpenseDetails(id: string) {
  const context = await getQuoteWorkspace();
  const { data: expense, error } = await context.supabase
    .from("expenses")
    .select(`${expenseColumns}, description, notes, reference_number, archive_reason, source_invoice_id`)
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) return { ...context, schemaMissing: true as const, expense: null };
  if (error) throw new Error(`تعذر تحميل المصروف: ${error.message}`);
  if (!expense) return { ...context, schemaMissing: false as const, expense: null };

  const [payments, attachments, events] = await Promise.all([
    context.supabase
      .from("expense_payments")
      .select("id, amount, payment_date, payment_method, reference_number, notes, created_at")
      .eq("expense_id", id)
      .eq("organization_id", context.organizationId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false }),
    context.supabase
      .from("expense_attachments")
      .select("id, kind, file_path, file_name, content_type, size_bytes, created_at")
      .eq("expense_id", id)
      .eq("organization_id", context.organizationId)
      .order("created_at", { ascending: false }),
    context.supabase
      .from("expense_events")
      .select("id, event_type, details, created_at")
      .eq("expense_id", id)
      .eq("organization_id", context.organizationId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  for (const [label, result] of [["الدفعات", payments], ["المرفقات", attachments], ["السجل", events]] as const) {
    if (result.error) throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
  }
  return {
    ...context,
    schemaMissing: false as const,
    expense: expense as unknown as ExpenseRow & { description: string | null; notes: string | null; reference_number: string | null; archive_reason: string | null },
    payments: payments.data ?? [],
    attachments: attachments.data ?? [],
    events: events.data ?? [],
  };
}

// الدفعات تُجمع من السجل نفسه، لا من حقل يُكتب يدويًا.
export function paidFromPayments(payments: { amount: string | number }[]) {
  return fromCents(payments.reduce((total, payment) => total + (toCents(String(payment.amount)) ?? 0), 0));
}

export { paymentStatusFor };
