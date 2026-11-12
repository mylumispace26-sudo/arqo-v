"use client";

import { useActionState, useState } from "react";
import { approveExpense, archiveExpense, recordExpensePayment, uploadExpenseAttachment, type ExpenseState } from "@/app/expenses/actions";

const initial: ExpenseState = {};

function Notice({ state }: { state: ExpenseState }) {
  if (state.error) return <p className="form-message error" role="alert">{state.error}</p>;
  if (state.success) return <p className="form-message success" role="status">{state.success}</p>;
  return null;
}

// معرّف الطلب يبقى كما هو بين النقرات والمحاولات، ويتغيّر بعد كل دفعة ناجحة.
// بهذا تُعامَل إعادة الإرسال (نقرة مزدوجة) كطلب واحد، ولا تُكرَّر الدفعة.
export function PaymentForm({ expenseId, remaining, currency }: { expenseId: string; remaining: number; currency: string }) {
  const action = recordExpensePayment.bind(null, expenseId);
  const [state, formAction, pending] = useActionState(action, initial);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [seenSuccess, setSeenSuccess] = useState<ExpenseState | null>(null);
  if (state.success && state !== seenSuccess) {
    setSeenSuccess(state);
    setRequestId(crypto.randomUUID());
  }
  return (
    <form action={formAction} className="ex-inline-form">
      <input name="request_id" type="hidden" value={requestId} />
      <Notice state={state} />
      <div className="ex-grid">
        <label className="ex-field">
          <span>المبلغ ({currency})</span>
          <input inputMode="decimal" max={remaining} name="amount" placeholder={`حتى ${remaining.toFixed(2)}`} required />
        </label>
        <label className="ex-field">
          <span>تاريخ الدفع</span>
          <input name="payment_date" required type="date" />
        </label>
        <label className="ex-field">
          <span>طريقة الدفع</span>
          <input maxLength={80} name="payment_method" placeholder="تحويل، نقدًا، بطاقة..." />
        </label>
        <label className="ex-field">
          <span>المرجع</span>
          <input maxLength={100} name="reference_number" />
        </label>
        <label className="ex-field wide">
          <span>ملاحظات</span>
          <input maxLength={2000} name="notes" />
        </label>
      </div>
      <button className="qp-btn qp-btn-primary" disabled={pending || remaining <= 0} type="submit">
        {pending ? "جارٍ التسجيل…" : "تسجيل الدفعة"}
      </button>
      <p className="ex-hint">كل دفعة تُضاف كسجل جديد، ولا تُعدَّل الدفعات السابقة.</p>
    </form>
  );
}

export function AttachmentForm({ expenseId }: { expenseId: string }) {
  const action = uploadExpenseAttachment.bind(null, expenseId);
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form action={formAction} className="ex-inline-form">
      <Notice state={state} />
      <div className="ex-grid">
        <label className="ex-field">
          <span>نوع المرفق</span>
          <select name="kind">
            <option value="invoice_pdf">فاتورة PDF</option>
            <option value="receipt_image">صورة إيصال</option>
            <option value="other">مستند آخر</option>
          </select>
        </label>
        <label className="ex-field wide">
          <span>الملف (PDF أو صورة، حتى 10 ميغابايت)</span>
          <input accept="application/pdf,image/jpeg,image/png,image/webp" name="file" required type="file" />
        </label>
      </div>
      <button className="qp-btn" disabled={pending} type="submit">
        {pending ? "جارٍ الرفع…" : "إرفاق الملف"}
      </button>
    </form>
  );
}

export function ApproveButton({ expenseId }: { expenseId: string }) {
  const [state, setState] = useState<ExpenseState>({});
  const [pending, setPending] = useState(false);
  async function approve() {
    setPending(true);
    setState(await approveExpense(expenseId));
    setPending(false);
  }
  return (
    <>
      <button className="qp-btn qp-btn-primary" disabled={pending} onClick={approve} type="button">
        {pending ? "جارٍ الاعتماد…" : "اعتماد المصروف"}
      </button>
      <Notice state={state} />
    </>
  );
}

export function ArchiveForm({ expenseId }: { expenseId: string }) {
  const action = archiveExpense.bind(null, expenseId);
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form action={formAction} className="ex-inline-form">
      <Notice state={state} />
      <label className="ex-field">
        <span>سبب الأرشفة</span>
        <input maxLength={500} minLength={3} name="reason" required />
      </label>
      <button className="qp-btn" disabled={pending} onClick={(event) => {
        if (!window.confirm("أرشفة المصروف؟ يبقى سجله ودفعاته، ويُخفى من القائمة الافتراضية.")) event.preventDefault();
      }} type="submit">
        {pending ? "جارٍ الأرشفة…" : "أرشفة المصروف"}
      </button>
    </form>
  );
}
