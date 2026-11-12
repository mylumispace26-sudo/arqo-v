import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";

export type CustomerRow = {
  id: string;
  name: string;
  customer_type: "individual" | "business";
  is_active: boolean;
  trade_name: string | null;
  email: string | null;
  phone: string | null;
  contact_person: string | null;
  website: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  tax_number: string | null;
  commercial_registration: string | null;
  national_address: string | null;
  notes: string | null;
  tags: string[];
  source_system: "manual" | "daftra" | "other";
  source_customer_id: string | null;
  created_at: string;
  updated_at: string;
};

export type CustomerSummary = {
  quote_count: number;
  sales_invoice_count: number;
  invoice_currency_code: string | null;
  invoice_total: string | number | null;
  paid_total: string | number | null;
  outstanding_total: string | number | null;
  last_interaction: string | null;
};

type CustomerSummaryRpcRow = {
  customer_id: string;
  quote_count: number | string;
  sales_invoice_count: number | string;
  invoice_currency_code: string | null;
  invoice_total: string | number | null;
  paid_total: string | number | null;
  outstanding_total: string | number | null;
  last_interaction: string | null;
};

export async function getCustomerList({
  query,
  customerType,
  status,
}: {
  query: string;
  customerType: "individual" | "business" | "";
  status: "active" | "archived" | "all";
}) {
  const context = await getQuoteWorkspace();
  let customerQuery = context.supabase
    .from("customers")
    .select(
      "id, name, customer_type, is_active, trade_name, email, phone, contact_person, website, country, city, address, tax_number, commercial_registration, national_address, notes, tags, source_system, source_customer_id, created_at, updated_at",
    )
    .eq("organization_id", context.organizationId)
    .order("name")
    .limit(1000);
  const safeQuery = query.replace(/[,()%*\\]/g, " ").trim().slice(0, 100);
  if (safeQuery) {
    customerQuery = customerQuery.or(
      `name.ilike.%${safeQuery}%,trade_name.ilike.%${safeQuery}%,phone.ilike.%${safeQuery}%,email.ilike.%${safeQuery}%,tax_number.ilike.%${safeQuery}%`,
    );
  }
  if (customerType) customerQuery = customerQuery.eq("customer_type", customerType);
  if (status === "active") customerQuery = customerQuery.eq("is_active", true);
  if (status === "archived") customerQuery = customerQuery.eq("is_active", false);

  const [customersResult, summariesResult] = await Promise.all([
    customerQuery,
    context.supabase.rpc("get_customer_transaction_summaries", {
      target_organization_id: context.organizationId,
    }),
  ]);
  if (customersResult.error && isQuotesSchemaMissing(customersResult.error)) {
    return {
      ...context,
      schemaMissing: true as const,
      customers: [] as CustomerRow[],
      summaries: new Map<string, CustomerSummary>(),
      summariesUnavailable: true,
    };
  }
  if (customersResult.error) {
    throw new Error(`تعذر تحميل العملاء: ${customersResult.error.message}`);
  }
  if (summariesResult.error && !isQuotesSchemaMissing(summariesResult.error)) {
    throw new Error(`تعذر تحميل ملخص تعاملات العملاء: ${summariesResult.error.message}`);
  }

  const summaries = new Map<string, CustomerSummary>();
  const summaryRows = (summariesResult.data ?? []) as CustomerSummaryRpcRow[];
  for (const summary of summaryRows) {
    summaries.set(summary.customer_id, {
      quote_count: Number(summary.quote_count),
      sales_invoice_count: Number(summary.sales_invoice_count),
      invoice_currency_code: summary.invoice_currency_code,
      invoice_total: summary.invoice_total,
      paid_total: summary.paid_total,
      outstanding_total: summary.outstanding_total,
      last_interaction: summary.last_interaction,
    });
  }
  return {
    ...context,
    schemaMissing: false as const,
    customers: (customersResult.data ?? []) as CustomerRow[],
    summaries,
    summariesUnavailable: Boolean(summariesResult.error),
  };
}

export async function getCustomerFormContext(customerId?: string) {
  const context = await getQuoteWorkspace();
  if (!customerId) {
    const { error } = await context.supabase
      .from("customers")
      .select("id, customer_type, is_active, trade_name, source_system, source_customer_id")
      .eq("organization_id", context.organizationId)
      .limit(0);
    if (error && isQuotesSchemaMissing(error)) {
      return { ...context, schemaMissing: true as const, customer: null };
    }
    if (error) throw new Error(`تعذر التحقق من إعداد قاعدة بيانات العملاء: ${error.message}`);
    return { ...context, schemaMissing: false as const, customer: null };
  }
  const { data: customer, error } = await context.supabase
    .from("customers")
    .select(
      "id, name, customer_type, is_active, trade_name, email, phone, contact_person, website, country, city, address, tax_number, commercial_registration, national_address, notes, tags, source_system, source_customer_id, created_at, updated_at",
    )
    .eq("id", customerId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  if (error && isQuotesSchemaMissing(error)) {
    return { ...context, schemaMissing: true as const, customer: null };
  }
  if (error) throw new Error(`تعذر تحميل بيانات العميل: ${error.message}`);
  return {
    ...context,
    schemaMissing: false as const,
    customer: customer as CustomerRow | null,
  };
}

export async function getCustomerDetails(customerId: string) {
  const context = await getQuoteWorkspace();
  const customerQuery = context.supabase
    .from("customers")
    .select(
      "id, name, customer_type, is_active, trade_name, email, phone, contact_person, website, country, city, address, tax_number, commercial_registration, national_address, notes, tags, source_system, source_customer_id, created_at, updated_at",
    )
    .eq("id", customerId)
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  const summaryQuery = context.supabase.rpc("get_customer_transaction_summaries", {
    target_organization_id: context.organizationId,
  });
  const [customerResult, summaryResult] = await Promise.all([customerQuery, summaryQuery]);
  if (customerResult.error && isQuotesSchemaMissing(customerResult.error)) {
    return { ...context, schemaMissing: true as const };
  }
  if (customerResult.error) throw new Error(`تعذر تحميل العميل: ${customerResult.error.message}`);
  if (summaryResult.error && !isQuotesSchemaMissing(summaryResult.error)) {
    throw new Error(`تعذر تحميل ملخص تعاملات العميل: ${summaryResult.error.message}`);
  }
  if (!customerResult.data) {
    return { ...context, schemaMissing: false as const, customer: null };
  }

  const [quotesResult, invoicesResult, notesResult] = await Promise.all([
    context.supabase
      .from("quotes")
      .select("id, quote_number, status, issue_date, expiry_date, currency_code, grand_total")
      .eq("organization_id", context.organizationId)
      .eq("customer_id", customerId)
      .order("issue_date", { ascending: false })
      .limit(200),
    context.supabase
      .from("sales_invoice_archive")
      .select("id, source, source_invoice_id, invoice_number, source_status, derived_status, issue_date, currency_code, source_grand_total, source_paid_total, outstanding_total, source_document_url")
      .eq("organization_id", context.organizationId)
      .eq("customer_id", customerId)
      .order("issue_date", { ascending: false })
      .limit(200),
    context.supabase
      .from("customer_notes")
      .select("id, content, created_at, updated_at")
      .eq("organization_id", context.organizationId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  for (const [label, result] of [
    ["عروض الأسعار", quotesResult],
    ["فواتير المبيعات", invoicesResult],
    ["ملاحظات العميل", notesResult],
  ] as const) {
    if (result.error) {
      if (isQuotesSchemaMissing(result.error)) {
        return { ...context, schemaMissing: true as const };
      }
      throw new Error(`تعذر تحميل ${label}: ${result.error.message}`);
    }
  }

  const summary = ((summaryResult.data ?? []) as CustomerSummaryRpcRow[]).find(
    (row) => row.customer_id === customerId,
  );
  return {
    ...context,
    schemaMissing: false as const,
    customer: customerResult.data as CustomerRow,
    summary: summaryResult.error ? null : summary
      ? {
          quote_count: Number(summary.quote_count),
          sales_invoice_count: Number(summary.sales_invoice_count),
          invoice_currency_code: summary.invoice_currency_code,
          invoice_total: summary.invoice_total,
          paid_total: summary.paid_total,
          outstanding_total: summary.outstanding_total,
          last_interaction: summary.last_interaction,
        }
      : {
          quote_count: 0,
          sales_invoice_count: 0,
          invoice_currency_code: null,
          invoice_total: null,
          paid_total: null,
          outstanding_total: null,
          last_interaction: null,
        },
    summaryUnavailable: Boolean(summaryResult.error),
    quotes: quotesResult.data ?? [],
    invoices: invoicesResult.data ?? [],
    notes: notesResult.data ?? [],
  };
}
