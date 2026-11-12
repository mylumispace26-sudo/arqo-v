import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import type { NavSection } from "@/lib/navigation";

// غلاف الصفحات الداخلية. القائمة والترويسة موحدتان عبر AppShell في كل الصفحات.
export function QuoteWorkspace({
  children,
  title,
  companyName,
  displayName,
  email,
  activeSection = "quotes",
}: {
  children: ReactNode;
  title: string;
  companyName: string;
  displayName: string;
  email: string;
  activeSection?: NavSection;
}) {
  return (
    <AppShell
      activeSection={activeSection}
      companyName={companyName}
      displayName={displayName}
      email={email}
      title={title}
    >
      {children}
    </AppShell>
  );
}
