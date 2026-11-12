"use client";

import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import { createExpense, updateExpense, type ExpenseState } from "@/app/expenses/actions";
import { calculateExpenseAmounts } from "@/lib/expenses/rules";

export type ExpenseDefaults = {
  name: string;
  categoryId: string;
  description: string;
  expenseDate: string;
  dueDate: string;
  subtotal: string;
  taxRate: string;
  supplierId: string;
  beneficiaryName: string;
  referenceNumber: string;
  notes: string;
  currencyCode: string;
  sourceInvoiceId?: string;
  sourceLabel?: string;
};

const initial: ExpenseState = {};

export function ExpenseForm({
  expenseId,
  defaults,
  categories,
  suppliers,
  currencyCode,
}: {
  expenseId: string | null;
  defaults: ExpenseDefaults;
  categories: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  currencyCode: string;
}) {
  const action = expenseId ? updateExpense.bind(null, expenseId) : createExpense;
  const [state, formAction, pending] = useActionState(action, initial);
  const [subtotal, setSubtotal] = useState(defaults.subtotal);
  const [taxRate, setTaxRate] = useState(defaults.taxRate || "0");
  const amounts = calculateExpenseAmounts({ subtotal, taxRate });
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="ex-form" noValidate>
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
          {state.id && !expenseId && (
            <>
              {" "}
              <Link href={`/expenses/${state.id}`}>فتح المصروف</Link>
            </>
          )}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      {defaults.sourceInvoiceId && (
        <input name="source_invoice_id" type="hidden" value={defaults.sourceInvoiceId} />
      )}
      {defaults.sourceLabel && (
        <p className="ex-source">مصدر السجل: {defaults.sourceLabel}. المبلغ يُراجَع قبل الحفظ.</p>
      )}

      <FormSection title="البيانات الأساسية">
        <div className="ex-grid">
          <Field label="اسم المصروف" error={errors.name} wide>
            <input defaultValue={defaults.name} maxLength={180} name="name" required />
          </Field>
          <Field label="التصنيف" error={errors.categoryId}>
            <select defaultValue={defaults.categoryId} name="category_id">
              <option value="">بدون تصنيف</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </Field>
          <Field label="المورد" error={errors.supplierId}>
            <select defaultValue={defaults.supplierId} name="supplier_id">
              <option value="">بدون مورد</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
              ))}
            </select>
          </Field>
          <Field label="تاريخ المصروف" error={errors.expenseDate}>
            <input defaultValue={defaults.expenseDate} name="expense_date" required type="date" />
          </Field>
          <Field label="تاريخ الاستحقاق" error={errors.dueDate}>
            <input defaultValue={defaults.dueDate} name="due_date" type="date" />
          </Field>
          <Field label="الوصف" error={errors.description} wide>
            <textarea defaultValue={defaults.description} maxLength={5000} name="description" rows={2} />
          </Field>
        </div>
      </FormSection>

      <FormSection title="المبالغ">
        <div className="ex-grid">
          <Field label="المبلغ قبل الضريبة" error={errors.subtotal}>
            <input inputMode="decimal" name="subtotal" onChange={(event) => setSubtotal(event.target.value)} required value={subtotal} />
          </Field>
          <Field label="نسبة الضريبة %" error={errors.taxRate}>
            <input inputMode="decimal" name="tax_rate" onChange={(event) => setTaxRate(event.target.value)} value={taxRate} />
          </Field>
          <Field label="العملة" error={errors.currencyCode}>
            <input defaultValue={defaults.currencyCode || currencyCode} maxLength={3} name="currency_code" />
          </Field>
          <div className="ex-totals">
            <span>الضريبة: <strong>{amounts ? amounts.taxAmount.toFixed(2) : "—"}</strong></span>
            <span>الإجمالي شامل الضريبة: <strong>{amounts ? amounts.totalAmount.toFixed(2) : "—"}</strong></span>
          </div>
        </div>
      </FormSection>

      <FormSection title="الجهة والمرجع">
        <div className="ex-grid">
          <Field label="اسم المستفيد" error={errors.beneficiaryName}>
            <input defaultValue={defaults.beneficiaryName} maxLength={180} name="beneficiary_name" />
          </Field>
          <Field label="رقم الفاتورة أو المستند" error={errors.referenceNumber}>
            <input defaultValue={defaults.referenceNumber} maxLength={100} name="reference_number" />
          </Field>
          <Field label="ملاحظات" error={errors.notes} wide>
            <textarea defaultValue={defaults.notes} maxLength={5000} name="notes" rows={2} />
          </Field>
        </div>
      </FormSection>

      <div className="ex-actions">
        <Link className="qp-btn" href={expenseId ? `/expenses/${expenseId}` : "/expenses"}>إلغاء</Link>
        <button className="qp-btn qp-btn-primary" disabled={pending} type="submit">
          {pending ? "جارٍ الحفظ…" : expenseId ? "حفظ التعديلات" : "حفظ المصروف"}
        </button>
      </div>
    </form>
  );
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ex-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, error, wide, children }: { label: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`ex-field${wide ? " wide" : ""}${error ? " has-error" : ""}`}>
      <span>{label}</span>
      {children}
      {error && <small className="field-error">{error}</small>}
    </label>
  );
}
