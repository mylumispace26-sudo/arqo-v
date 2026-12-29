"use client";

import { useId } from "react";
import { findTemplateCustomer, type TemplateCustomer } from "@/lib/templates/customer-list";

// حقل اسم العميل: يقترح من قائمة العملاء، ويقبل اسمًا جديدًا. إذا طابق اسمًا من القائمة يُرجع بيانات العميل لتعبئة باقي الحقول.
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

  return (
    <label>
      {label}
      <input
        autoComplete="off"
        list={listId}
        maxLength={180}
        onChange={(event) => onChange(event.target.value, findTemplateCustomer(customers, event.target.value))}
        placeholder="اكتب اسمًا جديدًا أو اختر من العملاء"
        value={value}
      />
      <datalist id={listId}>
        {customers.map((customer) => (
          <option key={customer.id} value={customer.name} />
        ))}
      </datalist>
    </label>
  );
}
