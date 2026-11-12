// صلاحيات فريق العمل: الكتالوج والقوالب الجاهزة وفحصها في الواجهة.
// مطابق لـ team_permission_catalog و team_template_permissions في 202611050002_team_access.sql.
// الحماية الفعلية في قاعدة البيانات؛ هذه الدوال تعرض الخيارات المسموحة فقط.

export const permissionCatalog = [
  "quotes.view", "quotes.create", "quotes.edit", "quotes.delete", "quotes.approve",
  "sales.view", "sales.create", "sales.edit", "sales.delete",
  "purchases.view", "purchases.create", "purchases.edit", "purchases.delete",
  "products.view", "products.create", "products.edit", "products.delete",
  "customers.view", "customers.create", "customers.edit", "customers.delete",
  "suppliers.view", "suppliers.create", "suppliers.edit", "suppliers.delete",
  "expenses.view", "expenses.create", "expenses.edit", "expenses.delete",
  "documents.view", "documents.create", "documents.edit", "documents.delete",
  "reports.view", "assistant.use",
  "company.view", "company.manage",
  "team.view", "team.manage",
] as const;

export type PermissionKey = (typeof permissionCatalog)[number];

export const teamTemplates = ["manager", "sales", "purchases", "accountant", "viewer", "member"] as const;
export const ownerTemplates = ["admin"] as const;
export type TeamTemplate = (typeof teamTemplates)[number] | (typeof ownerTemplates)[number];

const memberPermissions: PermissionKey[] = [
  "quotes.view", "quotes.create", "quotes.edit",
  "sales.view", "sales.create", "sales.edit",
  "purchases.view", "purchases.create", "purchases.edit",
  "products.view", "products.create", "products.edit",
  "customers.view", "customers.create", "customers.edit",
  "suppliers.view", "suppliers.create", "suppliers.edit",
  "expenses.view", "expenses.create",
  "documents.view", "documents.create", "documents.edit",
  "reports.view", "assistant.use", "company.view",
];

const managerExcluded: readonly string[] = ["company.manage", "team.view", "team.manage"];

const templates: Record<TeamTemplate, readonly PermissionKey[]> = {
  admin: permissionCatalog,
  manager: permissionCatalog.filter((permission) => !managerExcluded.includes(permission)),
  member: memberPermissions,
  sales: [
    "quotes.view", "quotes.create", "quotes.edit",
    "sales.view", "sales.create", "sales.edit",
    "customers.view", "customers.create", "customers.edit",
    "products.view",
    "documents.view", "documents.create",
    "reports.view", "assistant.use",
  ],
  purchases: [
    "purchases.view", "purchases.create", "purchases.edit",
    "suppliers.view", "suppliers.create", "suppliers.edit",
    "products.view",
    "expenses.view", "expenses.create",
    "documents.view",
    "reports.view",
  ],
  accountant: [
    "quotes.view",
    "sales.view",
    "purchases.view",
    "expenses.view", "expenses.create", "expenses.edit",
    "documents.view",
    "reports.view",
  ],
  viewer: permissionCatalog.filter((permission) => permission.endsWith(".view") && permission !== "team.view"),
};

const moduleLabels: Record<string, string> = {
  quotes: "عروض الأسعار",
  sales: "المبيعات",
  purchases: "المشتريات",
  products: "المنتجات",
  customers: "العملاء",
  suppliers: "الموردون",
  expenses: "المصروفات",
  documents: "الفواتير والمستندات",
  reports: "التقارير",
  assistant: "المساعد الذكي",
  company: "ملف الشركة",
  team: "الموظفون والصلاحيات",
};

const actionLabels: Record<string, string> = {
  view: "عرض",
  create: "إضافة",
  edit: "تعديل",
  delete: "حذف",
  approve: "اعتماد",
  use: "استخدام",
  manage: "إدارة",
};

export function isPermissionKey(value: string): value is PermissionKey {
  return (permissionCatalog as readonly string[]).includes(value);
}

export function isTeamTemplate(value: string): value is TeamTemplate {
  return Object.prototype.hasOwnProperty.call(templates, value);
}

export function templatePermissions(template: TeamTemplate): PermissionKey[] {
  return [...templates[template]];
}

// الدور المخزَّن مع العضوية: يبقى للعرض وللدوال القديمة. الصلاحيات الفعلية تأتي من الكتالوج.
export function roleForTemplate(template: TeamTemplate): "admin" | "manager" | "viewer" | "member" {
  if (template === "admin" || template === "manager" || template === "viewer") return template;
  return "member";
}

// صلاحيات الدور في قاعدة لم تُطبَّق عليها migration الفريق: المالك والمسؤول لهما الكتالوج كاملًا،
// والبقية تأخذ قالب دورها. الدور غير المعروف لا يملك شيئًا.
export function legacyRolePermissions(role: string): PermissionKey[] {
  if (role === "owner" || role === "admin") return templatePermissions("admin");
  if (isTeamTemplate(role)) return templatePermissions(role);
  return [];
}

export type TeamActor ={ role: string | null | undefined; permissions: readonly string[] | null | undefined };

export function hasTeamPermission(actor: TeamActor, key: PermissionKey) {
  if (actor.role === "owner") return true;
  return (actor.permissions ?? []).includes(key);
}

// الصلاحيات المطلوب منحها ولا يملكها المرسل. تُستخدم لإخفاء الخيارات، والخادم يتحقق منها أيضًا.
export function missingTeamPermissions(requested: readonly string[], actor: TeamActor) {
  return requested.filter((key) => !hasTeamPermission(actor, key as PermissionKey));
}

export type PermissionGroup = { module: string; label: string; permissions: PermissionKey[] };

// المجموعات بترتيب الكتالوج، لعرض مصفوفة الصلاحيات.
export function permissionGroups(): PermissionGroup[] {
  const groups = new Map<string, PermissionGroup>();
  for (const permission of permissionCatalog) {
    const [module] = permission.split(".");
    const group = groups.get(module) ?? {
      module,
      label: moduleLabels[module] ?? module,
      permissions: [],
    };
    group.permissions.push(permission);
    groups.set(module, group);
  }
  return [...groups.values()];
}

export function permissionLabel(key: PermissionKey) {
  const [module, action] = key.split(".");
  return `${actionLabels[action] ?? action} · ${moduleLabels[module] ?? module}`;
}
