import type { Metadata } from "next";
import "./globals.css";
import "./ui-system.css";
import { InteractiveLayer } from "@/components/interactive-layer";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = {
  title: "ARQO V | منصة إدارة الأعمال",
  description: "منصة موحدة وآمنة لإدارة أعمالك.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        {children}
        <InteractiveLayer />
        <ThemeToggle />
      </body>
    </html>
  );
}
