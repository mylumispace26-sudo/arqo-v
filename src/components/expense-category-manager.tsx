"use client";

import { useActionState } from "react";
import { saveExpenseCategory, type ExpenseState } from "@/app/expenses/actions";

const initial: ExpenseState = {};

export function ExpenseCategoryManager({ categories }: { categories: { id: string; name: string; is_default: boolean; is_active: boolean }[] }) {
  const [addState, addAction, addPending] = useActionState(saveExpenseCategory, initial);
  return (
    <div className="ex-categories">
      <form action={addAction} className="ex-inline-form">
        {addState.error && <p className="form-message error" role="alert">{addState.error}</p>}
        {addState.success && <p className="form-message success" role="status">{addState.success}</p>}
        <div className="ex-grid">
          <label className="ex-field wide">
            <span>تصنيف جديد</span>
            <input maxLength={120} minLength={2} name="name" required />
          </label>
        </div>
        <button className="qp-btn qp-btn-primary" disabled={addPending} type="submit">إضافة التصنيف</button>
      </form>

      <ul className="ex-list">
        {categories.map((category) => (
          <CategoryRow category={category} key={category.id} />
        ))}
      </ul>
    </div>
  );
}

function CategoryRow({ category }: { category: { id: string; name: string; is_default: boolean; is_active: boolean } }) {
  const [state, action, pending] = useActionState(saveExpenseCategory, initial);
  return (
    <li>
      <form action={action} className="ex-category-row">
        <input name="id" type="hidden" value={category.id} />
        <input className="ex-category-name" defaultValue={category.name} maxLength={120} minLength={2} name="name" />
        <label className="ex-check">
          <input defaultChecked={category.is_active} name="is_active" type="checkbox" value="1" />
          نشط
        </label>
        <button className="qp-btn" disabled={pending} type="submit">{pending ? "…" : "حفظ"}</button>
        {state.error && <span className="field-error">{state.error}</span>}
        {category.is_default && <small className="qp-muted">تصنيف افتراضي</small>}
      </form>
    </li>
  );
}
