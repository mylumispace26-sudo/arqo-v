"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { saveCustomer, type CustomerActionState } from "@/app/customers/actions";
import type { CustomerRow } from "@/lib/customers/server";
import type { CustomerFormInput } from "@/lib/customers/validation";

// الحقول المعروضة: الاسم والهاتف والمسؤول والعنوان مطلوبة، والبريد والرقم الضريبي والسجل التجاري اختيارية.
// الحقول الأخرى تبقى بقيمها المحفوظة دون عرض.
// للقراءة فقط عند غياب customers.edit (أو customers.create للعميل الجديد). الحماية الفعلية في RLS.
export function CustomerForm({ customer, readOnly = false }: { customer: CustomerRow | null; readOnly?: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState<CustomerFormInput>(() => toFormValues(customer));
  const [state, setState] = useState<CustomerActionState>({});
  const [pending, setPending] = useState(false);

  function update<K extends keyof CustomerFormInput>(key: K, value: CustomerFormInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setState({});
    const result = await saveCustomer(customer?.id ?? null, values);
    setPending(false);
    if (result.error) {
      setState(result);
      return;
    }
    if (result.id) router.push(`/customers/${result.id}`);
  }

  const errors = state.fieldErrors ?? {};
  return (
    <form className="product-form customer-form" onSubmit={submit} noValidate>
      <fieldset className="product-form-fields" disabled={readOnly}>
      {state.error && <p className="form-message error" role="alert">{state.error}</p>}
      <section className="product-form-section">
        <h3>البيانات الأساسية</h3>
        <div className="product-form-grid">
          <Field error={errors.name} label="اسم العميل *">
            <input maxLength={180} onChange={(event) => update("name", event.target.value)} required value={values.name} />
          </Field>
          <Field error={errors.phone} label="رقم العميل">
            <input autoComplete="tel" maxLength={40} onChange={(event) => update("phone", event.target.value)} value={values.phone} />
          </Field>
          <Field error={errors.contact_person} label="اسم المسؤول">
            <input maxLength={120} onChange={(event) => update("contact_person", event.target.value)} value={values.contact_person} />
          </Field>
          <Field error={errors.address} label="العنوان" wide>
            <textarea maxLength={1000} onChange={(event) => update("address", event.target.value)} rows={2} value={values.address} />
          </Field>
        </div>
      </section>

      <section className="product-form-section">
        <h3>بيانات اختيارية</h3>
        <div className="product-form-grid">
          <Field error={errors.email} label="البريد الإلكتروني">
            <input autoComplete="email" maxLength={320} onChange={(event) => update("email", event.target.value)} type="email" value={values.email} />
          </Field>
          <Field error={errors.tax_number} label="الرقم الضريبي">
            <input maxLength={80} onChange={(event) => update("tax_number", event.target.value)} value={values.tax_number} />
          </Field>
          <Field error={errors.commercial_registration} label="الرقم الموحد للسجل التجاري">
            <input maxLength={80} onChange={(event) => update("commercial_registration", event.target.value)} value={values.commercial_registration} />
          </Field>
        </div>
      </section>
      </fieldset>

      <div className="product-form-actions">
        <Link className="button" href={customer ? `/customers/${customer.id}` : "/customers"}>{readOnly ? "رجوع" : "إلغاء"}</Link>
        {!readOnly && (
          <button className="button button-primary" disabled={pending} type="submit">
            {pending ? "جارٍ الحفظ…" : customer ? "حفظ التعديلات" : "إضافة العميل"}
          </button>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  wide,
  children,
}: {
  label: string;
  error?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`product-field${wide ? " wide" : ""}${error ? " has-error" : ""}`}>
      <span>{label}</span>
      {children}
      {error && <small className="field-error">{error}</small>}
    </label>
  );
}

function toFormValues(customer: CustomerRow | null): CustomerFormInput {
  return {
    name: customer?.name ?? "",
    customer_type: customer?.customer_type ?? "business",
    is_active: customer?.is_active ?? true,
    trade_name: customer?.trade_name ?? "",
    email: customer?.email ?? "",
    phone: customer?.phone ?? "",
    contact_person: customer?.contact_person ?? "",
    website: customer?.website ?? "",
    country: customer?.country ?? "",
    city: customer?.city ?? "",
    address: customer?.address ?? "",
    tax_number: customer?.tax_number ?? "",
    commercial_registration: customer?.commercial_registration ?? "",
    national_address: customer?.national_address ?? "",
    notes: customer?.notes ?? "",
    tags: customer?.tags.join(", ") ?? "",
  };
}
