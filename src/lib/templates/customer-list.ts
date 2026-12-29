// بيانات العميل المستخدمة في النماذج الجاهزة. هذا الملف بدون استيراد للخادم، ليصلح للمكونات العميلة أيضًا.

export type TemplateCustomer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
};

// العميل يُعرف باسمه من قائمة العملاء؛ أي اسم لا يطابق قائمة العملاء لا يُقبل.
export function findTemplateCustomer(customers: TemplateCustomer[], name: string) {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return customers.find((customer) => customer.name.trim() === trimmed) ?? null;
}

// العنوان الكامل للعميل كما يظهر في النموذج (المدينة + العنوان)
export function templateCustomerAddress(customer: TemplateCustomer) {
  return [customer.address, customer.city].filter((part) => part && part.trim()).join(" - ");
}
