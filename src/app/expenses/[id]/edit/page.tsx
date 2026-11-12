import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ExpenseForm } from "@/components/expense-form";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getExpenseDetails, listCategories } from "@/lib/expenses/server";
import { canManageExpense } from "@/lib/expenses/rules";

export const instant = false;

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();

  const data = await getExpenseDetails(id);
  if (!data.expense) notFound();
  const categories = await listCategories(false);
  const { data: suppliers } = await data.supabase
    .from("suppliers")
    .select("id, name")
    .eq("organization_id", data.organizationId)
    .order("name")
    .limit(500);

  const { expense } = data;
  const allowed = canManageExpense(data) && !expense.archived_at;

  return (
    <QuoteWorkspace activeSection="expenses" companyName={data.organizationName} displayName={data.displayName} email={data.email} title={`تعديل ${expense.name}`}>
      <p className="ex-back"><Link href={`/expenses/${id}`}>← تفاصيل المصروف</Link></p>
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">{expense.expense_number}</p>
          <h2>تعديل المصروف</h2>
          <p className="qp-sub">التعديل لا يغيّر الدفعات المسجلة، ولا يُسمح بأن يقل الإجمالي عن المدفوع.</p>
        </div>
      </div>
      {!allowed ? (
        <p className="form-message error" role="alert">
          {expense.archived_at ? "المصروف مؤرشف ولا يُعدَّل. استعده أولًا." : "تعديل المصروفات للمالك والمدير والمسؤول فقط."}
        </p>
      ) : (
        <ExpenseForm
          categories={categories.categories.map((category) => ({ id: category.id, name: category.name }))}
          currencyCode={expense.currency_code}
          defaults={{
            name: expense.name,
            categoryId: expense.category_id ?? "",
            description: expense.description ?? "",
            expenseDate: expense.expense_date,
            dueDate: expense.due_date ?? "",
            subtotal: String(expense.subtotal),
            taxRate: String(expense.tax_rate),
            supplierId: expense.supplier_id ?? "",
            beneficiaryName: expense.beneficiary_name ?? "",
            referenceNumber: expense.reference_number ?? "",
            notes: expense.notes ?? "",
            currencyCode: expense.currency_code,
          }}
          expenseId={id}
          suppliers={suppliers ?? []}
        />
      )}
    </QuoteWorkspace>
  );
}
