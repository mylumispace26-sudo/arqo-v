"use client";

import { useId } from "react";
import { findTemplateCustomer, type TemplateCustomer } from "@/lib/templates/customer-list";

// حقل اسم العميل: يختار من قائمة العملاء فقط، ويُرجع بيانات العميل المختار لتعبئة باقي الحقول.
export function TemplateCustomerField({
  label,
  customers,
  value,
  onChange,
}: {
  label: string;
  customers: TemplateCustomer[];
  value: string;
  onChange: (name: string, customer: TemplateCustomer | null) => void;
}) {
  const listId = useId();
  const listed = findTemplateCustomer(customers, value) !== null;

  return (
    <label>
      {label}
      <input
        autoComplete="off"
        list={listId}
        maxLength={180}
        onChange={(event) => onChange(event.target.value, findTemplateCustomer(customers, event.target.value))}
        placeholder="اختر العميل من القائمة"
        value={value}
      />
      <datalist id={listId}>
        {customers.map((customer) => (
          <option key={customer.id} value={customer.name} />
        ))}
      </datalist>
      {value.trim() && !listed && (
        <small className="muted">اختر العميل من القائمة. إن لم يكن موجودًا، أضفه أولًا من صفحة العملاء.</small>
      )}
      {customers.length === 0 && <small className="muted">لا يوجد عملاء بعد. أضف عميلًا من صفحة العملاء أولًا.</small>}
    </label>
  );
}
