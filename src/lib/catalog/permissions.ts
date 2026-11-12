// صلاحيات المنتجات والعملاء على الواجهة. تطابق مفاتيح الكتالوج (products.* و customers.*)
// التي تفحصها قاعدة البيانات عبر has_permission. الحماية الفعلية في الخادم وRLS؛ هذه الدوال للعرض فقط.
export type CatalogActor = {
  role?: string | null;
  permissions?: readonly string[] | null;
};

function can(actor: CatalogActor | null | undefined, key: string) {
  if (!actor) return false;
  if (actor.role === "owner") return true;
  return (actor.permissions ?? []).includes(key);
}

export const canViewProducts = (actor: CatalogActor | null | undefined) => can(actor, "products.view");
export const canCreateProduct = (actor: CatalogActor | null | undefined) => can(actor, "products.create");
export const canEditProduct = (actor: CatalogActor | null | undefined) => can(actor, "products.edit");
export const canDeleteProduct = (actor: CatalogActor | null | undefined) => can(actor, "products.delete");

export const canViewCustomers = (actor: CatalogActor | null | undefined) => can(actor, "customers.view");
export const canCreateCustomer = (actor: CatalogActor | null | undefined) => can(actor, "customers.create");
export const canEditCustomer = (actor: CatalogActor | null | undefined) => can(actor, "customers.edit");
export const canDeleteCustomer = (actor: CatalogActor | null | undefined) => can(actor, "customers.delete");
