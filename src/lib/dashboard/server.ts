import type { SupabaseClient } from "@supabase/supabase-js";

// بيانات لوحة المعلومات الفعلية من قاعدة البيانات. كل استعلام مستقل: إن غاب جدول يظهر قسمه كـ "غير مهيأ"
// بدلًا من أن يوقف الصفحة أو يعرض أرقامًا صفرية مضللة.

export type Section<T> = { available: true; value: T } | { available: false };

export type QuoteRecent = {
  id: string;
  quote_number: string;
  status: string;
  grand_total: string | number;
  currency_code: string;
  issue_date: string;
  customer_snapshot: { name?: string } | null;
};

export type InvoiceRecent = {
  id: string;
  invoice_number: string;
  issue_date: string;
  source_grand_total: string | number;
  currency_code: string;
  customer_snapshot?: { name?: string } | null;
  supplier_snapshot?: { name?: string } | null;
};

export type ActivityRecent = {
  id: string;
  action: string;
  entity_type: string;
  created_at: string;
};

export type DashboardData = {
  quotes: Section<{ total: number; pending: number; recent: QuoteRecent[] }>;
  sales: Section<{ total: number; recent: InvoiceRecent[] }>;
  purchases: Section<{ total: number; recent: InvoiceRecent[] }>;
  customers: Section<{ total: number }>;
  products: Section<{ total: number }>;
  activity: Section<ActivityRecent[]>;
};

type QueryResult = { data: unknown; error: { code?: string; message: string } | null; count?: number | null };

async function section<R>(build: () => PromiseLike<QueryResult>, value: (result: QueryResult) => R): Promise<Section<R>> {
  const result = await build();
  if (result.error) return { available: false };
  return { available: true, value: value(result) };
}

export async function loadDashboard(supabase: SupabaseClient, organizationId: string): Promise<DashboardData> {
  const [quotes, sales, purchases, customers, products, activity] = await Promise.all([
    Promise.all([
      section(
        () => supabase.from("quotes").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
        (r) => r.count ?? 0,
      ),
      section(
        () =>
          supabase
            .from("quotes")
            .select("id", { count: "exact", head: true })
            .eq("organization_id", organizationId)
            .eq("status", "sent"),
        (r) => r.count ?? 0,
      ),
      section(
        () =>
          supabase
            .from("quotes")
            .select("id, quote_number, status, grand_total, currency_code, issue_date, customer_snapshot")
            .eq("organization_id", organizationId)
            .order("created_at", { ascending: false })
            .limit(5),
        (r) => (r.data ?? []) as QuoteRecent[],
      ),
    ]).then(([total, pending, recent]) => {
      if (!total.available || !pending.available || !recent.available) return { available: false as const };
      return { available: true as const, value: { total: total.value, pending: pending.value, recent: recent.value } };
    }),
    Promise.all([
      section(
        () => supabase.from("sales_invoice_archive").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
        (r) => r.count ?? 0,
      ),
      section(
        () =>
          supabase
            .from("sales_invoice_archive")
            .select("id, invoice_number, issue_date, source_grand_total, currency_code, customer_snapshot")
            .eq("organization_id", organizationId)
            .order("issue_date", { ascending: false })
            .limit(5),
        (r) => (r.data ?? []) as InvoiceRecent[],
      ),
    ]).then(([total, recent]) => {
      if (!total.available || !recent.available) return { available: false as const };
      return { available: true as const, value: { total: total.value, recent: recent.value } };
    }),
    Promise.all([
      section(
        () => supabase.from("purchase_invoice_archive").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
        (r) => r.count ?? 0,
      ),
      section(
        () =>
          supabase
            .from("purchase_invoice_archive")
            .select("id, invoice_number, issue_date, source_grand_total, currency_code, supplier_snapshot")
            .eq("organization_id", organizationId)
            .order("issue_date", { ascending: false })
            .limit(5),
        (r) => (r.data ?? []) as InvoiceRecent[],
      ),
    ]).then(([total, recent]) => {
      if (!total.available || !recent.available) return { available: false as const };
      return { available: true as const, value: { total: total.value, recent: recent.value } };
    }),
    section(
      () => supabase.from("customers").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
      (r) => ({ total: r.count ?? 0 }),
    ),
    section(
      () => supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
      (r) => ({ total: r.count ?? 0 }),
    ),
    section(
      () =>
        supabase
          .from("audit_logs")
          .select("id, action, entity_type, created_at")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: false })
          .limit(6),
      (r) => (r.data ?? []) as ActivityRecent[],
    ),
  ]);

  return { quotes, sales, purchases, customers, products, activity };
}
