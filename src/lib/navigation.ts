// مصدر واحد لعناصر القائمة الجانبية. الترتيب والمسارات كما هي في المنصة.

export type NavSection =
  | "overview"
  | "quotes"
  | "sales"
  | "purchases"
  | "products"
  | "expenses"
  | "customers"
  | "templates"
  | "assistant"
  | "company"
  | "team"
  | "profile";

export type NavItem = {
  section: NavSection;
  href: string;
  label: string;
};

export const workspaceNav: NavItem[] = [
  { section: "overview", href: "/", label: "نظرة عامة" },
  { section: "quotes", href: "/quotes", label: "عروض الأسعار" },
  { section: "sales", href: "/sales", label: "فواتير المبيعات" },
  { section: "purchases", href: "/purchases", label: "فواتير المشتريات" },
  { section: "products", href: "/products", label: "المنتجات" },
  { section: "expenses", href: "/expenses", label: "المصروفات" },
  { section: "customers", href: "/customers", label: "العملاء" },
  { section: "templates", href: "/templates", label: "نماذج جاهزة" },
  { section: "assistant", href: "/assistant", label: "المساعد الذكي" },
];

export const accountNav: NavItem[] = [
  { section: "company", href: "/company", label: "ملف الشركة" },
  { section: "team", href: "/company#team", label: "الموظفون" },
  { section: "profile", href: "/profile", label: "ملفي الشخصي" },
];
