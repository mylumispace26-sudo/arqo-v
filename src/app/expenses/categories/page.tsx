import Link from "next/link";
import { connection } from "next/server";
import { ExpenseCategoryManager } from "@/components/expense-category-manager";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { listCategories } from "@/lib/expenses/server";
import { canManageExpense } from "@/lib/expenses/rules";

export const instant = false;

export default async function ExpenseCategoriesPage() {
  await connection();
  const data = await listCategories(true);
  const allowed = canManageExpense(data);

  return (
    <QuoteWorkspace activeSection="expenses" companyName={data.organizationName} displayName={data.displayName} email={data.email} title="تصنيفات المصروفات">
      <p className="ex-back"><Link href="/expenses">← المصروفات</Link></p>
      <div className="qp-page-head">
        <div>
          <p className="qp-kicker">الإعدادات</p>
          <h2>تصنيفات المصروفات</h2>
          <p className="qp-sub">التصنيف المرتبط بمصروفات سابقة لا يُحذف، ويمكن تعطيله فقط.</p>
        </div>
      </div>
      <section className="qp-table-card ex-panel">
        {allowed ? (
          <ExpenseCategoryManager categories={data.categories} />
        ) : (
          <p className="ex-empty-note">إدارة التصنيفات للمالك والمدير والمسؤول فقط.</p>
        )}
      </section>
    </QuoteWorkspace>
  );
}
