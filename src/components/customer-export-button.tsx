"use client";

import type { CustomerRow, CustomerSummary } from "@/lib/customers/server";

export function CustomerExportButton({
  customers,
  summaries,
  summariesAvailable,
}: {
  customers: CustomerRow[];
  summaries: Record<string, CustomerSummary>;
  summariesAvailable: boolean;
}) {
  function exportCsv() {
    const headings = [
      "اسم العميل", "النوع", "الحالة", "الهاتف", "البريد الإلكتروني",
      "الرقم الضريبي", "الاسم التجاري", "الدولة", "المدينة", "العنوان",
      "السجل التجاري", "العنوان الوطني", "الموقع", "الوسوم", "ملاحظات",
      "عدد عروض الأسعار", "عدد فواتير المبيعات", "إجمالي الفواتير",
    ];
    const lines = customers.map((customer) => [
      customer.name,
      customer.customer_type === "individual" ? "فرد" : "شركة / مؤسسة",
      customer.is_active ? "نشط" : "مؤرشف",
      customer.phone ?? "",
      customer.email ?? "",
      customer.tax_number ?? "",
      customer.trade_name ?? "",
      customer.country ?? "",
      customer.city ?? "",
      customer.address ?? "",
      customer.commercial_registration ?? "",
      customer.national_address ?? "",
      customer.website ?? "",
      customer.tags.join("، "),
      customer.notes ?? "",
      summariesAvailable ? String(summaries[customer.id]?.quote_count ?? 0) : "غير متاح",
      summariesAvailable ? String(summaries[customer.id]?.sales_invoice_count ?? 0) : "غير متاح",
      summariesAvailable ? exportTotal(summaries[customer.id]) : "غير متاح",
    ]);
    const csv = [headings, ...lines]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "arqo-customers.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return <button className="button" onClick={exportCsv} type="button">تصدير CSV</button>;
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function exportTotal(summary?: CustomerSummary) {
  if (!summary?.sales_invoice_count) return "";
  if (!summary.invoice_currency_code || summary.invoice_total === null) return "متعددة العملات";
  return `${summary.invoice_total} ${summary.invoice_currency_code}`;
}
