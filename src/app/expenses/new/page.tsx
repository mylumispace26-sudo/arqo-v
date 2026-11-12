import Link from "next/link";
import { connection } from "next/server";
import { ExpenseForm, type ExpenseDefaults } from "@/components/expense-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { listCategories } from "@/lib/expenses/server";
import { canCreateExpense } from "@/lib/expenses/rules";

export const instant = false;

export default async function NewExpensePage({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  await connection();
  const params = await searchParams;
  const context = await getQuoteWorkspace();
  const categories = await listCategories(false);

  const { data: suppliers } = await context.supabase
    .from("suppliers")
    .select("id, name")
    .eq("organization_id", context.organizationId)
    .order("name")
    .limit(500);

  const defaults: ExpenseDefaults = {
    name: "",
    categoryId: "",
    description: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    dueDate: "",
    subtotal: "",
    taxRate: "15",
    supplierId: "",
    beneficiaryName: "",
    referenceNumber: "",
    notes: "",
    currencyCode: "SAR",
  };

  let linkNotice: { id: string; number: string } | null = null;
  let invoiceDefaults: Partial<ExpenseDefaults> | null = null;
  const invoiceId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(params.invoice ?? "") ? params.invoice! : null;
  if (invoiceId) {
    const { data: invoice } = await context.supabase
      .from("purchase_invoice_archive")
      .select("id, invoice_number, issue_date, due_date, source_subtotal, source_tax_total, source_grand_total, currency_code, supplier_id, supplier_snapshot")
      .eq("id", invoiceId)
      .eq("organization_id", context.organizationId)
      .maybeSingle();
    const { data: existing } = await context.supabase
      .from("expenses")
      .select("id, expense_number")
      .eq("organization_id", context.organizationId)
      .eq("source_invoice_id", invoiceId)
      .limit(1);
    if (existing?.length) linkNotice = { id: existing[0].id, number: existing[0].expense_number };
    if (invoice) {
      const subtotal = Number(invoice.source_subtotal);
      const tax = Number(invoice.source_tax_total);
      const rate = subtotal > 0 ? Math.round((tax / subtotal) * 10000) / 100 : 15;
      invoiceDefaults = {
        name: `فاتورة مشتريات ${invoice.invoice_number}`,
        expenseDate: invoice.issue_date,
        dueDate: invoice.due_date ?? "",
        subtotal: subtotal.toFixed(2),
        taxRate: String(rate),
        supplierId: invoice.supplier_id ?? "",
        beneficiaryName: invoice.supplier_snapshot?.name ?? "",
        referenceNumber: invoice.invoice_number,
        currencyCode: invoice.currency_code,
        sourceInvoiceId: invoice.id,
        sourceLabel: `فاتورة مشتريات ${invoice.invoice_number}`,
      };
    }
  }

  const canCreate = canCreateExpense(context);

  return (
    <QuoteWorkspace activeSection="expenses" companyName={context.organizationName} displayName={context.displayName} email={context.email} title="مصروف جديد">
      <p className="ex-back"><Link href="/expenses">← المصروفات</Link></p>
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">مصروف جديد</p>
          <h2>تسجيل مصروف</h2>
          <p className="qp-sub">المصروف الجديد يُحفظ بحالة &quot;قيد الاعتماد&quot; حتى يراجعه المدير.</p>
        </div>
      </div>

      {linkNotice && (
        <p className="form-message error" role="alert">
          هذه الفاتورة مرتبطة بالمصروف {linkNotice.number} بالفعل. لا يُسجَّل المبلغ مرتين. <Link href={`/expenses/${linkNotice.id}`}>فتح المصروف</Link>
        </p>
      )}

      {!canCreate ? (
        <p className="form-message error" role="alert">لا تملك صلاحية إضافة مصروفات في هذه الشركة.</p>
      ) : invoiceId && !invoiceDefaults ? (
        <p className="form-message error" role="alert">الفاتورة غير موجودة أو لا تملك صلاحية الوصول إليها.</p>
      ) : linkNotice ? null : (
        <ExpenseForm
          categories={categories.categories.map((category) => ({ id: category.id, name: category.name }))}
          currencyCode="SAR"
          defaults={{ ...defaults, ...(invoiceDefaults ?? {}) }}
          expenseId={null}
          suppliers={suppliers ?? []}
        />
      )}
    </QuoteWorkspace>
  );
}
