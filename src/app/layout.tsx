import type { Metadata } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import "./ui-system.css";
import { ThemeToggle } from "@/components/theme-toggle";

const arabicFont = IBM_Plex_Sans_Arabic({
  display: "swap",
  subsets: ["arabic", "latin"],
  variable: "--font-ibm-plex-sans-arabic",
  weight: ["300", "400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "ARQO V | منصة إدارة الأعمال",
  description: "منصة موحدة وآمنة لإدارة أعمالك.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className={arabicFont.variable}>
        {children}
        <ThemeToggle />
      </body>
    </html>
  );
}
