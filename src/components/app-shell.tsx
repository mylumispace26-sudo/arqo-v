"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  FileText,
  Files as FilesIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { accountNav, workspaceNav, type NavItem, type NavSection } from "@/lib/navigation";

const icons: Record<NavSection, LucideIcon> = {
  overview: LayoutDashboard,
  quotes: FileText,
  sales: ArrowUpRight,
  purchases: ArrowDownLeft,
  products: Package,
  expenses: Receipt,
  customers: Users,
  templates: FilesIcon,
  assistant: Sparkles,
  company: Building2,
  team: Users,
  profile: UserRound,
};

const storageKey = "arqo-sidebar-collapsed";
const changeEvent = "arqo-sidebar-change";

function subscribeCollapsed(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(changeEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(changeEvent, callback);
  };
}

function readCollapsed() {
  try {
    return window.localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

function writeCollapsed(next: boolean) {
  try {
    window.localStorage.setItem(storageKey, next ? "1" : "0");
  } catch {
    // التخزين غير متاح: التفضيل يبقى لهذه الجلسة فقط.
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function AppShell({
  activeSection,
  title,
  companyName,
  displayName,
  email,
  children,
}: {
  activeSection: NavSection;
  title: string;
  companyName: string;
  displayName: string;
  email: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [shownPath, setShownPath] = useState(pathname);

  // إغلاق الدرج عند تغيير الصفحة (بدون effect).
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setDrawerOpen(false);
  }

  function toggleCollapsed() {
    writeCollapsed(!collapsed);
  }

  const date = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <div className={`app-shell${collapsed ? " is-collapsed" : ""}${drawerOpen ? " drawer-open" : ""}`}>
      <button
        aria-hidden={!drawerOpen}
        className="app-backdrop"
        onClick={() => setDrawerOpen(false)}
        tabIndex={-1}
        type="button"
      />

      <aside className="app-sidebar" aria-label="القائمة الرئيسية">
        <div className="app-sidebar-top">
          <Link className="app-brand" href="/" title="ARQO V">
            <span className="app-brand-mark">A</span>
            <span className="app-brand-text">
              <strong>ARQO V</strong>
              <small>BUSINESS PLATFORM</small>
            </span>
          </Link>
          <button
            aria-label={collapsed ? "توسيع القائمة" : "تصغير القائمة"}
            className="app-icon-button app-collapse-toggle"
            onClick={toggleCollapsed}
            title={collapsed ? "توسيع القائمة" : "تصغير القائمة"}
            type="button"
          >
            {collapsed ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
          </button>
        </div>

        <nav className="app-nav">
          <NavGroup activeSection={activeSection} items={workspaceNav} label="مساحة العمل" />
          <NavGroup activeSection={activeSection} items={accountNav} label="الحساب" />
        </nav>

        <div className="app-sidebar-bottom">
          <Link className="app-company" href="/company" title={companyName}>
            <span className="app-company-mark">{companyName.slice(0, 1)}</span>
            <span className="app-company-text">
              <small>ملف شركتك</small>
              <strong>{companyName}</strong>
            </span>
          </Link>
          <form action="/auth/signout" className="app-logout" method="post">
            <button className="app-logout-button" title="تسجيل الخروج" type="submit">
              <LogOut size={18} aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </button>
          </form>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-header">
          <button
            aria-label="فتح القائمة"
            className="app-icon-button app-menu-toggle"
            onClick={() => setDrawerOpen(true)}
            type="button"
          >
            <Menu size={20} />
          </button>
          <div className="app-heading">
            <p className="app-date">{date}</p>
            <h1>{title}</h1>
          </div>
          <ThemeToggle />
          <div className="app-user">
            <span className="app-user-text">
              <strong>{displayName}</strong>
              <small>{email}</small>
            </span>
            <Link aria-label="الملف الشخصي" className="app-avatar" href="/profile">
              {displayName.slice(0, 1)}
            </Link>
          </div>
        </header>

        <main className="app-content">{children}</main>
      </div>

      {drawerOpen && (
        <button aria-label="إغلاق القائمة" className="app-drawer-close" onClick={() => setDrawerOpen(false)} type="button">
          <X size={18} />
        </button>
      )}
    </div>
  );
}

function NavGroup({ items, label, activeSection }: { items: NavItem[]; label: string; activeSection: NavSection }) {
  return (
    <div className="app-nav-group">
      <p className="app-nav-label">{label}</p>
      {items.map((item) => {
        const Icon = icons[item.section];
        const active = item.section === activeSection;
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={`app-nav-link${active ? " is-active" : ""}`}
            href={item.href}
            key={item.section}
            title={item.label}
          >
            <Icon size={18} aria-hidden="true" />
            <span className="app-nav-text">{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
