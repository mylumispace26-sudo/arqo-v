"use client";

import { useActionState } from "react";
import { updateOrganizationBankDetails, type FormState } from "@/app/actions";

const initialState: FormState = {};

export function CompanyBankDetailsForm({
  bankName,
  bankAccountName,
  bankAccountNumber,
  bankIban,
  canManage,
}: {
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIban: string;
  canManage: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    updateOrganizationBankDetails,
    initialState,
  );

  return (
    <form action={formAction} className="account-form company-bank-form">
      <fieldset disabled={!canManage || pending}>
        <label>
          اسم الحساب
          <input defaultValue={bankAccountName} maxLength={160} name="bank_account_name" placeholder="مثال: مؤسسة مدماك فيجن للتجارة" />
        </label>
        <label>
          اسم البنك
          <input defaultValue={bankName} maxLength={160} name="bank_name" placeholder="مثال: بنك الراجحي" />
        </label>
        <label>
          رقم الحساب
          <input defaultValue={bankAccountNumber} dir="ltr" inputMode="numeric" maxLength={64} name="bank_account_number" />
        </label>
        <label>
          رقم الآيبان
          <input defaultValue={bankIban} dir="ltr" maxLength={40} name="bank_iban" placeholder="SA00 0000 0000 0000 0000 0000" />
        </label>
      </fieldset>
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      {canManage && (
        <button className="button button-primary" disabled={pending}>
          {pending ? "جارٍ الحفظ..." : "حفظ البيانات البنكية"}
        </button>
      )}
    </form>
  );
}
